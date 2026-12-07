import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { Dialog } from '../components/ui/Dialog.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { ErrorState } from '../components/ui/ErrorState.jsx';
import { Input, Textarea } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';
import { ListSkeleton } from '../components/ui/Skeleton.jsx';
import { Table } from '../components/ui/Table.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { CHANNELS, CHANNEL_LABELS, channelLabel, joinParts } from '../lib/format.js';

const EMPTY_FORM = {
  name: '',
  channel: 'email',
  kind: 'first',
  step: '0',
  variant: '',
  industry: '',
  region: '',
  language: 'en',
  subject: '',
  body: '',
  active: true,
};

const PLACEHOLDERS = [
  { token: '{{name}}', help: 'The lead company name, shortened for a greeting.' },
  { token: '{{industry}}', help: 'The lead industry, lower case.' },
  { token: '{{city}}', help: 'The lead emirate, for example Dubai or Ras Al Khaimah.' },
  { token: '{{hook}}', help: 'One sentence about how that trade handles attendance and leave.' },
  { token: '{{productLine}}', help: 'What the message is about, as the product names it.' },
  { token: '{{opener}}', help: 'One sentence about the lead, built from its strongest signal.' },
  { token: '{{question}}', help: 'The closing question, for example asking for a short call.' },
  { token: '{{sender.name}}', help: 'Your name from Settings.' },
];

function toFormValues(template) {
  return {
    name: template.name ?? '',
    channel: template.channel ?? 'email',
    kind: template.kind ?? 'first',
    step: String(template.step ?? 0),
    variant: template.variant ?? '',
    industry: template.industry ?? '',
    region: template.region ?? '',
    language: template.language ?? 'en',
    subject: template.subject ?? '',
    body: template.body ?? '',
    active: template.active ?? true,
  };
}

function TemplateForm({ initial, onSubmit, onCancel, pending, error }) {
  const [values, setValues] = useState(initial);
  const set = (patch) => setValues((current) => ({ ...current, ...patch }));

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          ...values,
          step: Number(values.step || 0),
          name: values.name.trim(),
          body: values.body.trim(),
        });
      }}
      className="space-y-3"
    >
      <Input
        label="Name"
        value={values.name}
        onChange={(event) => set({ name: event.target.value })}
        required
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Channel"
          value={values.channel}
          onChange={(event) => set({ channel: event.target.value })}
        >
          {CHANNELS.map((channel) => (
            <option key={channel} value={channel}>
              {CHANNEL_LABELS[channel]}
            </option>
          ))}
        </Select>
        <Select label="Kind" value={values.kind} onChange={(event) => set({ kind: event.target.value })}>
          <option value="first">First message</option>
          <option value="followup">Follow-up</option>
        </Select>
        <Input
          label="Step"
          type="number"
          min="0"
          max="10"
          value={values.step}
          onChange={(event) => set({ step: event.target.value })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label="Variant"
          value={values.variant}
          onChange={(event) => set({ variant: event.target.value })}
          placeholder="A"
        />
        <Input
          label="Industry"
          value={values.industry}
          onChange={(event) => set({ industry: event.target.value })}
          placeholder="construction"
        />
        <Input
          label="Region"
          value={values.region}
          onChange={(event) => set({ region: event.target.value })}
          placeholder="GCC"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label="Language"
          value={values.language}
          onChange={(event) => set({ language: event.target.value })}
          placeholder="en"
        />
        <Input
          label="Subject"
          value={values.subject}
          onChange={(event) => set({ subject: event.target.value })}
          placeholder="Used for email only"
        />
        <label className="flex items-end gap-2 pb-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={values.active}
            onChange={(event) => set({ active: event.target.checked })}
          />
          Active
        </label>
      </div>
      <Textarea
        label="Body"
        rows={8}
        value={values.body}
        onChange={(event) => set({ body: event.target.value })}
        required
      />
      <p className="text-xs text-muted">
        Write the body without a signature; the sender block from Settings is added when a message
        is composed.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save template'}
        </Button>
      </div>
    </form>
  );
}

export function TemplatesPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(null);
  const [formError, setFormError] = useState(null);

  const templatesQuery = useQuery({ queryKey: ['templates'], queryFn: () => api.templates() });

  const save = useMutation({
    mutationFn: ({ id, payload }) =>
      id ? api.updateTemplate(id, payload) : api.createTemplate(payload),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['templates'] });
      setEditing(null);
      setFormError(null);
      toast(variables.id ? 'Template updated' : 'Template created', 'success');
    },
    onError: (error) => setFormError(error.message),
  });

  const toggleActive = useMutation({
    mutationFn: (template) => api.updateTemplate(template._id, { active: !template.active }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['templates'] });
      toast('Template updated', 'success');
    },
    onError: (error) => toast(error.message, 'danger'),
  });

  const templates = templatesQuery.data?.templates ?? [];

  const columns = [
    {
      key: 'name',
      header: 'Name',
      cell: (template) => <span className="font-medium text-ink">{template.name}</span>,
    },
    { key: 'channel', header: 'Channel', cell: (template) => channelLabel(template.channel) },
    {
      key: 'kind',
      header: 'Kind',
      cell: (template) => `${template.kind === 'first' ? 'First' : 'Follow-up'} · step ${template.step}`,
    },
    { key: 'variant', header: 'Variant', cell: (template) => template.variant ?? '—' },
    {
      key: 'target',
      header: 'Target',
      cell: (template) => joinParts([template.industry, template.region]),
    },
    { key: 'language', header: 'Language', cell: (template) => template.language ?? 'en' },
    {
      key: 'active',
      header: 'State',
      cell: (template) => (
        <Badge tone={template.active ? 'success' : 'neutral'}>
          {template.active ? 'Active' : 'Retired'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      cell: (template) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setFormError(null);
              setEditing({ id: template._id, values: toFormValues(template) });
            }}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => toggleActive.mutate(template)}
            disabled={toggleActive.isPending}
          >
            {template.active ? 'Retire' : 'Activate'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">Templates</h1>
          <p className="text-sm text-muted">The copy Tool 2 fills for each lead.</p>
        </div>
        <Button
          onClick={() => {
            setFormError(null);
            setEditing({ id: null, values: EMPTY_FORM });
          }}
        >
          New template
        </Button>
      </header>

      {templatesQuery.isPending ? (
        <Card>
          <ListSkeleton />
        </Card>
      ) : templatesQuery.error ? (
        <ErrorState
          error={templatesQuery.error}
          onRetry={templatesQuery.refetch}
          title="Could not load templates"
        />
      ) : (
        <Card>
          <Table
            columns={columns}
            rows={templates}
            rowKey={(template) => template._id}
            emptyState={
              <EmptyState title="No templates yet" action={<Button onClick={() => setEditing({ id: null, values: EMPTY_FORM })}>New template</Button>}>
                Add one and Tool 2 uses it for matching leads.
              </EmptyState>
            }
          />
        </Card>
      )}

      <Card title="Placeholders" description="These are replaced when a message is composed.">
        <ul className="grid gap-2 sm:grid-cols-2">
          {PLACEHOLDERS.map((entry) => (
            <li key={entry.token} className="text-sm">
              <code className="rounded bg-surfaceAlt px-1 py-0.5 text-ink">{entry.token}</code>{' '}
              <span className="text-muted">{entry.help}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Dialog
        open={Boolean(editing)}
        title={editing?.id ? 'Edit template' : 'New template'}
        onClose={() => setEditing(null)}
        wide
      >
        {editing ? (
          <TemplateForm
            initial={editing.values}
            pending={save.isPending}
            error={formError}
            onCancel={() => setEditing(null)}
            onSubmit={(payload) => {
              if (!payload.name || !payload.body) {
                setFormError('Name and body are required');
                return;
              }
              setFormError(null);
              save.mutate({ id: editing.id, payload });
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
