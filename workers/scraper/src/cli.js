#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import PQueue from 'p-queue';
import { SearchJob, loadSettings, requireWorkerWorkspaceId } from '@lead-engine/shared';
import { connectDb, disconnectDb } from './db.js';
import { createHostLimiter } from './enrich/crawl.js';
import { createRobotsCache } from './robots.js';
import { createApifySource } from './sources/apify.js';
import { createCsvSource } from './sources/csv.js';
import { dedupeDatabase, enrichLeads, reapStaleJobs, runJob, runPlan } from './jobs/index.js';
import { logger } from './logger.js';

const USAGE = `Usage:
  cli.js scrape --source csv --file leads.csv [--industry X] [--city Y] [--country AE] [--max 100] [--dry-run]
  cli.js scrape --source apify --industry X --city Y --country AE [--max 100] [--dry-run]
  cli.js scrape --plan plan.json [--dry-run]
  cli.js enrich --job <jobId>
  cli.js enrich --lead <leadId>
  cli.js enrich --failed [--job <jobId>]
  cli.js jobs
  cli.js dedupe [--dry-run]`;

/** `--key value` pairs; a bare `--flag` becomes true. */
export function parseArgs(argv) {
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

/** The user agent is required to carry a contact address (DOC-1 section 5). */
export function scraperUserAgent(env = process.env) {
  const value = String(env.SCRAPER_USER_AGENT ?? '').trim();
  if (!value) {
    logger.warn('SCRAPER_USER_AGENT is not set; using "LeadEngineBot/1.0". Set it with your contact address.');
    return 'LeadEngineBot/1.0';
  }
  if (!/@|\+https?:\/\//.test(value)) {
    logger.warn('SCRAPER_USER_AGENT has no contact address; add one so site owners can reach you.');
  }
  return value;
}

/** Crawl options shared by every job in one run: one delay per host, one queue, one robots cache. */
export function crawlOptions({ userAgent, delayMs }) {
  return {
    userAgent,
    minDelayMs: delayMs,
    robots: createRobotsCache({ userAgent }),
    limiter: createHostLimiter({ minDelayMs: delayMs }),
    queue: new PQueue({ concurrency: 3 }),
  };
}

function loadPlan(filePath) {
  const specs = JSON.parse(readFileSync(filePath, 'utf8'));
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new Error(`${filePath} must be a JSON array of search jobs`);
  }
  return specs;
}

function sourceFor(spec, args) {
  const source = spec.source ?? args.source;
  if (source === 'csv') {
    const file = spec.file ?? args.file;
    if (!file) throw new Error('The csv source needs --file <path> (or "file" in a plan entry)');
    return createCsvSource(file);
  }
  if (source === 'apify') return createApifySource();
  throw new Error(`Unknown source "${source ?? ''}"; use csv or apify`);
}

function printResult(result) {
  const { counts } = result;
  console.log(
    `Job ${result.jobId ?? '(dry run)'} ${result.status}: found ${counts.found}, new ${counts.new}, merged ${counts.merged}, enriched ${counts.enriched}, with-email ${counts.withEmail}, failed ${counts.failed}`,
  );
  for (const error of result.errors.slice(0, 10)) console.error(`  - ${error}`);
}

async function commandScrape(args, workspaceId) {
  const dryRun = Boolean(args['dry-run']);
  const settings = await loadSettings(workspaceId);
  const crawl = crawlOptions({
    userAgent: scraperUserAgent(),
    delayMs: Number(process.env.SCRAPER_REQUEST_DELAY_MS ?? 2000),
  });

  if (args.plan) {
    const specs = loadPlan(args.plan);
    const outcome = await runPlan(specs, {
      settings,
      dryRun,
      crawl,
      workspaceId,
      sourceFor: (spec) => sourceFor(spec, args),
    });
    for (const result of outcome.results) printResult(result);
    return outcome.exitCode;
  }

  if (!args.source) throw new Error('--source csv|apify is required (or use --plan)');
  if (!args.industry && !args.city) throw new Error('--industry and/or --city are required');
  const spec = {
    industry: args.industry,
    city: args.city,
    country: args.country,
    max: Number(args.max ?? 100),
    source: args.source,
  };
  const result = await runJob(spec, { source: sourceFor(spec, args), settings, dryRun, crawl, workspaceId });
  printResult(result);
  return result.exitCode;
}

async function commandEnrich(args, workspaceId) {
  if (!args.job && !args.lead && !args.failed) {
    throw new Error('enrich needs --job <jobId>, --lead <leadId> or --failed');
  }
  const crawl = crawlOptions({
    userAgent: scraperUserAgent(),
    delayMs: Number(process.env.SCRAPER_REQUEST_DELAY_MS ?? 2000),
  });
  const summary = await enrichLeads({
    jobId: args.job,
    leadId: args.lead,
    failedOnly: Boolean(args.failed),
    crawl,
    workspaceId,
  });
  console.log(
    `Enrichment: ${summary.enriched} done, ${summary.skipped} skipped, ${summary.failed} failed from ${summary.attempted} leads.`,
  );
  for (const error of summary.errors.slice(0, 10)) console.error(`  - ${error}`);
  return summary.failed > 0 ? 3 : 0;
}

async function commandJobs(workspaceId) {
  // A run killed mid-flight never wrote its own ending, so settle those before showing the list.
  const reaped = await reapStaleJobs({ workspaceId });
  if (reaped) console.log(`Marked ${reaped} stale running job(s) as failed (no heartbeat).`);
  const jobs = await SearchJob.find({ workspaceId }).sort({ createdAt: -1 }).limit(50);
  if (!jobs.length) {
    console.log('No search jobs yet.');
    return 0;
  }
  for (const job of jobs) {
    const counts = job.counts ?? {};
    console.log(
      `${job.createdAt.toISOString()}  ${job._id}  ${job.status.padEnd(7)}  ${job.industry ?? '?'} / ${job.city ?? '?'} (${job.source ?? '?'})  found ${counts.found ?? 0}  new ${counts.new ?? 0}  merged ${counts.merged ?? 0}  enriched ${counts.enriched ?? 0}  with-email ${counts.withEmail ?? 0}  failed ${counts.failed ?? 0}  errors ${(job.errors ?? []).length}`,
    );
  }
  return 0;
}

async function commandDedupe(args, workspaceId) {
  const result = await dedupeDatabase({ dryRun: Boolean(args['dry-run']), workspaceId });
  console.log(`Dedupe: scanned ${result.scanned}, kept ${result.kept}, merged ${result.merged}.`);
  return 0;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  if (!['scrape', 'enrich', 'jobs', 'dedupe'].includes(command)) {
    console.error(USAGE);
    return 1;
  }

  await connectDb();
  const workspaceId = requireWorkerWorkspaceId(args.workspace);
  try {
    if (command === 'scrape') return await commandScrape(args, workspaceId);
    if (command === 'enrich') return await commandEnrich(args, workspaceId);
    if (command === 'jobs') return await commandJobs(workspaceId);
    return await commandDedupe(args, workspaceId);
  } finally {
    await disconnectDb();
  }
}

main()
  .then((code) => {
    process.exitCode = code ?? 0;
  })
  .catch((error) => {
    console.error(`Scraper failed: ${error.message}`);
    process.exitCode = 1;
  });
