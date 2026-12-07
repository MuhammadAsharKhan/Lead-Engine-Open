import { readFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';

/** Column names accepted for each raw business field. */
export const CSV_COLUMNS = {
  name: ['name', 'business', 'company', 'title'],
  phone: ['phone', 'telephone', 'mobile', 'phone number'],
  website: ['website', 'site', 'url', 'web'],
  address: ['address', 'street'],
  city: ['city', 'town'],
  country: ['country', 'country code'],
  industry: ['industry', 'category', 'sector'],
  email: ['email', 'e-mail', 'mail', 'emails'],
};

/** Social columns the kit writes; the column name is the field name. */
const SOCIAL_FIELDS = ['linkedin', 'facebook', 'instagram'];

/** One cell holding several addresses (`a@x.com, b@y.com`, `;`, `|`) as a list. */
function splitEmails(value) {
  return String(value ?? '')
    .split(/[,;|]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function pick(row, names) {
  for (const name of names) {
    const value = row[name];
    if (value !== undefined && String(value).trim()) return String(value).trim();
  }
  return '';
}

/** One CSV row as the raw business shape. */
function mapCsvRow(row, { filePath } = {}) {
  const emailCell = pick(row, CSV_COLUMNS.email);
  const emails = splitEmails(emailCell);
  const social = {};
  for (const field of SOCIAL_FIELDS) {
    const value = pick(row, [field]);
    if (value) social[field] = value;
  }

  return {
    name: pick(row, CSV_COLUMNS.name),
    phone: pick(row, CSV_COLUMNS.phone),
    email: emailCell,
    // Only when the cell holds more than one address, so `email` stays the single-address path.
    ...(emails.length > 1 ? { emails } : {}),
    website: pick(row, CSV_COLUMNS.website),
    address: pick(row, CSV_COLUMNS.address),
    city: pick(row, CSV_COLUMNS.city),
    country: pick(row, CSV_COLUMNS.country),
    industry: pick(row, CSV_COLUMNS.industry),
    social,
    sourceUrl: filePath,
  };
}

/** Rows of a CSV file, with headers lowercased and trimmed. */
export function readCsvBusinesses(filePath) {
  const text = readFileSync(filePath, 'utf8');
  const rows = parse(text, {
    columns: (header) => header.map((name) => name.trim().toLowerCase()),
    skip_empty_lines: true,
    trim: true,
    bom: true,
  });
  return rows.map((row) => mapCsvRow(row, { filePath })).filter((row) => row.name);
}

/** `discover(job) -> AsyncIterable<RawBusiness>` for a CSV export. */
export function createCsvSource(filePath) {
  if (!filePath) throw new Error('The csv source needs --file <path>');
  return {
    type: 'csv',
    async *discover(job = {}) {
      const rows = readCsvBusinesses(filePath);
      const max = Number(job.max ?? rows.length);
      for (const row of rows.slice(0, max)) yield row;
    },
  };
}
