import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { ImportLeadsDialog } from '../components/ImportLeadsDialog.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { Dialog } from '../components/ui/Dialog.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { ErrorState } from '../components/ui/ErrorState.jsx';
import { Input } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';
import { ListSkeleton } from '../components/ui/Skeleton.jsx';
import { Table } from '../components/ui/Table.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import {
  SOURCES,
  STAGES,
  STAGE_LABELS,
  TIERS,
  downloadBlob,
  joinParts,
  stageLabel,
  stageTone,
  tierTone,
} from '../lib/format.js';
import { buildExportQuery, buildLeadQuery } from '../lib/leadFilters.js';

const LIMIT = 25;
const EMPTY_FILTERS = {
  q: '',
  country: '',
  industry: '',
  tier: '',
  stage: '',
  hasEmail: '',
  hasWhatsapp: '',
  source: '',
};

function ToggleFilter({ idPrefix, label, field, filters, onChange }) {
  return (
    <Select
      id={`${idPrefix}-${field}`}
      label={label}
      value={filters[field]}
      onChange={(event) => onChange({ [field]: event.target.value })}
    >
      <option value="">Any</option>
      <option value="true">Yes</option>
      <option value="false">No</option>
    </Select>
  );
}

function FilterFields({ filters, onChange, idPrefix }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Input
        id={`${idPrefix}-q`}
        label="Search"
        value={filters.q}
        placeholder="Name, city or domain"
        onChange={(event) => onChange({ q: event.target.value })}
      />
      <Input
        id={`${idPrefix}-country`}
        label="Country"
        maxLength={2}
        value={filters.country}
        placeholder="AE"
        onChange={(event) => onChange({ country: event.target.value.toUpperCase() })}
      />
      <Input
        id={`${idPrefix}-industry`}
        label="Industry"
        value={filters.industry}
        placeholder="construction"
        onChange={(event) => onChange({ industry: event.target.value })}
      />
      <Select
        id={`${idPrefix}-tier`}
        label="Tier"
        value={filters.tier}
        onChange={(event) => onChange({ tier: event.target.value })}
      >
        <option value="">Any tier</option>
        {TIERS.map((tier) => (
          <option key={tier} value={tier}>
            {tier}
          </option>
        ))}
      </Select>
      <Select
        id={`${idPrefix}-stage`}
        label="Stage"
        value={filters.stage}
        onChange={(event) => onChange({ stage: event.target.value })}
      >
        <option value="">Any stage</option>
        {STAGES.map((stage) => (
          <option key={stage} value={stage}>
            {STAGE_LABELS[stage]}
          </option>
        ))}
      </Select>
      <ToggleFilter idPrefix={idPrefix} label="Has usable email" field="hasEmail" filters={filters} onChange={onChange} />
      <ToggleFilter idPrefix={idPrefix} label="Has WhatsApp phone" field="hasWhatsapp" filters={filters} onChange={onChange} />
      <Select
        id={`${idPrefix}-source`}
        label="Source"
        value={filters.source}
        onChange={(event) => onChange({ source: event.target.value })}
      >
        <option value="">Any source</option>
        {SOURCES.map((source) => (
          <option key={source} value={source}>
            {source}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function LeadsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [confirmDoNotContact, setConfirmDoNotContact] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [tag, setTag] = useState('');
  const [bulkStage, setBulkStage] = useState('contacted');

  const query = buildLeadQuery(filters, offset, LIMIT);
  const leadsQuery = useQuery({ queryKey: ['leads', query], queryFn: () => api.leads(query) });

  const rows = leadsQuery.data?.leads ?? [];
  const total = leadsQuery.data?.total ?? 0;

  const changeFilters = (patch) => {
    setFilters((current) => ({ ...current, ...patch }));
    setOffset(0);
    setSelected([]);
  };

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['leads'] });

  const bulk = useMutation({
    mutationFn: async (action) => {
      const ids = [...selected];
      if (action.kind === 'stage') return Promise.all(ids.map((id) => api.setStage(id, action.stage)));
      if (action.kind === 'snooze') return Promise.all(ids.map((id) => api.snoozeLead(id, 3)));
      if (action.kind === 'delete') return Promise.all(ids.map((id) => api.deleteLead(id)));
      if (action.kind === 'do_not_contact') {
        return Promise.all(ids.map((id) => api.setStage(id, 'do_not_contact')));
      }
      if (action.kind === 'tag') {
        const byId = new Map(rows.map((row) => [row._id, row]));
        return Promise.all(
          ids.map((id) => {
            const existing = byId.get(id)?.tags ?? [];
            const tags = existing.includes(action.tag) ? existing : [...existing, action.tag];
            return api.updateLead(id, { tags });
          }),
        );
      }
      return [];
    },
    onSuccess: (_result, action) => {
      toast(
        action.kind === 'delete' ? `Deleted ${selected.length} lead(s)` : `Updated ${selected.length} lead(s)`,
        'success',
      );
      setSelected([]);
      if (action.kind === 'tag') setTag('');
      refresh();
    },
    onError: (error) => toast(error.message, 'danger'),
  });

  const deleteAll = useMutation({
    mutationFn: () => api.deleteAllLeads(),
    onSuccess: (data) => {
      toast(`Deleted ${data?.deleted ?? 0} lead(s)`, 'success');
      setSelected([]);
      setOffset(0);
      refresh();
    },
    onError: (error) => toast(error.message, 'danger'),
  });

  const exportLeads = useMutation({
    mutationFn: async () => {
      const response = await api.exportLeads(buildExportQuery(filters));
      downloadBlob(await response.blob(), 'leads.csv');
    },
    onError: (error) => toast(error.message, 'danger'),
  });

  const toggleRow = (lead) => {
    setSelected((current) =>
      current.includes(lead._id) ? current.filter((id) => id !== lead._id) : [...current, lead._id],
    );
  };

  const toggleAll = (pageRows) => {
    setSelected((current) =>
      pageRows.every((row) => current.includes(row._id))
        ? current.filter((id) => !pageRows.some((row) => row._id === id))
        : [...new Set([...current, ...pageRows.map((row) => row._id)])],
    );
  };

  const columns = [
    {
      key: 'name',
      header: 'Company',
      cell: (lead) => (
        <Link to={`/leads/${lead._id}`} className="font-medium text-primary hover:underline">
          {lead.name}
        </Link>
      ),
    },
    { key: 'industry', header: 'Industry', cell: (lead) => lead.industry ?? '—' },
    {
      key: 'location',
      header: 'Location',
      cell: (lead) => joinParts([lead.city, lead.country]),
    },
    {
      key: 'tier',
      header: 'Tier',
      cell: (lead) => (lead.tier ? <Badge tone={tierTone(lead.tier)}>{lead.tier}</Badge> : '—'),
    },
    {
      key: 'stage',
      header: 'Stage',
      cell: (lead) => <Badge tone={stageTone(lead.stage)}>{stageLabel(lead.stage)}</Badge>,
    },
    {
      key: 'contacts',
      header: 'Contacts',
      cell: (lead) => `${lead.emails?.length ?? 0} email · ${lead.phones?.length ?? 0} phone`,
    },
    { key: 'score', header: 'Score', cell: (lead) => <span className="tabular-nums">{lead.score ?? 0}</span> },
    { key: 'tags', header: 'Tags', cell: (lead) => (lead.tags?.length ? lead.tags.join(', ') : '—') },
  ];

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">Leads</h1>
          <p className="text-sm text-muted">Filter the list, then work a page at a time.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" className="md:hidden" onClick={() => setFiltersOpen(true)}>
            Filters
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
            Import CSV
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => exportLeads.mutate()}
            disabled={exportLeads.isPending}
          >
            {exportLeads.isPending ? 'Exporting…' : 'Export CSV'}
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={total === 0 || deleteAll.isPending}
            onClick={() => setConfirmDeleteAll(true)}
          >
            Delete all
          </Button>
        </div>
      </header>

      <div className="hidden rounded-lg border border-line bg-surface p-4 md:block">
        <FilterFields filters={filters} onChange={changeFilters} idPrefix="filters" />
      </div>

      {selected.length ? (
        <Card
          title={`${selected.length} selected`}
          actions={
            <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
              Clear
            </Button>
          }
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex items-end gap-2">
              <Input
                label="Add tag"
                value={tag}
                placeholder="priority"
                onChange={(event) => setTag(event.target.value)}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={!tag.trim() || bulk.isPending}
                onClick={() => bulk.mutate({ kind: 'tag', tag: tag.trim() })}
              >
                Apply tag
              </Button>
            </div>
            <div className="flex items-end gap-2">
              <Select
                label="Change stage"
                value={bulkStage}
                onChange={(event) => setBulkStage(event.target.value)}
              >
                {STAGES.filter((stage) => stage !== 'do_not_contact').map((stage) => (
                  <option key={stage} value={stage}>
                    {STAGE_LABELS[stage]}
                  </option>
                ))}
              </Select>
              <Button
                variant="secondary"
                size="sm"
                disabled={bulk.isPending}
                onClick={() => bulk.mutate({ kind: 'stage', stage: bulkStage })}
              >
                Apply stage
              </Button>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={bulk.isPending}
              onClick={() => bulk.mutate({ kind: 'snooze' })}
            >
              Snooze 3 days
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={bulk.isPending}
              onClick={() => setConfirmDoNotContact(true)}
            >
              Do not contact
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={bulk.isPending}
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
          </div>
        </Card>
      ) : null}

      {leadsQuery.isPending ? (
        <Card>
          <ListSkeleton />
        </Card>
      ) : leadsQuery.error ? (
        <ErrorState error={leadsQuery.error} onRetry={leadsQuery.refetch} title="Could not load leads" />
      ) : (
        <Card>
          <Table
            columns={columns}
            rows={rows}
            rowKey={(lead) => lead._id}
            selectable
            selected={selected}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            emptyState={
              <EmptyState
                title="No leads match these filters"
                action={
                  <Button variant="secondary" size="sm" onClick={() => changeFilters(EMPTY_FILTERS)}>
                    Clear filters
                  </Button>
                }
              >
                Try another country or tier, or import a CSV.
              </EmptyState>
            }
          />
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
        <p>
          Showing {total === 0 ? 0 : offset + 1}–{Math.min(offset + rows.length, total)} of {total}
        </p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - LIMIT))}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={offset + LIMIT >= total}
            onClick={() => setOffset(offset + LIMIT)}
          >
            Next
          </Button>
        </div>
      </div>

      <Dialog open={filtersOpen} title="Filters" onClose={() => setFiltersOpen(false)}>
        <FilterFields filters={filters} onChange={changeFilters} idPrefix="sheet" />
        <div className="mt-4 flex justify-end">
          <Button onClick={() => setFiltersOpen(false)}>Done</Button>
        </div>
      </Dialog>

      <ImportLeadsDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(report) => {
          toast(`Imported ${report.imported} lead(s)`, 'success');
          refresh();
        }}
      />

      <Dialog
        open={confirmDoNotContact}
        title="Do not contact these leads?"
        onClose={() => setConfirmDoNotContact(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDoNotContact(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                bulk.mutate({ kind: 'do_not_contact' });
                setConfirmDoNotContact(false);
              }}
            >
              Mark do not contact
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          Each selected lead is opted out and stops appearing in lists and exports. This is not
          easily undone.
        </p>
      </Dialog>

      <Dialog
        open={confirmDelete}
        title={`Delete ${selected.length} lead(s)?`}
        onClose={() => setConfirmDelete(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                bulk.mutate({ kind: 'delete' });
                setConfirmDelete(false);
              }}
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          Their messages, activities and tasks go with them, and this cannot be undone. Opt-out
          entries are kept, so an address that asked not to be contacted still will not be.
        </p>
      </Dialog>

      <Dialog
        open={confirmDeleteAll}
        title="Delete every lead?"
        onClose={() => setConfirmDeleteAll(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDeleteAll(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={deleteAll.isPending}
              onClick={() => {
                deleteAll.mutate();
                setConfirmDeleteAll(false);
              }}
            >
              {deleteAll.isPending ? 'Deleting…' : 'Delete all leads'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          Every lead goes, filtered or not, together with their messages, activities and tasks.
          This cannot be undone. Saved opt-outs are kept, so an address that asked not to be
          contacted stays blocked. Run <code>npm run backup</code> first if there is any doubt.
        </p>
      </Dialog>
    </div>
  );
}
