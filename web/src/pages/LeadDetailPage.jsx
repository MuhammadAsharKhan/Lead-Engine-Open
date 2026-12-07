import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { Dialog } from '../components/ui/Dialog.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { ErrorState } from '../components/ui/ErrorState.jsx';
import { Textarea } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';
import { PageSkeleton } from '../components/ui/Skeleton.jsx';
import { Table } from '../components/ui/Table.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import {
  CHANNELS,
  STAGES,
  STAGE_LABELS,
  channelLabel,
  formatDateTime,
  formatDay,
  joinParts,
  stageLabel,
  stageTone,
  tierTone,
} from '../lib/format.js';

function MetaRow({ label, children }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line/60 py-1.5 text-sm last:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

export function LeadDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [notesDraft, setNotesDraft] = useState(null);
  const [bounceOpen, setBounceOpen] = useState(false);
  const [bounceAddress, setBounceAddress] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['lead', id],
    queryFn: () => api.lead(id),
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['lead', id] });
    queryClient.invalidateQueries({ queryKey: ['leads'] });
  };

  const moveStage = useMutation({
    mutationFn: (stage) => api.setStage(id, stage),
    onSuccess: (result) => {
      refresh();
      toast(`Stage set to ${stageLabel(result.lead.stage)}`, 'success');
    },
    onError: (mutationError) => toast(mutationError.message, 'danger'),
  });

  const saveNotes = useMutation({
    mutationFn: (notes) => api.updateLead(id, { notes }),
    onSuccess: () => {
      setNotesDraft(null);
      refresh();
      toast('Notes saved', 'success');
    },
    onError: (mutationError) => toast(mutationError.message, 'danger'),
  });

  const markBounced = useMutation({
    mutationFn: (address) => api.bounceEmail(id, address),
    onSuccess: () => {
      setBounceOpen(false);
      refresh();
      toast('Address marked bounced', 'success');
    },
    onError: (mutationError) => toast(mutationError.message, 'danger'),
  });

  const deleteLead = useMutation({
    mutationFn: () => api.deleteLead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      toast('Lead deleted', 'success');
      navigate('/leads', { replace: true });
    },
    onError: (mutationError) => toast(mutationError.message, 'danger'),
  });

  if (isPending) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={refetch} title="Could not load this lead" />;

  const { lead, messages = [], tasks = [], activities = [] } = data;
  const notes = notesDraft ?? lead.notes ?? '';
  const emails = lead.emails ?? [];
  const phones = lead.phones ?? [];

  const taskColumns = [
    { key: 'kind', header: 'Kind', cell: (task) => task.kind },
    { key: 'step', header: 'Step', cell: (task) => task.step ?? 0 },
    { key: 'due', header: 'Due', cell: (task) => formatDay(task.dueAt) },
    {
      key: 'status',
      header: 'Status',
      cell: (task) => <Badge tone={task.status === 'done' ? 'success' : 'neutral'}>{task.status}</Badge>,
    },
  ];

  return (
    <div className="space-y-4">
      <Link to="/leads" className="text-sm text-primary hover:underline">
        ← Back to leads
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">{lead.name}</h1>
          <p className="text-sm text-muted">
            {joinParts([lead.industry, lead.city, lead.country])}
            {lead.website ? (
              <>
                {' · '}
                <a
                  href={lead.website}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary hover:underline"
                >
                  {lead.domain ?? 'website'}
                </a>
              </>
            ) : null}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {lead.tier ? <Badge tone={tierTone(lead.tier)}>Tier {lead.tier}</Badge> : null}
            <Badge tone={stageTone(lead.stage)}>{stageLabel(lead.stage)}</Badge>
            <Badge tone="neutral">Score {lead.score ?? 0}</Badge>
            {lead.optedOut ? <Badge tone="danger">Opted out</Badge> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setBounceAddress(emails[0]?.address ?? '');
              setBounceOpen(true);
            }}
            disabled={!emails.length}
          >
            Mark bounced
          </Button>
          <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
            Delete lead
          </Button>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Details">
          <dl>
            <MetaRow label="Domain">{lead.domain ?? '—'}</MetaRow>
            <MetaRow label="Address">{lead.address ?? '—'}</MetaRow>
            <MetaRow label="Time zone">{lead.tz ?? '—'}</MetaRow>
            <MetaRow label="Source">
              {lead.source?.type ?? 'manual'}
              {lead.source?.fetchedAt ? ` · ${formatDay(lead.source.fetchedAt)}` : ''}
            </MetaRow>
            <MetaRow label="Next action">{formatDateTime(lead.nextActionAt)}</MetaRow>
            <MetaRow label="First contacted">{formatDay(lead.firstContactedAt)}</MetaRow>
            <MetaRow label="Last contacted">{formatDay(lead.lastContactedAt)}</MetaRow>
            <MetaRow label="Owner">{lead.owner ?? '—'}</MetaRow>
            <MetaRow label="Tags">{lead.tags?.length ? lead.tags.join(', ') : '—'}</MetaRow>
            {lead.lostReason ? <MetaRow label="Lost reason">{lead.lostReason}</MetaRow> : null}
          </dl>
        </Card>

        <Card title="Contacts">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Emails</p>
          {emails.length ? (
            <ul className="mt-1 space-y-1">
              {emails.map((email) => (
                <li key={email.address} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-ink">{email.address}</span>
                  <Badge tone={email.verified === 'valid' ? 'success' : email.verified === 'invalid' ? 'danger' : 'neutral'}>
                    {email.verified ?? 'unknown'}
                  </Badge>
                  {email.bouncedAt ? <span className="text-xs text-danger">bounced {formatDay(email.bouncedAt)}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-muted">No email address.</p>
          )}

          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Phones</p>
          {phones.length ? (
            <ul className="mt-1 space-y-1">
              {phones.map((phone) => (
                <li key={phone.e164} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-ink">{phone.e164}</span>
                  <Badge tone="neutral">{phone.type ?? 'unknown'}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-muted">No phone number.</p>
          )}

          {lead.social?.linkedin || lead.social?.facebook || lead.social?.instagram ? (
            <>
              <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Social</p>
              <ul className="mt-1 space-y-1 text-sm">
                {['linkedin', 'facebook', 'instagram'].map((platform) =>
                  lead.social?.[platform] ? (
                    <li key={platform}>
                      <a
                        href={lead.social[platform]}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary hover:underline"
                      >
                        {platform}
                      </a>
                    </li>
                  ) : null,
                )}
              </ul>
            </>
          ) : null}
        </Card>

        <Card title="Score reasons" description={`Scored ${formatDay(lead.scoredAt)}`}>
          {lead.scoreReasons?.length ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
              {lead.scoreReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Not scored yet.</p>
          )}
        </Card>

        <Card title="Notes">
          <Textarea
            label="Notes"
            rows={6}
            value={notes}
            onChange={(event) => setNotesDraft(event.target.value)}
            placeholder="What you learned about this lead"
          />
          <div className="mt-2 flex justify-end">
            <Button
              size="sm"
              onClick={() => saveNotes.mutate(notes)}
              disabled={saveNotes.isPending || notes === (lead.notes ?? '')}
            >
              {saveNotes.isPending ? 'Saving…' : 'Save notes'}
            </Button>
          </div>
        </Card>
      </div>

      <Card title="Stage" description={`Currently ${stageLabel(lead.stage)}.`}>
        <div className="flex flex-wrap gap-2">
          {STAGES.map((stage) => (
            <Button
              key={stage}
              size="sm"
              variant={lead.stage === stage ? 'primary' : 'secondary'}
              disabled={lead.stage === stage || moveStage.isPending}
              onClick={() => moveStage.mutate(stage)}
            >
              {STAGE_LABELS[stage]}
            </Button>
          ))}
        </div>
      </Card>

      <Card title="Drafts and messages" description="Generated copy, newest first.">
        {messages.length ? (
          <div className="space-y-4">
            {CHANNELS.filter((channel) => messages.some((message) => message.channel === channel)).map(
              (channel) => (
                <div key={channel}>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                    {channelLabel(channel)}
                  </h3>
                  <ul className="mt-2 space-y-2">
                    {messages
                      .filter((message) => message.channel === channel)
                      .map((message) => (
                        <li key={message._id} className="rounded-md border border-line p-3">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                            <Badge tone={message.status === 'sent' ? 'success' : 'neutral'}>
                              {message.status}
                            </Badge>
                            <span>
                              {message.kind} · step {message.step}
                            </span>
                            {message.variant ? <span>variant {message.variant}</span> : null}
                            <span>{formatDateTime(message.createdAt)}</span>
                          </div>
                          {message.subject ? (
                            <p className="mt-2 text-sm font-medium text-ink">{message.subject}</p>
                          ) : null}
                          <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{message.body}</p>
                        </li>
                      ))}
                  </ul>
                </div>
              ),
            )}
          </div>
        ) : (
          <EmptyState title="No drafts yet">
            Drafts appear here once Tool 2 generates them.
          </EmptyState>
        )}
      </Card>

      <Card title="Tasks" description="Follow-ups and demos for this lead.">
        <Table
          columns={taskColumns}
          rows={tasks}
          rowKey={(task) => task._id}
          emptyState={<p className="text-sm text-muted">No tasks yet.</p>}
        />
      </Card>

      <Card title="Timeline">
        {activities.length ? (
          <ol className="space-y-2">
            {activities.map((activity) => (
              <li key={activity._id} className="flex flex-wrap items-center gap-2 border-b border-line/60 pb-2 text-sm last:border-0">
                <Badge tone={activity.type === 'bounce' ? 'danger' : 'neutral'}>{activity.type}</Badge>
                <span className="text-ink">{activity.summary ?? '—'}</span>
                <span className="ml-auto text-xs text-muted">{formatDateTime(activity.at)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">Nothing has happened yet.</p>
        )}
      </Card>

      <Dialog
        open={bounceOpen}
        title="Mark an email as bounced"
        onClose={() => setBounceOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setBounceOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!bounceAddress || markBounced.isPending}
              onClick={() => markBounced.mutate(bounceAddress)}
            >
              Mark bounced
            </Button>
          </>
        }
      >
        <Select
          label="Address"
          value={bounceAddress}
          onChange={(event) => setBounceAddress(event.target.value)}
        >
          {emails.map((email) => (
            <option key={email.address} value={email.address}>
              {email.address}
            </option>
          ))}
        </Select>
      </Dialog>

      <Dialog
        open={deleteOpen}
        title="Delete this lead?"
        onClose={() => setDeleteOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => deleteLead.mutate()} disabled={deleteLead.isPending}>
              Delete permanently
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          {lead.name} and its messages, tasks and timeline are removed. This cannot be undone.
        </p>
      </Dialog>
    </div>
  );
}
