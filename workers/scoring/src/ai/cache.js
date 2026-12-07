import { createHash } from 'node:crypto';
import { AiCache, requireWorkspaceId } from '@lead-engine/shared';

/** The prompt text is part of the version, so editing the prompt retires old cache entries. */
export function promptVersionFor(promptText) {
  const digest = createHash('sha256').update(String(promptText)).digest('hex').slice(0, 12);
  return `opener-${digest}`;
}

/** Hash of the excerpt plus the prompt version (DOC-2 section 5.5). */
export function cacheKeyFor(promptVersion, excerpt) {
  return createHash('sha256').update(`${promptVersion}\n${excerpt}`).digest('hex');
}

export async function readCachedOpener(key, workspaceId) {
  const tenant = requireWorkspaceId(workspaceId);
  const hit = await AiCache.findOne({ workspaceId: tenant, key }).lean();
  if (!hit) return null;
  return { opener: hit.opener, evidence: hit.evidence, promptVersion: hit.promptVersion };
}

export async function writeCachedOpener({ key, promptVersion, opener, evidence, workspaceId }) {
  const tenant = requireWorkspaceId(workspaceId);
  await AiCache.updateOne(
    { workspaceId: tenant, key },
    { $setOnInsert: { workspaceId: tenant, key, promptVersion, opener, evidence } },
    { upsert: true },
  );
}
