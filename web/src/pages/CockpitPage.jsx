import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { checkMessage } from '@lead-engine/shared/guardrails';
import { api } from '../api/client.js';
import { ChannelTabs } from '../components/cockpit/ChannelTabs.jsx';
import { DailyCounter } from '../components/cockpit/DailyCounter.jsx';
import { LeadCard } from '../components/cockpit/LeadCard.jsx';
import { MessagePane } from '../components/cockpit/MessagePane.jsx';
import { ReplyDialog } from '../components/cockpit/ReplyDialog.jsx';
import { UndoToast } from '../components/cockpit/UndoToast.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { Dialog } from '../components/ui/Dialog.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { ErrorState } from '../components/ui/ErrorState.jsx';
import { PageSkeleton } from '../components/ui/Skeleton.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { composeMessage } from '../lib/compose.js';
import { CHANNEL_LABELS } from '../lib/format.js';
import { emailLinks, linkedInSearchUrl, whatsAppLink } from '../lib/links.js';
import { SHORTCUTS, resolveShortcut } from '../lib/shortcuts.js';

const MODES = [
  { value: 'new', label: 'New' },
  { value: 'followup', label: 'Follow-ups' },
];

const OPEN_LABEL = {
  whatsapp: 'Open WhatsApp',
  email: 'Open in mail app',
  linkedin: 'Open profile',
};

/** One page, keyboard first, and it never sends anything by itself (DOC-4 section 2). */
export function CockpitPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState('new');
  const [channel, setChannel] = useState('email');
  const [edit, setEdit] = useState({ id: null, body: '' });
  const [profile, setProfile] = useState({ id: null, url: '' });
  const [replyOpen, setReplyOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideKey, setOverrideKey] = useState(null);
  const [undo, setUndo] = useState(null);
  const [busy, setBusy] = useState(false);

  const settingsQuery = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  const countersQuery = useQuery({
    queryKey: ['cockpit-counters'],
    queryFn: api.cockpitCounters,
    refetchInterval: 30000,
  });
  const queueQuery = useQuery({
    queryKey: ['cockpit-queue', mode, channel],
    queryFn: () => api.cockpitQueue({ mode, channel, limit: 30 }),
  });

  const settings = settingsQuery.data;
  const channelCounters = countersQuery.data?.counters?.[mode];
  const item = queueQuery.data?.items?.[0] ?? null;
  const lead = item?.lead ?? null;
  const draft = item?.draft ?? null;
  const contact = item?.contact ?? null;

  const draftBody = draft?.body ?? '';
  const body = edit.id && edit.id === draft?._id ? edit.body : draftBody;
  const dirty = Boolean(draft) && body !== draftBody;
  const profileValue = profile.id === lead?._id ? profile.url : (lead?.social?.linkedin ?? '');

  const composed = useMemo(
    () =>
      composeMessage({
        channel,
        body,
        subject: draft?.subject,
        kind: draft?.kind ?? (mode === 'followup' ? 'followup' : 'first'),
        sender: settings?.sender ?? {},
      }),
    [channel, body, draft?.subject, draft?.kind, mode, settings],
  );

  const guard = useMemo(() => {
    if (!draft || !lead || !settings) return { ok: true, problems: [] };
    return checkMessage({
      message: {
        body: composed.text,
        subject: composed.subject,
        language: draft.language ?? 'en',
        needsHumanReview: draft.needsHumanReview,
      },
      lead,
      settings,
      channel,
    });
  }, [draft, lead, settings, composed, channel]);

  const capInfo = channelCounters?.[channel];
  const cap = capInfo?.cap ?? 0;
  const remaining = capInfo?.remaining ?? 0;
  const leadKey = lead ? `${lead._id}:${channel}` : null;
  const overridden = Boolean(overrideKey) && overrideKey === leadKey;
  const blocked = cap === 0 || (remaining <= 0 && !overridden);

  const email = useMemo(
    () => emailLinks({ to: contact?.address ?? '', subject: draft?.subject ?? '', text: composed.text }),
    [contact?.address, draft?.subject, composed.text],
  );

  const linkedinLimit = settings?.linkedinNoteLimit ?? 200;
  const linkedinTooLong = channel === 'linkedin' && composed.text.length > linkedinLimit;
  const emailUnusable =
    channel === 'email' &&
    (!contact ||
      contact.verified === 'invalid' ||
      contact.mxOk === false ||
      Boolean(contact.bouncedAt));
  const canOpen = Boolean(draft) && guard.ok && !blocked && !emailUnusable && !linkedinTooLong;

  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['cockpit-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['cockpit-counters'] }),
      queryClient.invalidateQueries({ queryKey: ['today'] }),
    ]);
  }, [queryClient]);

  const copyText = useCallback(
    async (text, label = 'Message') => {
      try {
        await navigator.clipboard.writeText(text);
        toast(`${label} copied.`);
      } catch {
        toast('Copy is not available here; select the text and copy it.', 'danger');
      }
    },
    [toast],
  );

  const openChannel = useCallback(() => {
    if (!canOpen) {
      toast(guard.ok ? 'Fix the draft or the cap before opening.' : guard.problems[0], 'danger');
      return;
    }
    if (channel === 'whatsapp') {
      window.open(whatsAppLink(contact?.e164, composed.text), '_blank', 'noopener,noreferrer');
      return;
    }
    if (channel === 'email') {
      window.open(email.mailto, '_blank', 'noopener,noreferrer');
      return;
    }
    if (lead?.social?.linkedin) {
      window.open(lead.social.linkedin, '_blank', 'noopener,noreferrer');
      return;
    }
    window.open(linkedInSearchUrl(lead?.name), '_blank', 'noopener,noreferrer');
  }, [canOpen, guard, channel, contact?.e164, composed.text, email.mailto, lead, toast]);

  const markSent = useCallback(async () => {
    if (!draft) return;
    if (blocked) {
      setOverrideOpen(true);
      return;
    }
    if (!guard.ok) {
      toast(guard.problems[0], 'danger');
      return;
    }
    setBusy(true);
    try {
      const data = await api.sendMessage(draft._id);
      setUndo({ activityId: data.activity?._id ?? null, seconds: settings?.undoSeconds ?? 30 });
      toast('Marked sent. Now press Send in the app.', 'success');
      await refresh();
    } catch (error) {
      if (error.status === 409) {
        toast('Already sent in another tab.', 'info');
        await refresh();
      } else {
        toast(error.message, 'danger');
      }
    } finally {
      setBusy(false);
    }
  }, [draft, blocked, guard, settings?.undoSeconds, toast, refresh]);

  const runAction = useCallback(
    async (action) => {
      if (action.startsWith('channel-')) {
        const next = action.replace('channel-', '');
        if ((channelCounters?.[next]?.cap ?? 0) > 0) setChannel(next);
        return;
      }
      switch (action) {
        case 'open':
          openChannel();
          return;
        case 'copy':
          if (composed.text) copyText(composed.text);
          return;
        case 'sent':
          await markSent();
          return;
        case 'reply':
          if (draft) setReplyOpen(true);
          return;
        case 'help':
          setHelpOpen(true);
          return;
        case 'undo':
          if (undo?.activityId) await undoLast();
          return;
        default:
          break;
      }
      if (!lead) return;
      setBusy(true);
      try {
        if (action === 'skip') {
          await api.skipLead(lead._id);
          toast('Skipped for today.');
        } else if (action === 'snooze') {
          await api.snoozeLead(lead._id, 3);
          toast('Snoozed for 3 days.');
        } else if (action === 'not-interested') {
          if (!draft) throw new Error('Mark sent first; a reply is logged against a message.');
          await api.replyMessage(draft._id, 'not_interested');
          toast('Marked not interested.');
        } else if (action === 'wrong-person') {
          if (!draft) throw new Error('Mark sent first; a reply is logged against a message.');
          await api.replyMessage(draft._id, 'wrong_person');
          toast('Marked as the wrong person.');
        } else if (action === 'do-not-contact') {
          await api.setStage(lead._id, 'do_not_contact');
          toast('Added to the opt-out list.', 'success');
        } else if (action === 'bounced') {
          if (channel !== 'email' || !contact?.address) {
            toast('Bounce is only for an email draft.', 'danger');
            return;
          }
          await api.bounceEmail(lead._id, contact.address);
          toast('Bounce recorded.');
        } else if (action === 'regenerate') {
          await api.regenerateDraft(lead._id, {
            channel,
            kind: draft?.kind ?? (mode === 'followup' ? 'followup' : 'first'),
            step: draft?.step ?? 0,
          });
          toast('Draft regenerated.');
        }
        await refresh();
      } catch (error) {
        toast(error.message, 'danger');
      } finally {
        setBusy(false);
      }
    },
    [
      channelCounters,
      openChannel,
      composed.text,
      copyText,
      markSent,
      draft,
      undo,
      lead,
      channel,
      contact?.address,
      mode,
      toast,
      refresh,
    ],
  );

  async function undoLast() {
    if (!undo?.activityId) return;
    try {
      await api.undoActivity(undo.activityId);
      setUndo(null);
      toast('Send undone.', 'success');
      await refresh();
    } catch (error) {
      toast(error.message, 'danger');
    }
  }

  const actionRef = useRef(runAction);
  actionRef.current = runAction;

  useEffect(() => {
    const onKeyDown = (event) => {
      const action = resolveShortcut(event);
      if (!action) return;
      event.preventDefault();
      actionRef.current(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const saveEdit = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      await api.editCopy(draft._id, { body });
      toast('Edit saved as a copy.', 'success');
      await refresh();
    } catch (error) {
      toast(error.message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async () => {
    if (!lead) return;
    setBusy(true);
    try {
      await api.regenerateDraft(lead._id, {
        channel,
        kind: draft?.kind ?? (mode === 'followup' ? 'followup' : 'first'),
        step: draft?.step ?? 0,
      });
      toast('Draft regenerated.');
      await refresh();
    } catch (error) {
      toast(error.message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const saveReply = async (replyType, note) => {
    if (!draft) return;
    setBusy(true);
    try {
      await api.replyMessage(draft._id, replyType, note);
      setReplyOpen(false);
      toast('Reply logged.', 'success');
      await refresh();
    } catch (error) {
      toast(error.message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const useSubject = async (subject) => {
    if (!draft) return;
    try {
      await api.editCopy(draft._id, { body, subject });
      toast('Subject saved as a copy.', 'success');
      await refresh();
    } catch (error) {
      toast(error.message, 'danger');
    }
  };

  const saveProfile = async () => {
    if (!lead || !profileValue.trim()) return;
    try {
      await api.updateLead(lead._id, { social: { ...(lead.social ?? {}), linkedin: profileValue.trim() } });
      toast('LinkedIn profile saved.', 'success');
      await refresh();
    } catch (error) {
      toast(error.message, 'danger');
    }
  };

  const confirmOverride = async () => {
    if (!lead) return;
    setBusy(true);
    try {
      await api.cockpitOverride(lead._id, channel);
      setOverrideKey(leadKey);
      setOverrideOpen(false);
      toast('Override logged on the lead timeline.', 'success');
    } catch (error) {
      toast(error.message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const isLoading = queueQuery.isPending || countersQuery.isPending || settingsQuery.isPending;
  const error = queueQuery.error ?? countersQuery.error ?? settingsQuery.error;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">Cockpit</h1>
          <p className="text-sm text-muted">
            One lead at a time. Nothing is sent from this page; you press Send in the app.
          </p>
        </div>
        <div role="group" aria-label="Queue mode" className="flex gap-1 rounded-md border border-line p-1">
          {MODES.map((entry) => (
            <button
              key={entry.value}
              type="button"
              aria-pressed={mode === entry.value}
              onClick={() => setMode(entry.value)}
              className={`min-h-[44px] rounded px-3 text-sm ${
                mode === entry.value ? 'bg-primary text-onPrimary' : 'text-ink hover:bg-surfaceAlt'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </header>

      <ChannelTabs channel={channel} counters={channelCounters} onChange={setChannel} />
      <DailyCounter channel={channel} info={capInfo} blocked={cap === 0 ? false : remaining <= 0} />

      {isLoading ? <PageSkeleton /> : null}
      {error ? <ErrorState error={error} onRetry={() => queueQuery.refetch()} title="Could not load the queue" /> : null}

      {!isLoading && !error && !item ? (
        <EmptyState title="Queue is empty, import or scrape more leads">
          Nothing is waiting on {CHANNEL_LABELS[channel]} in {mode === 'new' ? 'New' : 'Follow-ups'} mode.
        </EmptyState>
      ) : null}

      {!isLoading && !error && item ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <LeadCard item={item} />
            <MessagePane
              draft={draft}
              body={body}
              onBodyChange={(value) => setEdit({ id: draft?._id ?? null, body: value })}
              composed={composed}
              channel={channel}
              limit={linkedinLimit}
              problems={guard.problems}
              dirty={dirty}
              saving={busy}
              onSaveEdit={saveEdit}
              onRegenerate={regenerate}
              regenerating={busy}
            />
          </div>

          <div className="space-y-4">
            <Card title="Actions">
              <div className="flex flex-wrap gap-2">
                <Button onClick={openChannel} disabled={!canOpen}>
                  {OPEN_LABEL[channel]}
                </Button>
                <Button variant="secondary" onClick={() => copyText(composed.text)}>
                  Copy message
                </Button>
                <Button onClick={markSent} disabled={busy || !draft}>
                  Mark sent
                </Button>
                <Button variant="secondary" onClick={() => runAction('skip')} disabled={busy}>
                  Skip
                </Button>
                <Button variant="secondary" onClick={() => runAction('snooze')} disabled={busy}>
                  Snooze 3 days
                </Button>
                <Button variant="secondary" onClick={() => setReplyOpen(true)} disabled={busy || !draft}>
                  Replied
                </Button>
                <Button variant="ghost" onClick={() => runAction('not-interested')} disabled={busy || !draft}>
                  Not interested
                </Button>
                <Button variant="ghost" onClick={() => runAction('wrong-person')} disabled={busy || !draft}>
                  Wrong person
                </Button>
                <Button variant="danger" onClick={() => runAction('do-not-contact')} disabled={busy}>
                  Do not contact
                </Button>
                {channel === 'email' ? (
                  <Button variant="ghost" onClick={() => runAction('bounced')} disabled={busy || !contact?.address}>
                    Mark bounced
                  </Button>
                ) : null}
                {cap > 0 && remaining <= 0 && !overridden ? (
                  <Button variant="secondary" onClick={() => setOverrideOpen(true)}>
                    Log cap override
                  </Button>
                ) : null}
              </div>

              {cap === 0 ? (
                <p className="mt-3 text-sm text-warning">This channel is off in Settings (cap 0).</p>
              ) : null}
              {emailUnusable ? (
                <p className="mt-3 text-sm text-danger">
                  This email address cannot be used: it is invalid, unverified at the domain or bounced.
                </p>
              ) : null}
              {linkedinTooLong ? (
                <p className="mt-3 text-sm text-danger">
                  The message is {composed.text.length} characters; the note limit is {linkedinLimit}. Regenerate
                  or trim it first.
                </p>
              ) : null}
              {channel === 'email' && email.copyOnly ? (
                <p className="mt-3 text-sm text-warning">
                  This message is too long for a mail link. Copy it and paste it into your mail app.
                </p>
              ) : null}
              {!guard.ok ? (
                <p className="mt-3 text-sm text-danger">Open is blocked while the guardrails fail.</p>
              ) : null}
            </Card>

            {channel === 'email' ? (
              <Card title="Email options">
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => window.open(email.gmail, '_blank', 'noopener,noreferrer')}
                    disabled={!canOpen || email.copyOnly}
                  >
                    Open in Gmail
                  </Button>
                  <Button variant="ghost" onClick={() => copyText(composed.subject, 'Subject')}>
                    Copy subject
                  </Button>
                  <Button variant="ghost" onClick={() => copyText(composed.text, 'Body')}>
                    Copy body
                  </Button>
                </div>
                {draft?.subjectAlternatives?.length ? (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">Other subjects</p>
                    <ul className="mt-1 space-y-1">
                      {draft.subjectAlternatives.map((subject) => (
                        <li key={subject}>
                          <button
                            type="button"
                            className="min-h-[44px] w-full rounded-md border border-line bg-bg px-3 py-2 text-left text-sm text-ink hover:bg-surfaceAlt"
                            onClick={() => useSubject(subject)}
                          >
                            {subject}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </Card>
            ) : null}

            {channel === 'linkedin' ? (
              <Card title="LinkedIn">
                <div className="flex flex-wrap gap-2">
                  <a
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-line bg-surfaceAlt px-3.5 py-2 text-sm font-medium text-ink hover:opacity-90"
                    href={linkedInSearchUrl(lead?.name)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Find on LinkedIn
                  </a>
                  {lead?.social?.linkedin ? (
                    <a
                      className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-line bg-surfaceAlt px-3.5 py-2 text-sm font-medium text-ink hover:opacity-90"
                      href={lead.social.linkedin}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open profile
                    </a>
                  ) : null}
                </div>
                <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-muted" htmlFor="linkedin-url">
                  Profile URL
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    id="linkedin-url"
                    className="min-h-[44px] w-full rounded-md border border-line bg-bg px-3 py-2 text-sm text-ink"
                    value={profileValue}
                    placeholder="Paste the chosen person's profile URL"
                    onChange={(event) => setProfile({ id: lead?._id ?? null, url: event.target.value })}
                  />
                  <Button variant="secondary" onClick={saveProfile} disabled={!profileValue.trim()}>
                    Save
                  </Button>
                </div>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}

      <ReplyDialog open={replyOpen} onClose={() => setReplyOpen(false)} onSubmit={saveReply} pending={busy} />

      <UndoToast undo={undo} onUndo={undoLast} onExpire={() => setUndo(null)} />

      <Dialog open={helpOpen} title="Keyboard shortcuts" onClose={() => setHelpOpen(false)}>
        <ul className="space-y-1 text-sm text-ink">
          {SHORTCUTS.map((shortcut) => (
            <li key={shortcut.key}>
              <kbd className="rounded border border-line bg-surfaceAlt px-1.5 py-0.5 text-xs">{shortcut.key}</kbd>{' '}
              {shortcut.label}
            </li>
          ))}
        </ul>
      </Dialog>

      <Dialog
        open={overrideOpen}
        title="Override the daily cap?"
        onClose={() => setOverrideOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOverrideOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={confirmOverride} disabled={busy}>
              Log override
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink">
          {CHANNEL_LABELS[channel]} has already reached its cap for today. Logging an override writes it to the
          lead timeline; you still send the message yourself in the app.
        </p>
      </Dialog>
    </div>
  );
}
