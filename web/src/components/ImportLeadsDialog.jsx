import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { Button } from './ui/Button.jsx';
import { Dialog } from './ui/Dialog.jsx';
import { Input, Textarea } from './ui/Input.jsx';

function ImportReport({ report }) {
  return (
    <div className="mt-4 rounded-md border border-line p-3 text-sm">
      <p className="font-medium text-ink">
        {report.dryRun ? 'Dry run' : 'Import'}: {report.imported} of {report.total} rows accepted
      </p>
      {report.errors?.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-danger">Row errors</p>
          <ul className="mt-1 space-y-1">
            {report.errors.map((entry) => (
              <li key={`error-${entry.row}`} className="text-danger">
                Row {entry.row}: {entry.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.skipped?.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Skipped</p>
          <ul className="mt-1 space-y-1 text-muted">
            {report.skipped.map((entry) => (
              <li key={`skipped-${entry.row}`}>
                Row {entry.row}: {entry.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!report.errors?.length && !report.skipped?.length ? (
        <p className="mt-2 text-muted">No row problems found.</p>
      ) : null}
    </div>
  );
}

export function ImportLeadsDialog({ open, onClose, onImported }) {
  const [csv, setCsv] = useState('');
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);

  const run = useMutation({
    mutationFn: (dryRun) => api.importLeads(csv, dryRun),
    onSuccess: (data, dryRun) => {
      setReport(data);
      setError(null);
      if (!dryRun && data.imported > 0) onImported?.(data);
    },
    onError: (importError) => {
      setError(importError.message);
      setReport(null);
    },
  });

  const close = () => {
    setCsv('');
    setReport(null);
    setError(null);
    run.reset();
    onClose?.();
  };

  const onFile = async (event) => {
    const file = event.target.files?.[0];
    setReport(null);
    setError(null);
    if (file) setCsv(await file.text());
  };

  return (
    <Dialog
      open={open}
      title="Import leads from CSV"
      onClose={close}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Close
          </Button>
          <Button
            variant="secondary"
            disabled={!csv.trim() || run.isPending}
            onClick={() => run.mutate(true)}
          >
            Check rows
          </Button>
          <Button
            disabled={!csv.trim() || run.isPending || !report || report.dryRun !== true}
            onClick={() => run.mutate(false)}
          >
            Import
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">
        Columns: name, email, phone, website, address, city, country, industry. A dry run checks
        every row without saving anything.
      </p>
      <div className="mt-3 space-y-3">
        <Input label="CSV file" type="file" accept=".csv,text/csv" onChange={onFile} />
        <Textarea
          label="Or paste CSV"
          rows={5}
          value={csv}
          onChange={(event) => {
            setCsv(event.target.value);
            setReport(null);
          }}
          placeholder="name,email,phone,website,city,country,industry"
        />
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {report ? <ImportReport report={report} /> : null}
    </Dialog>
  );
}
