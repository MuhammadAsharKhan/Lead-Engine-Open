import { checkEvidence, checkMessage } from '@lead-engine/shared';
import { scoreLead } from './score.js';
import { buildDraftMessage, templateUsesOpener } from './draft.js';
import { openerProblems, sanitizeExcerpt } from './ai/opener.js';

/**
 * Deterministic stand-in for the AI, used by `npm run eval`: quote the first sentence of the
 * website text back. No network and no key, but the same evidence rule as the real client.
 */
export function goldenMockOpener({ lead }) {
  const excerpt = sanitizeExcerpt(lead?.signals?.excerpt);
  const sentence = excerpt.split(/(?<=[.!?])\s/)[0]?.trim() ?? '';
  return sentence ? { opener: sentence, evidence: sentence } : null;
}

/**
 * Run the golden set. Each lead declares its expected tier and the channels it should work
 * on. A wrong tier or any guardrail problem fails the run (DOC-2 section 10).
 *
 * `openerProvider` stands in for the AI. When it is supplied, eligible leads (tier A/B with
 * an excerpt) get an opener exactly as generateDraft would, and the share of openers that
 * failed evidence or a guardrail is reported as the fallback rate.
 *
 * @param {{ leads: object[], templates: object[], settings: object, config: object,
 *   openerProvider?: (input: { lead: object, channel: string }) => ({ opener: string, evidence: string } | null) }} input
 */
export function runEval({ leads, templates, settings, config, openerProvider }) {
  const failures = [];
  let drafts = 0;
  let aiAttempts = 0;
  let aiFallbacks = 0;

  for (const golden of leads) {
    const scored = scoreLead(golden, config);
    if (scored.excluded) {
      failures.push({ lead: golden.name, kind: 'excluded', problems: ['Golden lead is excluded from scoring.'] });
      continue;
    }
    if (golden.expectedTier && scored.tier !== golden.expectedTier) {
      failures.push({
        lead: golden.name,
        kind: 'tier',
        problems: [`Expected tier ${golden.expectedTier}, scored ${scored.tier} (${scored.score}).`],
      });
    }

    for (const channel of golden.channels ?? []) {
      let opener = null;
      const aiCanHelp =
        openerProvider &&
        ['A', 'B'].includes(scored.tier) &&
        golden.signals?.excerpt &&
        templateUsesOpener(templates, { lead: golden, channel, kind: 'first', step: 0 });

      if (aiCanHelp) {
        aiAttempts += 1;
        try {
          opener = openerProvider({ lead: golden, channel }) ?? null;
        } catch {
          opener = null;
        }
        if (opener) {
          const unsafe = openerProblems(opener.opener);
          const evidence = checkEvidence({ message: { evidence: opener.evidence }, lead: golden });
          if (unsafe.length || !evidence.ok) {
            aiFallbacks += 1;
            opener = null;
          }
        } else {
          aiFallbacks += 1;
        }
      }

      const compose = (candidate) =>
        buildDraftMessage({
          lead: golden,
          templates,
          settings,
          channel,
          opener: candidate?.opener ?? '',
          evidence: candidate?.evidence,
          promptVersion: candidate ? 'golden-mock' : undefined,
        });

      let built;
      try {
        built = compose(opener);
      } catch (error) {
        failures.push({ lead: golden.name, kind: 'template', problems: [error.message] });
        continue;
      }

      // Same rule as generateDraft: an opener that breaks a guardrail is discarded.
      if (opener && !checkMessage({ message: built.message, lead: golden, settings, channel }).ok) {
        aiFallbacks += 1;
        opener = null;
        built = compose(null);
      }
      drafts += 1;

      const { message } = built;
      const check = checkMessage({ message, lead: golden, settings, channel });
      const problems = [...check.problems];

      const blocks = [settings?.sender?.postalAddress, settings?.sender?.optOutLine, settings?.sender?.signature]
        .filter((block) => typeof block === 'string' && block.trim());
      for (const block of blocks) {
        if (message.body.includes(block)) {
          problems.push('The draft body contains the signature block; Tool 4 adds that at send time.');
        }
      }

      if (problems.length) failures.push({ lead: golden.name, kind: `guardrail:${channel}`, problems });
    }
  }

  return {
    total: leads.length,
    drafts,
    passed: leads.length - new Set(failures.map((failure) => failure.lead)).size,
    failed: failures.length,
    failures,
    aiAttempts,
    aiFallbacks,
    fallbackRate: aiAttempts ? aiFallbacks / aiAttempts : 0,
  };
}
