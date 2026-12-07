import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Lead, OptOut, SearchJob } from '@lead-engine/shared';
import { SourceBlockedError, enrichLeads, runJob, runPlan } from '../src/jobs/index.js';
import { createRobotsCache } from '../src/robots.js';
import { createCsvSource } from '../src/sources/csv.js';
import { clearDb, startMongo, stopMongo, testWorkspaceId } from './mongo.js';
import { startMockSites } from './mock-site.js';

const settings = {
  countryConfig: [{ country: 'AE', tz: 'Asia/Dubai', workingDays: [1, 2, 3, 4, 5] }],
};

const SPEC = { industry: 'clinics', city: 'Dubai', country: 'AE', max: 10 };

let mock;
let dir;
let file;

function crawlOptions() {
  const userAgent = 'LeadEngineBot/1.0 (+mailto:test@example.com)';
  return {
    userAgent,
    minDelayMs: 0,
    robots: createRobotsCache({ userAgent }),
    resolveMxFn: async () => [{ exchange: 'mx.test', priority: 10 }],
    resolve4Fn: async () => ['203.0.113.10'],
  };
}

function runOnce(extra = {}) {
  return runJob(SPEC, {
    source: createCsvSource(file),
    settings,
    crawl: crawlOptions(),
    workspaceId: testWorkspaceId(),
    ...extra,
  });
}

beforeAll(async () => {
  await startMongo();
  mock = await startMockSites({ port: 0 });
  dir = mkdtempSync(join(tmpdir(), 'scraper-pipeline-'));
  file = join(dir, 'leads.csv');
  const csv = [
    'name,phone,website,city,country',
    `Al Noor Mock,+971 50 111 2222,${mock.sites[0].url},Dubai,AE`,
    `Al Noor Mock Duplicate,+971 50 111 3333,${mock.sites[0].url},Dubai,AE`,
    'Facebook Only,+971 50 333 4444,https://www.facebook.com/fb-only,Dubai,AE',
    `Opted Out Clinic,+971 50 555 6666,${mock.sites[2].url},Dubai,AE`,
    `Robots Blocked,+971 50 777 8888,${mock.sites[12].url},Dubai,AE`,
  ].join('\n');
  writeFileSync(file, `${csv}\n`);
});

afterEach(clearDb);

beforeEach(async () => {
  await OptOut.create({
    workspaceId: testWorkspaceId(),
    type: 'domain',
    value: new URL(mock.sites[2].url).hostname,
    reason: 'test',
  });
});

afterAll(async () => {
  await mock.close();
  rmSync(dir, { recursive: true, force: true });
  await stopMongo();
});

describe('scrape pipeline', () => {
  it('turns a CSV into deduplicated, enriched leads', async () => {
    const result = await runOnce();

    expect(result.status).toBe('done');
    expect(result.exitCode).toBe(0);
    expect(result.counts).toEqual({ found: 5, new: 3, merged: 1, enriched: 1, withEmail: 1, failed: 0 });
    expect(result.errors).toEqual([]);

    const alNoor = await Lead.findOne({ name: 'Al Noor Mock' });
    expect(alNoor.domain).toBe(new URL(mock.sites[0].url).hostname);
    expect(alNoor.phones[0]).toMatchObject({ type: 'mobile' });
    expect(alNoor.emails.map((email) => email.address)).toContain(
      `info@mock-clinic-${mock.sites[0].index}.example`,
    );
    expect(alNoor.signals.excerpt).toContain('cares for families');
    expect(alNoor.signals.hasCareersPage).toBe(true);
    expect(alNoor.signals.shiftIndustry).toBe(true);
    expect(alNoor.enrichStatus).toBe('done');

    const facebook = await Lead.findOne({ name: 'Facebook Only' });
    expect(facebook.domain).toBeUndefined();
    expect(facebook.social.facebook).toBe('https://www.facebook.com/fb-only');
    expect(facebook.enrichStatus).toBe('skipped');

    const blocked = await Lead.findOne({ name: 'Robots Blocked' });
    expect(blocked.enrichStatus).toBe('skipped');
    expect(blocked.enrichError).toContain('robots.txt');

    expect(await Lead.findOne({ name: 'Opted Out Clinic' })).toBeNull();

    const job = await SearchJob.findById(result.jobId);
    expect(job.status).toBe('done');
    expect(job.counts.new).toBe(3);
  });

  it('runs a plan of several jobs in order', async () => {
    const outcome = await runPlan(
      [
        { ...SPEC, industry: 'clinics' },
        { ...SPEC, industry: 'dental clinics' },
      ],
      { settings, crawl: crawlOptions(), workspaceId: testWorkspaceId(), sourceFor: () => createCsvSource(file) },
    );

    expect(outcome.results).toHaveLength(2);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.results[0].counts.new).toBe(3);
    expect(outcome.results[1].counts.new).toBe(0);
    expect(outcome.results[1].counts.merged).toBe(4);
  });

  it('creates no duplicates when the same CSV runs again', async () => {
    await runOnce();
    const again = await runOnce();

    expect(again.counts.found).toBe(5);
    expect(again.counts.new).toBe(0);
    expect(again.counts.merged).toBe(4);
    expect(await Lead.countDocuments()).toBe(3);
  });

  it('continues only pending leads when enrichment resumes', async () => {
    const first = await runOnce();
    const alNoor = await Lead.findOne({ name: 'Al Noor Mock' });
    await Lead.updateOne(
      { _id: alNoor._id },
      { $set: { enrichStatus: 'pending' }, $unset: { 'signals.excerpt': '' } },
    );

    const summary = await enrichLeads({ crawl: crawlOptions(), workspaceId: testWorkspaceId() });
    expect(summary.attempted).toBe(1);
    expect(summary.enriched).toBe(1);

    const restored = await Lead.findById(alNoor._id);
    expect(restored.enrichStatus).toBe('done');
    expect(restored.signals.excerpt).toContain('cares for families');
    expect(await SearchJob.findById(first.jobId)).not.toBeNull();
  });

  it('keeps the leads saved before a crash and marks the job failed', async () => {
    const rows = [
      { name: 'Crash One', phone: '+971 50 222 1111', city: 'Dubai', country: 'AE' },
      { name: 'Crash Two', phone: '+971 50 222 2222', city: 'Dubai', country: 'AE' },
    ];
    const crashSource = {
      type: 'csv',
      async *discover() {
        yield rows[0];
        yield rows[1];
        throw new Error('forced crash');
      },
    };

    const result = await runJob(SPEC, {
      source: crashSource,
      settings,
      crawl: crawlOptions(),
      workspaceId: testWorkspaceId(),
    });
    expect(result.status).toBe('failed');
    expect(result.exitCode).toBe(1);
    expect(await Lead.countDocuments()).toBe(2);
    expect((await SearchJob.findById(result.jobId)).status).toBe('failed');
  });

  it('stops cleanly when the source is blocked', async () => {
    const source = {
      type: 'apify',
      async *discover() {
        yield { name: 'Before Block', phone: '+971 50 444 5555', city: 'Dubai', country: 'AE' };
        throw new SourceBlockedError('actor run was blocked');
      },
    };

    const result = await runJob(SPEC, {
      source,
      settings,
      crawl: crawlOptions(),
      workspaceId: testWorkspaceId(),
    });
    expect(result.status).toBe('blocked');
    expect(result.exitCode).toBe(2);
    expect(await Lead.countDocuments()).toBe(1);
    expect(result.errors[0]).toContain('blocked');
  });

  it('writes nothing on a dry run', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const result = await runOnce({ dryRun: true });
    log.mockRestore();

    expect(result.counts.new).toBe(4);
    expect(await Lead.countDocuments()).toBe(0);
    expect(await SearchJob.countDocuments()).toBe(0);
  });
});
