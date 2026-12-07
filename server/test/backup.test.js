import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, inject } from 'vitest';
import mongoose from 'mongoose';
import { Lead } from '@lead-engine/shared';
import {
  backupFileName,
  dumpDatabase,
  latestBackup,
  pruneBackups,
  readBackup,
  restoreCheck,
} from '../src/services/backupService.js';
import { clearDatabase, makeLead, seedSettings, startApi } from './support.js';

let app;
let dir;
let mongoUri;

beforeAll(async () => {
  mongoUri = inject('mongoUri');
  app = await startApi();
  dir = await mkdtemp(path.join(tmpdir(), 'lead-engine-backup-'));
});

beforeEach(async () => {
  await clearDatabase();
});

describe('backup and restore', () => {
  it('writes a dated gzip dump with the same document counts', async () => {
    await seedSettings();
    const leads = await Promise.all([makeLead(), makeLead(), makeLead()]);

    const result = await dumpDatabase({ dir });

    expect(result.file).toMatch(/^lead-engine-\d{8}-\d{6}\.json\.gz$/);
    expect(result.collections.leads).toBe(leads.length);
    expect(result.collections.settings).toBe(1);
    expect(await latestBackup(dir)).toBe(result.path);

    const dump = await readBackup(result.path);
    expect(dump.leads).toHaveLength(leads.length);
    // ObjectIds come back as ObjectIds, not strings.
    expect(dump.leads[0]._id).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(dump.leads[0].createdAt).toBeInstanceOf(Date);
    // Natural order is not insertion order, so compare the saved set, not the first row.
    expect(dump.leads.map((lead) => String(lead._id)).sort()).toEqual(
      leads.map((lead) => String(lead._id)).sort(),
    );
  });

  it('restores into lead_engine_restore and matches every count', async () => {
    await seedSettings();
    await makeLead({ name: 'Restore Me' });
    await makeLead({ name: 'Restore Me Too' });
    const { path: file } = await dumpDatabase({ dir });

    const report = await restoreCheck({ sourceUri: mongoUri, file, dir });

    expect(report.ok).toBe(true);
    expect(report.rows.every((row) => row.source === row.restored)).toBe(true);
    expect(report.rows.find((row) => row.collection === 'leads')).toMatchObject({ source: 2, restored: 2 });

    const scratch = mongoose.createConnection(
      new URL(mongoUri).toString().replace(/\/([^/?]*)(\?|$)/, '/lead_engine_restore$2'),
    );
    await scratch.asPromise();
    expect(await scratch.db.collection('leads').countDocuments()).toBe(2);
    await scratch.close();
  });

  it('keeps only the newest 14 dumps', async () => {
    const pruneDir = await mkdtemp(path.join(tmpdir(), 'lead-engine-prune-'));
    const base = new Date('2026-03-01T10:00:00Z');
    for (let index = 0; index < 16; index += 1) {
      const stamp = new Date(base.getTime() + index * 1000);
      await writeFile(path.join(pruneDir, backupFileName(stamp)), 'x');
    }

    const removed = await pruneBackups(pruneDir);
    const left = (await readdir(pruneDir)).sort();

    expect(removed).toHaveLength(2);
    expect(left).toHaveLength(14);
    expect(left[left.length - 1]).toBe(backupFileName(new Date(base.getTime() + 15 * 1000)));
  });

  it('reports a mismatch instead of pretending the restore worked', async () => {
    await makeLead();
    const { path: file } = await dumpDatabase({ dir });
    await makeLead({ name: 'Added After Backup' });

    const report = await restoreCheck({ sourceUri: mongoUri, file, dir });

    expect(report.ok).toBe(false);
    expect(report.rows.find((row) => row.collection === 'leads')).toMatchObject({ source: 2, restored: 1 });
  });

});
