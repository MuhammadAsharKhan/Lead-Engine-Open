#!/usr/bin/env node
import mongoose from 'mongoose';
import { Lead, MessageTemplate, loadSettings, requireWorkerWorkspaceId } from '@lead-engine/shared';
import { isExcluded, scoreLead, scoringConfig, scoringVersionFor } from './score.js';
import { generateDraft } from './draft.js';
import { goldenMockOpener, runEval } from './eval.js';

/** `--key value` pairs; a bare `--flag` becomes true. */
function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      index += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

async function connect() {
  const uri = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/lead_engine';
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  return uri;
}

function configWithSettings(settings) {
  return { ...scoringConfig, priorityCountries: settings?.priorityCountries ?? [] };
}

async function commandScore(args, workspaceId) {
  const settings = await loadSettings(workspaceId);
  const config = configWithSettings(settings);
  const leads = await Lead.find({ workspaceId }).lean();

  const updates = [];
  let excluded = 0;
  let unchanged = 0;

  for (const lead of leads) {
    if (isExcluded(lead)) {
      excluded += 1;
      continue;
    }
    const scoringVersion = scoringVersionFor(lead, config);
    if (lead.scoringVersion === scoringVersion && lead.scoredAt) {
      unchanged += 1;
      continue;
    }
    const { score, tier, scoreReasons } = scoreLead(lead, config);
    updates.push({
      updateOne: {
        filter: { _id: lead._id },
        update: { $set: { score, tier, scoreReasons, scoredAt: new Date(), scoringVersion } },
      },
    });
  }

  if (updates.length) await Lead.bulkWrite(updates);
  console.log(
    `Scored ${updates.length} of ${leads.length} leads (${unchanged} unchanged, ${excluded} excluded).`,
  );

  if (args.top) {
    const limit = Number(args.top);
    const top = await Lead.find({ workspaceId }).sort({ score: -1, name: 1 }).limit(limit);
    console.log(`\nTop ${Math.min(limit, top.length)} leads:`);
    for (const lead of top) {
      console.log(`\n${lead.score} ${lead.tier}  ${lead.name} (${lead.city ?? 'unknown city'})`);
      for (const reason of lead.scoreReasons ?? []) console.log(`   - ${reason}`);
    }
  }
}

async function commandPersonalize(args, workspaceId) {
  const settings = await loadSettings(workspaceId);
  const channel = args.channel ?? 'email';
  const kind = args.kind ?? 'first';
  const step = Number(args.step ?? 0);

  const filter = { workspaceId, optedOut: { $ne: true } };
  if (args.lead) filter._id = args.lead;
  else if (args.tier) filter.tier = args.tier;

  let query = Lead.find(filter).sort({ score: -1, name: 1 });
  if (!args.lead && args.limit) query = query.limit(Number(args.limit));
  const leads = await query;

  let generated = 0;
  const failures = [];
  for (const lead of leads) {
    try {
      await generateDraft(lead, { channel, kind, step, settings, workspaceId });
      generated += 1;
    } catch (error) {
      failures.push(`${lead.name}: ${error.message}`);
    }
  }

  console.log(
    `Generated ${generated} ${channel} ${kind} drafts from ${leads.length} leads (${failures.length} failed).`,
  );
  for (const failure of failures) console.error(`  - ${failure}`);
}

async function commandEval(workspaceId) {
  const { readFileSync } = await import('node:fs');
  const golden = JSON.parse(readFileSync(new URL('../test/golden/leads.json', import.meta.url), 'utf8'));
  const settings = await loadSettings(workspaceId);
  const templates = await MessageTemplate.find({ workspaceId, active: true }).lean();
  const result = runEval({
    leads: golden.leads,
    templates,
    settings,
    config: configWithSettings(settings),
    openerProvider: goldenMockOpener,
  });

  console.log(
    `Golden set: ${result.total} leads, ${result.drafts} drafts, ${result.passed} leads passed, ${result.failed} problems.`,
  );
  console.log(
    `Mock AI: ${result.aiAttempts} openers attempted, ${result.aiFallbacks} fell back (${Math.round(
      result.fallbackRate * 100,
    )}%, limit 20%).`,
  );
  for (const failure of result.failures) {
    console.error(`  - ${failure.lead} [${failure.kind}]: ${failure.problems.join(' ')}`);
  }
  if (result.failed || result.fallbackRate > 0.2) process.exitCode = 1;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  if (!['score', 'personalize', 'eval'].includes(command)) {
    console.error('Usage: cli.js <score|personalize|eval> [--top N] [--tier A] [--limit N] [--channel email] [--lead id]');
    process.exit(1);
  }

  const uri = await connect();
  const workspaceId = requireWorkerWorkspaceId(args.workspace);
  try {
    if (command === 'score') await commandScore(args, workspaceId);
    else if (command === 'personalize') await commandPersonalize(args, workspaceId);
    else await commandEval(workspaceId);
  } finally {
    await mongoose.disconnect();
  }
  if (command === 'score') console.log(`\nDatabase: ${uri.split('@').pop()}`);
}

main().catch(async (error) => {
  console.error(`Scoring CLI failed: ${error.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
