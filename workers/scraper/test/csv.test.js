import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createCsvSource, readCsvBusinesses } from '../src/sources/csv.js';

const sample = fileURLToPath(new URL('./fixtures/businesses.csv', import.meta.url));

describe('readCsvBusinesses', () => {
  it('reads the 30 sample businesses', () => {
    const rows = readCsvBusinesses(sample);
    expect(rows).toHaveLength(30);
    expect(rows[0]).toMatchObject({
      name: 'Al Noor Clinic',
      phone: '+971 50 100 0001',
      website: 'http://127.0.0.1:4517/',
      city: 'Dubai',
      country: 'AE',
      industry: 'clinics',
    });
  });

  it('accepts alternate column names and skips empty names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scraper-csv-'));
    const file = join(dir, 'alt.csv');
    writeFileSync(
      file,
      'Business,Telephone,Web,City,Country,Category,Email\nFalcon Optics,+971 50 999 8888,falcon.example,Abu Dhabi,AE,retail,hello@falcon.example\n,,,,,,\n',
    );
    const rows = readCsvBusinesses(file);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: 'Falcon Optics',
      phone: '+971 50 999 8888',
      website: 'falcon.example',
      city: 'Abu Dhabi',
      email: 'hello@falcon.example',
    });
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('createCsvSource', () => {
  it('yields at most `max` rows', async () => {
    const source = createCsvSource(sample);
    const rows = [];
    for await (const row of source.discover({ max: 3 })) rows.push(row);
    expect(rows).toHaveLength(3);
    expect(source.type).toBe('csv');
  });

  it('refuses to run without a file', () => {
    expect(() => createCsvSource()).toThrow(/--file/);
  });
});
