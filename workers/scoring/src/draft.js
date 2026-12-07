import { Message, MessageTemplate, checkMessage, loadSettings, requireWorkspaceId } from '@lead-engine/shared';
import { createAiClient } from './ai/client.js';
import { requestAiOpener } from './ai/opener.js';
import { pickTemplate, renderBody, renderLine } from './templates.js';

/** Up to three other subjects for the same channel, kind and step (DOC-2 section 5.3). */
function alternativeSubjects(templates, chosen, context) {
  const wanted = new Set();
  for (const template of templates) {
    if (template._id && chosen._id && String(template._id) === String(chosen._id)) continue;
    if (template.channel !== chosen.channel || template.kind !== chosen.kind) continue;
    if (Number(template.step ?? 0) !== Number(chosen.step ?? 0)) continue;
    if (!template.subject) continue;
    wanted.add(renderLine(template.subject, context));
  }
  return [...wanted].slice(0, 3);
}

/**
 * Build a draft in memory. No database access, so the golden-set evaluation can use it
 * with plain lead objects.
 *
 * @returns {{ template: object, message: object }}
 */
export function buildDraftMessage({
  lead,
  templates,
  settings,
  channel,
  kind = 'first',
  step = 0,
  opener = '',
  evidence,
  promptVersion,
  language = 'en',
}) {
  // Prefer the requested language; a lead with no English template falls back to the
  // template that exists, which then carries needsHumanReview (DOC-2 section 5.4).
  const chosen =
    pickTemplate(templates, { lead, channel, kind, step, language }) ??
    pickTemplate(templates, { lead, channel, kind, step, language: null });
  if (!chosen) {
    throw new Error(
      `No active ${channel} ${kind} template for step ${step}. Add one on the Templates screen and try again.`,
    );
  }

  const body = renderBody(chosen.body, { lead, settings, opener });
  const subject = chosen.subject ? renderBody(chosen.subject, { lead, settings, opener }) : undefined;
  const draftLanguage = chosen.language ?? 'en';

  return {
    template: chosen,
    message: {
      templateId: chosen._id,
      variant: chosen.variant,
      subject,
      subjectAlternatives: chosen.subject ? alternativeSubjects(templates, chosen, { lead, settings, opener }) : [],
      body,
      language: draftLanguage,
      evidence,
      promptVersion,
      needsHumanReview: draftLanguage !== 'en',
    },
  };
}

/** The opener is only useful when the selected template has a place for it. */
export function templateUsesOpener(templates, { lead, channel, kind = 'first', step = 0 } = {}) {
  const chosen =
    pickTemplate(templates, { lead, channel, kind, step, language: 'en' }) ??
    pickTemplate(templates, { lead, channel, kind, step, language: null });
  return Boolean(chosen?.body?.includes('{{opener}}'));
}

/** AI writes first messages only, for tier A and B leads with website text (DOC-2 section 5.3). */
export function aiEligible({ lead, channel, kind = 'first', step = 0, client } = {}) {
  void channel;
  if (kind !== 'first' || Number(step) !== 0) return false;
  if (!['A', 'B'].includes(lead?.tier)) return false;
  if (!String(lead?.signals?.excerpt ?? '').trim()) return false;
  return Boolean(client?.configured);
}

/**
 * `generateDraft(lead, { channel, kind, step, settings, useAi })` (DOC-2 section 7).
 * The AI opener is optional: any failure, unsafe output or missing evidence falls back to
 * the template, and every saved draft is checked by checkMessage first.
 */
export async function generateDraft(
  lead,
  { channel, kind = 'first', step = 0, settings, useAi = true, templates, client, now, workspaceId } = {},
) {
  if (!lead?._id) throw new Error('A saved lead is required to generate a draft.');
  if (lead.optedOut) throw new Error('This lead has opted out, so no draft was generated.');

  const tenant = requireWorkspaceId(workspaceId ?? lead.workspaceId);
  const activeSettings = settings ?? (await loadSettings(tenant));
  const activeTemplates = templates ?? (await MessageTemplate.find({ workspaceId: tenant, active: true }));
  const aiClient = client ?? createAiClient();

  let opener = null;
  if (
    useAi &&
    aiEligible({ lead, channel, kind, step, client: aiClient }) &&
    templateUsesOpener(activeTemplates, { lead, channel, kind, step })
  ) {
    opener = await requestAiOpener(lead, {
      settings: activeSettings,
      client: aiClient,
      now,
      workspaceId: tenant,
    });
  }

  const compose = (ai) =>
    buildDraftMessage({
      lead,
      templates: activeTemplates,
      settings: activeSettings,
      channel,
      kind,
      step,
      opener: ai?.opener ?? '',
      evidence: ai?.evidence,
      promptVersion: ai?.promptVersion,
    });

  let built = compose(opener);
  let check = checkMessage({ message: built.message, lead, settings: activeSettings, channel });

  // An opener that breaks a guardrail is discarded; the template alone gets a second chance.
  let usedAi = Boolean(opener);
  if (opener && !check.ok) {
    opener = null;
    usedAi = false;
    built = compose(null);
    check = checkMessage({ message: built.message, lead, settings: activeSettings, channel });
  }

  if (!check.ok) {
    throw new Error(
      `The ${channel} template "${built.template.name}" cannot be used: ${check.problems.join(' ')} Nothing was saved.`,
    );
  }

  // Supersede first: one active draft per lead, channel, kind and step.
  await Message.updateMany(
    { workspaceId: tenant, leadId: lead._id, channel, kind, step, status: 'draft' },
    { $set: { status: 'superseded' } },
  );

  return Message.create({
    workspaceId: tenant,
    leadId: lead._id,
    channel,
    kind,
    step,
    ...built.message,
    generatedBy: usedAi ? 'ai' : 'template',
    copyOf: null,
    status: 'draft',
  });
}
