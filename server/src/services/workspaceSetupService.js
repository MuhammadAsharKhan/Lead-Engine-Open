import { MessageTemplate, Setting, Workspace, loadSettings } from '@lead-engine/shared';
import { DEFAULT_TEMPLATES } from './defaultTemplates.js';

/**
 * Inserts any missing default template. `$setOnInsert` leaves existing rows alone, so re-running
 * this never overwrites wording an operator has edited.
 */
export async function seedDefaultTemplates(workspaceId) {
  await MessageTemplate.bulkWrite(
    DEFAULT_TEMPLATES.map((template) => ({
      updateOne: {
        filter: { workspaceId, name: template.name },
        update: {
          $setOnInsert: { ...template, workspaceId, language: 'en', version: 1, active: true },
        },
        upsert: true,
      },
    })),
  );
  return MessageTemplate.find({ workspaceId, active: true });
}

/** Creates the default Setting document and the 13 templates for a new workspace. */
export async function setupWorkspaceDefaults(workspaceId) {
  await loadSettings(workspaceId);
  await seedDefaultTemplates(workspaceId);
}

/** Best-effort cleanup when provisioning fails, so the next sign-in can try again cleanly. */
export async function discardProvisionedWorkspace(workspaceId) {
  await Promise.all([
    Setting.deleteMany({ workspaceId }),
    MessageTemplate.deleteMany({ workspaceId }),
    Workspace.deleteOne({ _id: workspaceId }),
  ]);
}
