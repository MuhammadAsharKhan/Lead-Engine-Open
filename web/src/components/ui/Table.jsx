import { Card } from './Card.jsx';

/**
 * One set of columns renders as a table on wide screens and as stacked cards on
 * phones, so a row never needs two implementations.
 */
export function Table({ columns, rows, rowKey, emptyState, selectable = false, selected = [], onToggleRow, onToggleAll }) {
  if (!rows.length) return emptyState ?? null;

  const isSelected = (row) => selected.includes(rowKey(row));
  const allSelected = selectable && rows.every((row) => isSelected(row));
  const labelFor = (row) => `Select ${row.name ?? rowKey(row)}`;

  return (
    <div>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
              {selectable ? (
                <th className="w-10 p-2">
                  <input
                    type="checkbox"
                    aria-label="Select all rows"
                    checked={allSelected}
                    onChange={() => onToggleAll?.(rows)}
                  />
                </th>
              ) : null}
              {columns.map((column) => (
                <th key={column.key} className="p-2 font-semibold">
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="border-b border-line/60 align-top">
                {selectable ? (
                  <td className="p-2">
                    <input
                      type="checkbox"
                      aria-label={labelFor(row)}
                      checked={isSelected(row)}
                      onChange={() => onToggleRow?.(row)}
                    />
                  </td>
                ) : null}
                {columns.map((column) => (
                  <td key={column.key} className="p-2">
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 md:hidden">
        {rows.map((row) => (
          <Card key={rowKey(row)} className="p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">{columns[0].cell(row)}</div>
              {selectable ? (
                <input
                  type="checkbox"
                  aria-label={labelFor(row)}
                  checked={isSelected(row)}
                  onChange={() => onToggleRow?.(row)}
                />
              ) : null}
            </div>
            <dl className="mt-2 space-y-1 text-sm">
              {columns.slice(1).map((column) => (
                <div key={column.key} className="flex justify-between gap-3">
                  <dt className="text-muted">{column.header}</dt>
                  <dd className="text-right">{column.cell(row)}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
      </div>
    </div>
  );
}
