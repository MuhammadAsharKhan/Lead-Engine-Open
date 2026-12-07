/**
 * `npm run migrate:multitenant -- [--name "Acme"] [--email owner@acme.com]`
 * `npm run migrate:multitenant -- --workspace <workspaceId>`
 *
 * Turns a single-operator database into a multi-tenant one:
 *
 * 1. resolves (or creates) the workspace and its owner user;
 * 2. backfills `workspaceId` on every tenant collection that is missing it;
 * 3. makes sure the workspace has its own settings document;
 * 4. drops the legacy global unique indexes and builds the per-tenant ones.
 *
 * It is safe to re-run: documents that already carry a workspace are never touched, and a
 * missing index is simply created.
 */
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import {
  Activity,
  AiCache,
  AiUsage,
  Lead,
  Message,
  MessageTemplate,
  OptOut,
  SearchJob,
  Setting,
  Task,
  User,
  Workspace,
  loadSettings,
  requireWorkspaceId,
} from '@lead-engine/shared';
import { config } from '../config.js';
import { connectDatabase, disconnectDatabase } from '../db.js';
import { ensureWorkspace, findWorkspace } from '../services/workspaceService.js';

/** Every tenant collection except settings, which needs its own duplicate handling below. */
const TENANT_MODELS = [Lead, Message, Activity, Task, MessageTemplate, SearchJob, OptOut, AiCache, AiUsage];

/**
 * Indexes from the single-tenant schema. They are global, so they would reject two tenants
 * storing the same domain, opt-out address or AI cache key.
 */
const LEGACY_INDEXES = [
  [Lead, 'domain_1'],
  [Message, 'leadId_1_channel_1_kind_1_step_1_status_1'],
  [OptOut, 'type_1_value_1'],
  [AiCache, 'key_1'],
  [AiUsage, 'day_1'],
];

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

/**
 * Gives the workspace exactly one settings document.
 *
 * A legacy database can hold several: the old singleton was created by whichever process
 * started first, so a redeploy or a restored backup can leave copies behind. The most
 * recently updated one carries the real configuration, so it is kept and the others are
 * archived to `settings_legacy` before removal, because the per-workspace unique index
 * allows only one.
 *
 * @returns {Promise<{ found: number, archived: number }>}
 */
async function claimSettings(workspace, log) {
  const docs = await Setting.find({
    $or: [{ workspaceId: workspace._id }, { workspaceId: { $exists: false } }, { workspaceId: null }],
  }).sort({ updatedAt: -1, createdAt: -1, _id: -1 });

  if (!docs.length) {
    log('  settings: none, defaults will be created');
    return { found: 0, archived: 0 };
  }

  const [keep, ...extras] = docs;
  await Setting.updateOne({ _id: keep._id }, { $set: { workspaceId: workspace._id } });
  log(`  settings: ${docs.length} document(s), keeping ${keep._id}`);

  if (extras.length) {
    const archive = mongoose.connection.db.collection(`${Setting.collection.collectionName}_legacy`);
    for (const doc of extras) {
      await archive.replaceOne({ _id: doc._id }, doc.toObject(), { upsert: true });
    }
    await Setting.deleteMany({ _id: { $in: extras.map((doc) => doc._id) } });
    log(`  settings: archived ${extras.length} duplicate(s) to ${archive.collectionName}`);
  }

  return { found: docs.length, archived: extras.length };
}

async function dropLegacyIndexes(log) {
  for (const [model, name] of LEGACY_INDEXES) {
    try {
      await model.collection.dropIndex(name);
      log(`  dropped ${model.collection.collectionName}.${name}`);
    } catch (error) {
      // 26/27 are "namespace not found" and "index not found": nothing to drop.
      if (error?.code !== 26 && error?.code !== 27) throw error;
    }
  }
}

/**
 * Runs the upgrade against an already connected database.
 *
 * @param {{ workspaceId?: string, name?: string, email?: string, firebaseUid?: string, ownerName?: string, log?: Function }} options
 */
export async function migrateMultitenant({
  workspaceId,
  name,
  email,
  firebaseUid,
  ownerName,
  log = console.log,
} = {}) {
  const workspace = workspaceId
    ? await findWorkspace(requireWorkspaceId(workspaceId))
    : (
        await ensureWorkspace({
          name,
          ownerEmail: email,
          ownerFirebaseUid: firebaseUid,
          ownerName,
        })
      ).workspace;

  log(`Workspace ${workspace._id} ("${workspace.name}")`);

  const backfilled = {};
  for (const model of TENANT_MODELS) {
    const filter = { $or: [{ workspaceId: { $exists: false } }, { workspaceId: null }] };
    const count = await model.countDocuments(filter);
    backfilled[model.collection.collectionName] = count;
    if (count) await model.updateMany(filter, { $set: { workspaceId: workspace._id } });
    log(`  ${model.collection.collectionName}: ${count} document(s) backfilled`);
  }

  // The tenant must have exactly one settings document, even when it had none before.
  const settings = await claimSettings(workspace, log);
  backfilled.settings = settings.found;
  await loadSettings(workspace._id);

  log('Dropping legacy global indexes:');
  await dropLegacyIndexes(log);

  log('Syncing model indexes:');
  for (const model of [...TENANT_MODELS, Setting, Workspace, User]) {
    await model.syncIndexes();
    log(`  ${model.collection.collectionName}: ok`);
  }

  return {
    workspaceId: String(workspace._id),
    workspaceName: workspace.name,
    backfilled,
    archivedSettings: settings.archived,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await connectDatabase(config().mongodbUri);
  try {
    const summary = await migrateMultitenant({
      workspaceId: args.workspace ?? process.env.WORKSPACE_ID,
      name: args.name ?? process.env.WORKSPACE_NAME,
      email: args.email ?? process.env.WORKSPACE_OWNER_EMAIL,
      firebaseUid: args['firebase-uid'] ?? process.env.WORKSPACE_OWNER_FIREBASE_UID,
      ownerName: args['owner-name'] ?? process.env.WORKSPACE_OWNER_NAME,
    });
    console.log(`Migration complete for workspace ${summary.workspaceId}.`);
  } finally {
    await disconnectDatabase();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(async (error) => {
    console.error(`Migration failed: ${error.message}`);
    await disconnectDatabase().catch(() => {});
    process.exit(1);
  });
}
