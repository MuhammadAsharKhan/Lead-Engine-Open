/**
 * True while the workspace still carries the placeholder name from provisioning or seeding:
 * "<owner>'s workspace" or "Default workspace". Anything else is a name the user chose.
 */
const PLACEHOLDER = /^(default workspace|.+['\u2019]s workspace)$/i;

export function needsWorkspaceOnboarding(name) {
  const trimmed = String(name ?? '').trim();
  return !trimmed || PLACEHOLDER.test(trimmed);
}
