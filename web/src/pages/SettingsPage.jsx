import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { ErrorState } from '../components/ui/ErrorState.jsx';
import { Input } from '../components/ui/Input.jsx';
import { PageSkeleton } from '../components/ui/Skeleton.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { CHANNELS, CHANNEL_LABELS, WEEKDAYS } from '../lib/format.js';
import { emptySenderFields, toForm, toPayload, validateSettings } from '../lib/settingsForm.js';

export function SettingsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({ queryKey: ['settings'], queryFn: api.settings });

  const [draft, setDraft] = useState(null);
  const [errors, setErrors] = useState({});

  const backup = useMutation({
    mutationFn: () => api.backup(),
    onSuccess: (data) => toast(`Backup written: ${data.file}`, 'success'),
    onError: (error) => toast(error.message, 'danger'),
  });

  const save = useMutation({
    mutationFn: (payload) => api.updateSettings(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(['settings'], data);
      setDraft(null);
      setErrors({});
      toast('Settings saved', 'success');
    },
    onError: (error) => toast(error.message, 'danger'),
  });

  if (settingsQuery.isPending) return <PageSkeleton />;
  if (settingsQuery.error) {
    return (
      <ErrorState
        error={settingsQuery.error}
        onRetry={settingsQuery.refetch}
        title="Could not load settings"
      />
    );
  }

  const form = draft ?? toForm(settingsQuery.data.settings);
  const missingSender = emptySenderFields(form);

  const update = (patch) => setDraft({ ...form, ...patch });
  const setSender = (patch) => update({ sender: { ...form.sender, ...patch } });
  const setCaps = (patch) => update({ caps: { ...form.caps, ...patch } });
  const setLimits = (patch) => update({ limits: { ...form.limits, ...patch } });
  const setWindow = (patch) => update({ sendWindow: { ...form.sendWindow, ...patch } });

  const setRamp = (channel, patch) =>
    update({ ramp: { ...form.ramp, [channel]: { ...form.ramp[channel], ...patch } } });
  const setRampStep = (channel, index, patch) =>
    setRamp(channel, {
      steps: form.ramp[channel].steps.map((step, position) =>
        position === index ? { ...step, ...patch } : step,
      ),
    });
  const addRampStep = (channel) =>
    setRamp(channel, { steps: [...form.ramp[channel].steps, { days: '0', cap: '0' }] });
  const removeRampStep = (channel, index) =>
    setRamp(channel, { steps: form.ramp[channel].steps.filter((_, position) => position !== index) });

  const setCountry = (index, patch) =>
    update({
      countries: form.countries.map((entry, position) =>
        position === index ? { ...entry, ...patch } : entry,
      ),
    });
  const addCountry = () =>
    update({
      countries: [
        ...form.countries,
        { country: '', tz: '', workingDays: [1, 2, 3, 4, 5], start: '', end: '' },
      ],
    });
  const removeCountry = (index) =>
    update({ countries: form.countries.filter((_, position) => position !== index) });
  const toggleWorkingDay = (index, day) => {
    const workingDays = form.countries[index].workingDays;
    setCountry(index, {
      workingDays: workingDays.includes(day)
        ? workingDays.filter((value) => value !== day)
        : [...workingDays, day].sort((left, right) => left - right),
    });
  };

  const onSubmit = (event) => {
    event.preventDefault();
    const found = validateSettings(form);
    setErrors(found);
    if (Object.keys(found).length) {
      toast('Fix the highlighted fields first', 'danger');
      return;
    }
    save.mutate(toPayload(form));
  };

  return (
    // One validation path: our own messages, not the browser's tooltips.
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">Settings</h1>
          <p className="text-sm text-muted">Sender block, sending limits and the working calendar.</p>
        </div>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save settings'}
        </Button>
      </header>

      {missingSender.length ? (
        <p
          role="status"
          className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning"
        >
          Sender block incomplete: {missingSender.join(', ')}. Every outbound email needs them.
        </p>
      ) : null}

      <Card title="Sender block" description="Used at the foot of every email.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Sender name" value={form.sender.name} onChange={(event) => setSender({ name: event.target.value })} />
          <Input label="Company" value={form.sender.company} onChange={(event) => setSender({ company: event.target.value })} />
          <Input label="Sender email" type="email" value={form.sender.email} onChange={(event) => setSender({ email: event.target.value })} error={errors['sender.email']} />
          <Input label="Postal address" value={form.sender.postalAddress} onChange={(event) => setSender({ postalAddress: event.target.value })} />
          <Input label="Opt-out line" value={form.sender.optOutLine} onChange={(event) => setSender({ optOutLine: event.target.value })} hint="For example: reply STOP and I will not write again." />
          <Input label="Booking URL" value={form.sender.bookingUrl} onChange={(event) => setSender({ bookingUrl: event.target.value })} />
          <Input label="Website URL" value={form.sender.websiteUrl} onChange={(event) => setSender({ websiteUrl: event.target.value })} />
        </div>
      </Card>

      <Card title="Daily caps" description="Counted per channel in the lead's local day. 0 turns a channel off.">
        <div className="grid gap-3 sm:grid-cols-3">
          {CHANNELS.map((channel) => (
            <Input
              key={channel}
              label={`${CHANNEL_LABELS[channel]} daily cap`}
              type="number"
              min="0"
              max="1000"
              value={form.caps[channel]}
              onChange={(event) => setCaps({ [channel]: event.target.value })}
              error={errors[`caps.${channel}`]}
            />
          ))}
        </div>
      </Card>

      <Card title="Ramp plan" description="Raise a channel's cap gradually from a start date.">
        <div className="space-y-4">
          {CHANNELS.map((channel) => {
            const plan = form.ramp[channel];
            return (
              <div key={channel} className="rounded-md border border-line p-3">
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={plan.enabled}
                    onChange={(event) => setRamp(channel, { enabled: event.target.checked })}
                  />
                  Use a ramp plan for {CHANNEL_LABELS[channel]}
                </label>
                {plan.enabled ? (
                  <div className="mt-3 space-y-3">
                    <Input
                      label="Ramp start date"
                      type="date"
                      value={plan.startDate}
                      onChange={(event) => setRamp(channel, { startDate: event.target.value })}
                      error={errors[`ramp.${channel}.startDate`]}
                    />
                    <div className="space-y-2">
                      {plan.steps.map((step, index) => (
                        <div key={`${channel}-step-${index}`} className="flex flex-wrap items-end gap-2">
                          <Input
                            label="Days"
                            type="number"
                            min="0"
                            aria-label={`${CHANNEL_LABELS[channel]} ramp step ${index + 1} days`}
                            value={step.days}
                            onChange={(event) => setRampStep(channel, index, { days: event.target.value })}
                          />
                          <Input
                            label="Cap"
                            type="number"
                            min="0"
                            aria-label={`${CHANNEL_LABELS[channel]} ramp step ${index + 1} cap`}
                            value={step.cap}
                            onChange={(event) => setRampStep(channel, index, { cap: event.target.value })}
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => removeRampStep(channel, index)}
                            disabled={plan.steps.length === 1}
                          >
                            Remove
                          </Button>
                        </div>
                      ))}
                    </div>
                    {errors[`ramp.${channel}.steps`] ? (
                      <p className="text-xs text-danger">{errors[`ramp.${channel}.steps`]}</p>
                    ) : null}
                    <Button variant="secondary" size="sm" onClick={() => addRampStep(channel)}>
                      Add step
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="Countries" description="Time zone, working days and an optional send window per country.">
        <div className="space-y-3">
          {form.countries.map((entry, index) => (
            <div key={`country-${index}`} className="rounded-md border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-4">
                <Input
                  label="Country"
                  maxLength={2}
                  value={entry.country}
                  onChange={(event) => setCountry(index, { country: event.target.value.toUpperCase() })}
                  error={errors[`country.${index}.country`]}
                />
                <Input
                  label="Time zone"
                  value={entry.tz}
                  onChange={(event) => setCountry(index, { tz: event.target.value })}
                  error={errors[`country.${index}.tz`]}
                />
                <Input
                  label="Window start"
                  value={entry.start}
                  placeholder="09:30"
                  onChange={(event) => setCountry(index, { start: event.target.value })}
                  error={errors[`country.${index}.window`]}
                />
                <Input
                  label="Window end"
                  value={entry.end}
                  placeholder="17:30"
                  onChange={(event) => setCountry(index, { end: event.target.value })}
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Working days
                </span>
                {WEEKDAYS.map((day) => {
                  const on = entry.workingDays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleWorkingDay(index, day.value)}
                      className={`rounded-md border px-2 py-1 text-xs ${
                        on
                          ? 'border-primary/30 bg-primary/10 text-primary'
                          : 'border-line bg-surface text-muted'
                      }`}
                    >
                      {day.label}
                    </button>
                  );
                })}
                <Button variant="ghost" size="sm" className="ml-auto" onClick={() => removeCountry(index)}>
                  Remove country
                </Button>
              </div>
              {errors[`country.${index}.workingDays`] ? (
                <p className="mt-1 text-xs text-danger">{errors[`country.${index}.workingDays`]}</p>
              ) : null}
            </div>
          ))}
          <Button variant="secondary" size="sm" onClick={addCountry}>
            Add country
          </Button>
        </div>
      </Card>

      <Card title="Follow-ups and priority">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Follow-up days (comma separated)"
            value={form.followUp}
            onChange={(event) => update({ followUp: event.target.value })}
            error={errors.followUp}
            hint="For example 3, 7, 14"
          />
          <Input
            label="Priority countries"
            value={form.priority}
            onChange={(event) => update({ priority: event.target.value })}
            error={errors.priority}
            hint="ISO-2 codes, for example AE, SA"
          />
        </div>
      </Card>

      <Card title="Limits and timing">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="LinkedIn note limit"
            type="number"
            min="50"
            max="3000"
            value={form.limits.linkedinNoteLimit}
            onChange={(event) => setLimits({ linkedinNoteLimit: event.target.value })}
            error={errors.linkedinNoteLimit}
          />
          <Input
            label="Undo seconds"
            type="number"
            min="0"
            max="600"
            value={form.limits.undoSeconds}
            onChange={(event) => setLimits({ undoSeconds: event.target.value })}
            error={errors.undoSeconds}
          />
          <Input
            label="Minimum days between contacts"
            type="number"
            min="0"
            max="90"
            value={form.limits.minDaysBetweenContacts}
            onChange={(event) => setLimits({ minDaysBetweenContacts: event.target.value })}
            error={errors.minDaysBetweenContacts}
          />
          <Input
            label="Default time zone"
            value={form.defaultTz}
            onChange={(event) => update({ defaultTz: event.target.value })}
            error={errors.defaultTz}
          />
          <Input
            label="Send window start"
            value={form.sendWindow.start}
            placeholder="09:30"
            onChange={(event) => setWindow({ start: event.target.value })}
            error={errors.sendWindow}
          />
          <Input
            label="Send window end"
            value={form.sendWindow.end}
            placeholder="17:30"
            onChange={(event) => setWindow({ end: event.target.value })}
          />
        </div>
      </Card>

      <Card
        title="Daily digest and AI"
        description="The digest goes to Telegram at this local time. AI writes openers only when a key is set."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={form.digest.enabled}
              onChange={(event) => update({ digest: { ...form.digest, enabled: event.target.checked } })}
            />
            Send the Telegram digest
          </label>
          <Input
            label="Digest time (local)"
            placeholder="08:00"
            value={form.digest.time}
            onChange={(event) => update({ digest: { ...form.digest, time: event.target.value } })}
            error={errors['digest.time']}
          />
          <Input
            label="AI daily call cap"
            type="number"
            min="0"
            max="100000"
            value={form.aiDailyCallCap}
            onChange={(event) => update({ aiDailyCallCap: event.target.value })}
            error={errors.aiDailyCallCap}
            hint="Cached openers cost nothing. 0 turns AI off."
          />
        </div>
      </Card>

      <Card title="Backup" description="A dated gzip dump, keeping the last 14.">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            Writes one file to <code>BACKUP_DIR</code>. Use <code>npm run restore:check</code> to prove it
            restores.
          </p>
          <Button variant="secondary" type="button" disabled={backup.isPending} onClick={() => backup.mutate()}>
            {backup.isPending ? 'Backing up…' : 'Back up now'}
          </Button>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save settings'}
        </Button>
      </div>
    </form>
  );
}
