import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import mongoose from 'mongoose';

/**
 * A JSON dump gzipped to `BACKUP_DIR`, keeping the last 14 files (DOC-3 section 9).
 *
 * Implemented in Node rather than with mongodump/mongorestore, so the command works on a
 * machine without the MongoDB tools. ObjectIds, dates and buffers are encoded explicitly so
 * a restore gets the same types back.
 */

const KEEP_BACKUPS = 14;
const FILE_PATTERN = /^lead-engine-\d{8}-\d{6}\.json\.gz$/;

export function backupDir() {
  return process.env.BACKUP_DIR || './backups';
}

export function backupFileName(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `lead-engine-${stamp}.json.gz`;
}

function encode(value) {
  if (value instanceof mongoose.Types.ObjectId) return { $oid: value.toHexString() };
  if (value instanceof Date) return { $date: value.toISOString() };
  if (Buffer.isBuffer(value)) return { $binary: value.toString('base64') };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, encode(entry)]));
  }
  return value;
}

function decode(value) {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    if (typeof value.$oid === 'string') return new mongoose.Types.ObjectId(value.$oid);
    if (typeof value.$date === 'string') return new Date(value.$date);
    if (typeof value.$binary === 'string') return Buffer.from(value.$binary, 'base64');
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, decode(entry)]));
  }
  return value;
}

/** Keep the newest `KEEP_BACKUPS` dumps; return the names that were removed. */
export async function pruneBackups(dir = backupDir(), keep = KEEP_BACKUPS) {
  const files = (await readdir(dir)).filter((name) => FILE_PATTERN.test(name)).sort();
  const extra = files.slice(0, Math.max(0, files.length - keep));
  for (const name of extra) await unlink(path.join(dir, name));
  return extra;
}

/**
 * Write one dump. `connection` defaults to the live mongoose connection.
 *
 * With a `workspaceId` the dump holds only that tenant: its Workspace row, its users and
 * every document that carries the id. Without one the dump is the whole database, which is
 * an operator-level backup.
 *
 * @returns {Promise<{ file: string, path: string, collections: Record<string, number>, removed: string[] }>}
 */
export async function dumpDatabase({ connection = mongoose.connection, dir = backupDir(), workspaceId } = {}) {
  const collections = (await connection.db.collections()).sort((left, right) =>
    left.collectionName.localeCompare(right.collectionName),
  );

  const scopeFor = (name) => {
    if (!workspaceId) return {};
    if (name === 'workspaces') return { _id: workspaceId };
    return { workspaceId };
  };

  const dump = {};
  for (const collection of collections) {
    dump[collection.collectionName] = await collection.find(scopeFor(collection.collectionName)).toArray();
  }

  await mkdir(dir, { recursive: true });
  const file = backupFileName();
  const target = path.join(dir, file);
  await writeFile(target, gzipSync(Buffer.from(JSON.stringify(encode(dump)))));

  const removed = await pruneBackups(dir);
  const counts = Object.fromEntries(
    Object.entries(dump).map(([name, documents]) => [name, documents.length]),
  );
  return { file, path: target, collections: counts, removed };
}

/** Newest dump in the directory, or null. */
export async function latestBackup(dir = backupDir()) {
  const files = (await readdir(dir).catch(() => [])).filter((name) => FILE_PATTERN.test(name)).sort();
  return files.length ? path.join(dir, files[files.length - 1]) : null;
}

export async function readBackup(filePath) {
  const raw = JSON.parse(gunzipSync(await readFile(filePath)).toString('utf8'));
  return decode(raw);
}

/** Replace a scratch database with the dump; returns the document count per collection. */
export async function restoreBackup({ file, connection }) {
  const dump = await readBackup(file);
  const existing = await connection.db.collections();
  for (const collection of existing) await collection.drop().catch(() => {});

  const counts = {};
  for (const [name, documents] of Object.entries(dump)) {
    if (documents.length) await connection.db.collection(name).insertMany(documents);
    counts[name] = documents.length;
  }
  return counts;
}

/**
 * Restore into `lead_engine_restore` and compare collection counts with the source.
 * Returns a printable report; `ok` is false when any collection differs.
 */
export async function restoreCheck({
  sourceConnection = mongoose.connection,
  sourceUri = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/lead_engine',
  file,
  dir = backupDir(),
} = {}) {
  const backupFile = file ?? (await latestBackup(dir));
  if (!backupFile) return { ok: false, file: null, rows: [], message: 'No backup found. Run npm run backup first.' };

  const scratchUri = new URL(sourceUri);
  scratchUri.pathname = '/lead_engine_restore';

  const scratch = mongoose.createConnection(scratchUri.toString(), {
    serverSelectionTimeoutMS: 15000,
  });
  await scratch.asPromise();
  try {
    const restored = await restoreBackup({ file: backupFile, connection: scratch });

    const source = {};
    for (const collection of await sourceConnection.db.collections()) {
      source[collection.collectionName] = await collection.countDocuments({});
    }

    const names = [...new Set([...Object.keys(source), ...Object.keys(restored)])].sort();
    const rows = names.map((name) => ({
      collection: name,
      source: source[name] ?? 0,
      restored: restored[name] ?? 0,
    }));
    const ok = rows.every((row) => row.source === row.restored);
    return { ok, file: backupFile, rows, message: ok ? 'Counts match.' : 'Counts differ.' };
  } finally {
    await scratch.close();
  }
}
