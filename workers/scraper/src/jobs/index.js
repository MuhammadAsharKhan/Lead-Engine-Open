import { Lead, OptOut, SearchJob, requireWorkspaceId, usableEmail } from '@lead-engine/shared';
import { FUZZY_THRESHOLD, findDuplicate, mergeLead, nameSimilarity } from '../dedupe/index.js';
import { enrichSite, mergeEmails, mergePhones } from '../enrich/index.js';
import { normalizeBusiness } from '../normalize/index.js';
import { SourceBlockedError } from '../errors.js';
import { logger } from '../logger.js';

export { SourceBlockedError };

/** The opt-out row of this workspace matching an email, phone or domain, or null. */
export async function findOptOutHit(data, workspaceId) {
  const tenant = requireWorkspaceId(workspaceId);
  const checks = [];
  for (const email of data.emails ?? []) checks.push({ type: 'email', value: email.address.toLowerCase() });
  for (const phone of data.phones ?? []) checks.push({ type: 'phone', value: phone.e164.toLowerCase() });
  if (data.domain) checks.push({ type: 'domain', value: data.domain.toLowerCase() });
  if (!checks.length) return null;
  return OptOut.findOne({ workspaceId: tenant, $or: checks });
}

/** Folds enrichment output into the lead payload that is about to be saved. */
export function applyEnrichment(data, result) {
  data.emails = mergeEmails(data.emails ?? [], result.emails ?? []);
  data.phones = mergePhones(data.phones ?? [], result.phones ?? []);
  data.social = { ...(result.social ?? {}), ...(data.social ?? {}) };
  data.signals = { ...(data.signals ?? {}), ...(result.signals ?? {}) };
  if (result.excerpt) data.signals.excerpt = result.excerpt;
  return data;
}

function dryRunLead(data) {
  return {
    ...data,
    signals: {
      ...data.signals,
      excerpt: data.signals?.excerpt ? `${data.signals.excerpt.slice(0, 200)}…` : undefined,
    },
  };
}

/** How often a running job refreshes its heartbeat. */
const HEARTBEAT_MS = 60_000;

/** Silence longer than this means the process died; `SCRAPER_STALE_JOB_MS` overrides it. */
export function staleJobMs(env = process.env) {
  return Number(env.SCRAPER_STALE_JOB_MS) || 5 * 60_000;
}

/**
 * Marks `running` jobs whose process stopped reporting as `failed`, so a killed run does not look
 * like it is still going. Jobs from before `heartbeatAt` existed fall back to `startedAt`.
 * Returns how many were reaped.
 */
export async function reapStaleJobs({ staleMs = staleJobMs(), now = new Date(), workspaceId } = {}) {
  const cutoff = new Date(now.getTime() - staleMs);
  const scope = workspaceId ? { workspaceId: requireWorkspaceId(workspaceId) } : {};
  const result = await SearchJob.updateMany(
    {
      ...scope,
      status: 'running',
      $or: [{ heartbeatAt: { $lt: cutoff } }, { heartbeatAt: null, startedAt: { $lt: cutoff } }],
    },
    {
      $set: { status: 'failed', finishedAt: now },
      $push: {
        errors: `Interrupted: no heartbeat for over ${Math.round(staleMs / 60_000)} min, so the process died mid-run.`,
      },
    },
  );
  if (result.modifiedCount) {
    logger.warn({ reaped: result.modifiedCount }, 'marked stale running jobs as failed');
  }
  return result.modifiedCount;
}

/**
 * Discover, normalize, opt-out check, dedupe, enrich and save one search job.
 * A failing site never stops the run; it is recorded on the lead and in the job.
 */
export async function runJob(
  spec = {},
  { source, settings, dryRun = false, crawl = {}, workspaceId } = {},
) {
  if (!source) throw new Error('runJob needs a source');
  const tenant = requireWorkspaceId(workspaceId);

  if (!dryRun) await reapStaleJobs({ workspaceId: tenant });

  const startedAt = new Date();
  const job = dryRun
    ? { _id: null, industry: spec.industry, city: spec.city, country: spec.country }
    : await SearchJob.create({
        workspaceId: tenant,
        industry: spec.industry,
        city: spec.city,
        country: spec.country,
        source: source.type,
        status: 'running',
        startedAt,
        heartbeatAt: startedAt,
      });

  const heartbeat = dryRun
    ? null
    : setInterval(() => {
        SearchJob.updateOne(
          { _id: job._id, workspaceId: tenant },
          { $set: { heartbeatAt: new Date() } },
        ).catch(() => {});
      }, HEARTBEAT_MS);
  heartbeat?.unref();

  const counts = { found: 0, new: 0, merged: 0, enriched: 0, withEmail: 0, failed: 0 };
  const errors = [];
  let status = 'done';

  try {
    for await (const raw of source.discover({ ...spec, _id: job._id })) {
      counts.found += 1;

      const data = normalizeBusiness(raw, { job, settings, sourceType: source.type });
      if (!data) {
        errors.push(`Skipped a row without a usable name (${raw?.sourceUrl ?? 'source'})`);
        continue;
      }

      const optOut = await findOptOutHit(data, tenant);
      if (optOut) {
        logger.info({ jobId: job._id, name: data.name, type: optOut.type }, 'skipped: opt-out list');
        continue;
      }

      const duplicate = await findDuplicate(data, { workspaceId: tenant });
      if (duplicate) {
        counts.merged += 1;
        if (!dryRun) await mergeLead(duplicate, data, tenant);
        logger.info({ jobId: job._id, leadId: String(duplicate._id), name: data.name }, 'merged into existing lead');
        continue;
      }

      if (data.domain) {
        try {
          const result = await enrichSite(data.website ?? `https://${data.domain}`, {
            ...crawl,
            country: data.country,
          });
          if (result.skipped) {
            data.enrichStatus = 'skipped';
            data.enrichError = result.errors[0] ?? 'robots.txt disallows crawling';
          } else if (result.failed) {
            data.enrichStatus = 'failed';
            data.enrichRetries = 1;
            data.enrichError = result.errors[0] ?? 'site could not be read';
            counts.failed += 1;
            errors.push(`${data.name}: ${data.enrichError}`);
          } else {
            applyEnrichment(data, result);
            data.enrichStatus = 'done';
            counts.enriched += 1;
            for (const message of result.errors) errors.push(`${data.name}: ${message}`);
          }
        } catch (error) {
          data.enrichStatus = 'failed';
          data.enrichRetries = 1;
          data.enrichError = error.message;
          counts.failed += 1;
          errors.push(`${data.name}: ${error.message}`);
        }
      }

      if (usableEmail(data)) counts.withEmail += 1;
      counts.new += 1;

      if (dryRun) {
        console.log(JSON.stringify(dryRunLead(data), null, 1));
        continue;
      }
      await Lead.create({ ...data, workspaceId: tenant });
    }
  } catch (error) {
    if (error instanceof SourceBlockedError) {
      status = 'blocked';
      errors.push(error.message);
      logger.warn({ jobId: job._id, reason: error.message }, 'source blocked the run');
    } else {
      status = 'failed';
      errors.push(error.message);
      logger.error({ jobId: job._id, reason: error.message }, 'job failed');
    }
  }

  if (heartbeat) clearInterval(heartbeat);

  if (!dryRun) {
    await SearchJob.findOneAndUpdate(
      { _id: job._id, workspaceId: tenant },
      {
        status,
        counts,
        errors: errors.slice(0, 50),
        finishedAt: new Date(),
      },
    );
  }

  const exitCode = status === 'blocked' ? 2 : status === 'failed' ? 1 : counts.failed > 0 ? 3 : 0;
  return { jobId: job._id ? String(job._id) : null, status, counts, errors, exitCode };
}

/** Runs plan entries in order and stops at the first blocked source. */
export async function runPlan(specs, options) {
  const results = [];
  for (const spec of specs) {
    const source = options.sourceFor(spec);
    const result = await runJob(spec, { ...options, source });
    results.push(result);
    if (result.exitCode === 2) return { results, exitCode: 2 };
  }
  const exitCode = results.some((result) => result.exitCode === 3)
    ? 3
    : results.some((result) => result.exitCode === 1)
      ? 1
      : 0;
  return { results, exitCode };
}

/**
 * Re-runs enrichment for pending or failed leads (max two automatic retries per lead).
 * `failedOnly` is a person asking again: it takes only `failed` leads, ignores the retry cap, and
 * saves nothing but the outcome, so no scrape has to run to give a lead another chance.
 */
export async function enrichLeads({ jobId, leadId, failedOnly = false, crawl = {}, workspaceId } = {}) {
  const tenant = requireWorkspaceId(workspaceId);
  const filter = failedOnly
    ? { workspaceId: tenant, enrichStatus: 'failed' }
    : { workspaceId: tenant, enrichStatus: { $in: ['pending', 'failed'] }, enrichRetries: { $lt: 2 } };
  if (jobId) filter['source.jobId'] = jobId;
  if (leadId) filter._id = leadId;

  const leads = await Lead.find(filter).sort({ createdAt: 1 });
  const summary = { attempted: leads.length, enriched: 0, skipped: 0, failed: 0 };
  const errors = [];

  for (const lead of leads) {
    const url = lead.website ?? (lead.domain ? `https://${lead.domain}` : null);
    if (!url) {
      await Lead.updateOne(
        { _id: lead._id, workspaceId: tenant },
        { $set: { enrichStatus: 'skipped' } },
      );
      summary.skipped += 1;
      continue;
    }

    try {
      const result = await enrichSite(url, { ...crawl, country: lead.country });
      if (result.skipped) {
        await Lead.updateOne(
          { _id: lead._id, workspaceId: tenant },
          {
            $set: {
              enrichStatus: 'skipped',
              enrichError: result.errors[0] ?? 'robots.txt disallows crawling',
            },
          },
        );
        summary.skipped += 1;
        continue;
      }
      if (result.failed) throw new Error(result.errors[0] ?? 'site could not be read');

      const data = applyEnrichment(
        { emails: lead.emails ?? [], phones: lead.phones ?? [], social: lead.social ?? {}, signals: lead.signals ?? {} },
        result,
      );
      await Lead.updateOne(
        { _id: lead._id, workspaceId: tenant },
        {
          $set: {
            emails: data.emails,
            phones: data.phones,
            social: data.social,
            signals: data.signals,
            enrichStatus: 'done',
            enrichError: undefined,
          },
        },
      );
      summary.enriched += 1;
    } catch (error) {
      const retries = (lead.enrichRetries ?? 0) + 1;
      await Lead.updateOne(
        { _id: lead._id, workspaceId: tenant },
        { $set: { enrichStatus: 'failed', enrichRetries: retries, enrichError: error.message } },
      );
      summary.failed += 1;
      errors.push(`${lead.name}: ${error.message}`);
      logger.warn({ leadId: String(lead._id), retries, reason: error.message }, 'enrichment failed');
    }
  }

  return { ...summary, errors };
}

/** Merges duplicates across the whole database, keeping the earliest lead and its source. */
export async function dedupeDatabase({ dryRun = false, threshold = FUZZY_THRESHOLD, workspaceId } = {}) {
  const tenant = requireWorkspaceId(workspaceId);
  const leads = await Lead.find({ workspaceId: tenant }).sort({ createdAt: 1 });
  let merged = 0;
  const kept = [];

  for (const lead of leads) {
    const duplicate = kept.find((other) => {
      if (lead.domain && other.domain === lead.domain) return true;
      const samePhone = (lead.phones ?? []).some((phone) =>
        (other.phones ?? []).some((entry) => entry.e164 === phone.e164),
      );
      if (samePhone) return true;
      if (lead.domain && other.domain && lead.domain !== other.domain) return false;
      return (
        lead.name &&
        other.name &&
        lead.city &&
        other.city &&
        lead.city.toLowerCase() === other.city.toLowerCase() &&
        nameSimilarity(lead.name, other.name) >= threshold
      );
    });

    if (duplicate) {
      merged += 1;
      if (!dryRun) {
        const mergedLead = await mergeLead(duplicate, lead, tenant);
        await Lead.deleteOne({ _id: lead._id, workspaceId: tenant });
        Object.assign(duplicate, mergedLead.toObject());
      }
      continue;
    }
    kept.push(lead);
  }

  return { scanned: leads.length, kept: kept.length, merged };
}
