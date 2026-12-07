import { Activity, TERMINAL_STAGES, requireWorkspaceId, stageRank } from '@lead-engine/shared';
import { httpError } from '../http.js';

/**
 * Automatic moves go forward by rank only; terminal stages are reachable from anywhere.
 * A manual change from the UI may set any stage.
 */
export function canMoveStage(from, to, { manual = false } = {}) {
  if (from === to) return true;
  if (manual) return true;
  if (TERMINAL_STAGES.includes(to)) return true;
  return stageRank(to) > stageRank(from);
}

export function assertStageMove(from, to, options) {
  if (!canMoveStage(from, to, options)) {
    throw httpError(422, `Cannot move a lead from "${from}" to "${to}"`);
  }
}

/**
 * Sets the new stage and writes the `stage_change` activity. The caller saves the lead.
 * Returns null when the stage did not change.
 */
export async function moveStage(lead, to, { manual = false, reason, at = new Date(), workspaceId } = {}) {
  const tenant = requireWorkspaceId(workspaceId ?? lead.workspaceId);
  const from = lead.stage;
  assertStageMove(from, to, { manual });
  if (from === to) return null;
  lead.stage = to;
  return Activity.create({
    workspaceId: tenant,
    leadId: lead._id,
    type: 'stage_change',
    summary: reason ? `${from} -> ${to} (${reason})` : `${from} -> ${to}`,
    at,
    meta: { from, to, reason: reason ?? null },
  });
}
