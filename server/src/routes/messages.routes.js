import express from 'express';
import {
  Activity,
  Lead,
  Message,
  Task,
  editCopySchema,
  idParamSchema,
  loadSettings,
  messageCreateSchema,
  messageListQuerySchema,
  messagePatchSchema,
  replySchema,
  sentSchema,
} from '@lead-engine/shared';
import { asyncHandler, httpError, parseBody, parseParams, parseQuery } from '../http.js';
import { canMoveStage, moveStage } from '../services/stageService.js';
import { cancelOpenTasks, completeFollowUpTask, createFollowUpTasks } from '../services/followupService.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The reply table from DOCUMENTATION-4 section 6. */
const REPLY_RULES = {
  positive: { stage: 'replied', task: { kind: 'demo', offsetDays: 1, ruleId: 'demo-after-reply' } },
  question: { stage: 'replied', task: { kind: 'custom', offsetDays: 0, ruleId: 'answer-question' } },
  not_now: { stage: 'nurture', task: { kind: 'custom', offsetDays: 30, ruleId: 'revisit' } },
  not_interested: { stage: 'lost' },
  wrong_person: { stage: null, task: { kind: 'custom', offsetDays: 2, ruleId: 'find-right-contact' } },
};

const STAGES_WITH_REPLY = new Set(['replied', 'demo_booked', 'demo_done', 'trial', 'won']);

export function createMessagesRouter() {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const query = parseQuery(messageListQuerySchema, req);
      const filter = { workspaceId: req.workspaceId };
      if (query.leadId) filter.leadId = query.leadId;
      if (query.channel) filter.channel = query.channel;
      if (query.kind) filter.kind = query.kind;
      if (query.step !== undefined) filter.step = query.step;
      if (query.status) filter.status = query.status;
      const messages = await Message.find(filter).sort({ createdAt: -1 }).limit(query.limit);
      res.json({ success: true, data: { messages } });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const input = parseBody(messageCreateSchema, req);
      const lead = await Lead.findOne({ _id: input.leadId, workspaceId: req.workspaceId });
      if (!lead || lead.optedOut) throw httpError(404, 'Lead not found');

      const existing = await Message.findOne({
        workspaceId: req.workspaceId,
        leadId: input.leadId,
        channel: input.channel,
        kind: input.kind,
        step: input.step,
        status: 'draft',
      });
      if (existing) throw httpError(409, 'An active draft already exists for this channel and step');

      const message = await Message.create({
        ...input,
        workspaceId: req.workspaceId,
        needsHumanReview: input.needsHumanReview ?? false,
      });
      res.status(201).json({ success: true, data: { message } });
    }),
  );

  router.patch(
    '/:id',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const input = parseBody(messagePatchSchema, req);
      const message = await Message.findOne({ _id: id, workspaceId: req.workspaceId });
      if (!message) throw httpError(404, 'Message not found');
      if (message.status !== 'draft') throw httpError(409, 'Only a draft can be edited');

      Object.assign(message, input);
      await message.save();
      res.json({ success: true, data: { message } });
    }),
  );

  /** Editing creates a copy so A/B statistics stay tied to the original template. */
  router.post(
    '/:id/edit-copy',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const input = parseBody(editCopySchema, req);
      const original = await Message.findOne({ _id: id, workspaceId: req.workspaceId });
      if (!original) throw httpError(404, 'Message not found');
      if (original.status !== 'draft') throw httpError(409, 'Only a draft can be copied for editing');

      original.status = 'superseded';
      await original.save();

      const copy = await Message.create({
        workspaceId: req.workspaceId,
        leadId: original.leadId,
        channel: original.channel,
        kind: original.kind,
        step: original.step,
        templateId: original.templateId,
        variant: original.variant,
        subject: input.subject ?? original.subject,
        subjectAlternatives: input.subjectAlternatives ?? original.subjectAlternatives,
        body: input.body,
        language: original.language,
        evidence: original.evidence,
        generatedBy: 'human',
        promptVersion: original.promptVersion,
        copyOf: original._id,
        status: 'draft',
        needsHumanReview: original.needsHumanReview,
      });

      res.status(201).json({ success: true, data: { message: copy, supersededId: original._id } });
    }),
  );

  /** Atomic draft -> sent. A second call, from any tab, gets 409. */
  router.post(
    '/:id/sent',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      parseBody(sentSchema, req);
      const now = new Date();

      const message = await Message.findOneAndUpdate(
        { _id: id, workspaceId: req.workspaceId, status: 'draft' },
        { $set: { status: 'sent', sentAt: now } },
        { new: false },
      );
      if (!message) {
        const exists = await Message.exists({ _id: id, workspaceId: req.workspaceId });
        if (!exists) throw httpError(404, 'Message not found');
        throw httpError(409, 'Already sent');
      }

      const lead = await Lead.findOne({ _id: message.leadId, workspaceId: req.workspaceId });
      if (!lead) throw httpError(404, 'Lead not found');
      const settings = await loadSettings(req.workspaceId);

      const snapshot = {
        messageId: message._id,
        stage: lead.stage,
        firstContactedAt: lead.firstContactedAt ?? null,
        lastContactedAt: lead.lastContactedAt ?? null,
        nextActionAt: lead.nextActionAt ?? null,
        createdTaskIds: [],
      };

      let tasks = [];
      if (message.kind === 'first') {
        const wasNew = lead.stage === 'new';
        lead.lastContactedAt = now;
        if (wasNew) {
          await moveStage(lead, 'contacted', {
            reason: 'first message sent',
            at: now,
            workspaceId: req.workspaceId,
          });
          lead.firstContactedAt = lead.firstContactedAt ?? now;
          tasks = await createFollowUpTasks({
            leadId: lead._id,
            sentAt: now,
            followUpDays: settings.followUpDays,
            sourceMessageId: message._id,
            workspaceId: req.workspaceId,
          });
          snapshot.createdTaskIds = tasks.map((task) => task._id);
        }
        await lead.save();
      } else {
        await completeFollowUpTask({ leadId: lead._id, step: message.step, workspaceId: req.workspaceId });
        lead.lastContactedAt = now;
        const totalSteps = settings.followUpDays?.length || 3;
        const closedStage = ['nurture', 'lost', 'do_not_contact'].includes(lead.stage) || STAGES_WITH_REPLY.has(lead.stage);
        if (message.step >= totalSteps && !closedStage) {
          await moveStage(lead, 'nurture', {
            reason: 'no reply after the last follow-up',
            at: now,
            workspaceId: req.workspaceId,
          });
        }
        await lead.save();
      }

      const activity = await Activity.create({
        workspaceId: req.workspaceId,
        leadId: lead._id,
        type: 'sent',
        channel: message.channel,
        summary: `${message.kind} message sent (${message.channel})`,
        at: now,
        meta: snapshot,
      });

      res.json({
        success: true,
        data: {
          message: await Message.findOne({ _id: message._id, workspaceId: req.workspaceId }),
          lead,
          tasks,
          activity,
        },
      });
    }),
  );

  router.post(
    '/:id/reply',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const { replyType, note } = parseBody(replySchema, req);

      const message = await Message.findOne({ _id: id, workspaceId: req.workspaceId });
      if (!message) throw httpError(404, 'Message not found');
      const lead = await Lead.findOne({ _id: message.leadId, workspaceId: req.workspaceId });
      if (!lead) throw httpError(404, 'Lead not found');
      const now = new Date();

      message.replyType = replyType;
      message.replyNote = note ?? null;
      message.repliedAt = now;
      await message.save();

      const cancelledTasks = await cancelOpenTasks(lead._id, req.workspaceId);
      const rule = REPLY_RULES[replyType];

      let target = rule.stage ?? lead.stage;
      // From nurture, a logged reply brings the lead back to replied.
      if (lead.stage === 'nurture' && target === 'nurture') target = 'replied';

      if (target !== lead.stage && canMoveStage(lead.stage, target)) {
        await moveStage(lead, target, { reason: `reply: ${replyType}`, at: now, workspaceId: req.workspaceId });
      }
      if (replyType === 'not_interested') lead.lostReason = 'not interested';
      await lead.save();

      let task = null;
      if (rule.task) {
        task = await Task.create({
          workspaceId: req.workspaceId,
          leadId: lead._id,
          kind: rule.task.kind,
          step: 0,
          dueAt: new Date(now.getTime() + rule.task.offsetDays * DAY_MS),
          status: 'open',
          ruleId: rule.task.ruleId,
        });
      }

      res.json({
        success: true,
        data: { message, lead, replyType, cancelledTasks, task },
      });
    }),
  );

  return router;
}
