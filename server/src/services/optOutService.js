import { OptOut, requireWorkspaceId } from '@lead-engine/shared';

/** Writes one OptOut row per email, phone and domain of the lead, inside its workspace. */
export async function writeOptOutsForLead(lead, reason = 'do_not_contact', workspaceId) {
  const tenant = requireWorkspaceId(workspaceId ?? lead?.workspaceId);
  const at = new Date();
  const rows = [];
  for (const email of lead.emails ?? []) {
    if (email?.address) rows.push({ type: 'email', value: email.address.toLowerCase() });
  }
  for (const phone of lead.phones ?? []) {
    if (phone?.e164) rows.push({ type: 'phone', value: phone.e164.toLowerCase() });
  }
  if (lead.domain) rows.push({ type: 'domain', value: lead.domain.toLowerCase() });
  if (!rows.length) return 0;

  await OptOut.bulkWrite(
    rows.map((row) => ({
      updateOne: {
        filter: { workspaceId: tenant, type: row.type, value: row.value },
        update: { $setOnInsert: { ...row, workspaceId: tenant, reason, at } },
        upsert: true,
      },
    })),
  );
  return rows.length;
}
