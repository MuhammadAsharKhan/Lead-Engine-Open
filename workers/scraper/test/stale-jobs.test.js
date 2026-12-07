import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SearchJob } from '@lead-engine/shared';
import { reapStaleJobs } from '../src/jobs/index.js';
import { clearDb, startMongo, stopMongo, testWorkspaceId } from './mongo.js';

const MINUTE = 60_000;

beforeAll(startMongo);
afterAll(stopMongo);
beforeEach(clearDb);

function runningJob(fields = {}) {
  return SearchJob.create({
    workspaceId: testWorkspaceId(),
    industry: 'clinics',
    city: 'Dubai',
    country: 'AE',
    status: 'running',
    ...fields,
  });
}

describe('reapStaleJobs', () => {
  it('fails a running job whose heartbeat stopped', async () => {
    const job = await runningJob({ startedAt: new Date(Date.now() - 20 * MINUTE), heartbeatAt: new Date(Date.now() - 10 * MINUTE) });

    expect(await reapStaleJobs()).toBe(1);

    const after = await SearchJob.findById(job._id).lean();
    expect(after.status).toBe('failed');
    expect(after.finishedAt).toBeInstanceOf(Date);
    expect(after.errors[0]).toMatch(/no heartbeat/);
  });

  it('leaves a job that is still reporting alone', async () => {
    const job = await runningJob({ startedAt: new Date(Date.now() - 90 * MINUTE), heartbeatAt: new Date() });

    expect(await reapStaleJobs()).toBe(0);
    expect((await SearchJob.findById(job._id).lean()).status).toBe('running');
  });

  it('reaps a job from before heartbeats existed using its start time', async () => {
    const job = await runningJob({ startedAt: new Date(Date.now() - 20 * MINUTE) });

    expect(await reapStaleJobs()).toBe(1);
    expect((await SearchJob.findById(job._id).lean()).status).toBe('failed');
  });

  it('never touches a finished job', async () => {
    const job = await runningJob({ status: 'done', startedAt: new Date(Date.now() - 20 * MINUTE) });

    expect(await reapStaleJobs()).toBe(0);
    expect((await SearchJob.findById(job._id).lean()).status).toBe('done');
  });
});
