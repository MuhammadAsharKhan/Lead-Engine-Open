import { describe, expect, it } from 'vitest';
import { SourceBlockedError } from '../src/errors.js';
import { APIFY_FIELD_MAP, buildApifyInput, createApifySource, mapApifyItem } from '../src/sources/apify.js';

const item = {
  title: 'Al Noor Clinic',
  categoryName: 'Medical clinic',
  address: '12 Al Wasl Road',
  city: 'Dubai',
  countryCode: 'AE',
  phone: '+971 50 123 4567',
  website: 'https://al-noor.example',
  url: 'https://maps.example/place/al-noor',
};

function fakeClient({ status = 'SUCCEEDED', items = [item] } = {}) {
  return {
    actor: () => ({
      call: async (input) => {
        fakeClient.lastInput = input;
        return { status, defaultDatasetId: 'dataset-1' };
      },
    }),
    dataset: () => ({ listItems: async () => ({ items }) }),
  };
}

function collect(source, job) {
  return (async () => {
    const rows = [];
    for await (const row of source.discover(job)) rows.push(row);
    return rows;
  })();
}

describe('mapApifyItem', () => {
  it('maps the default actor fields', () => {
    expect(mapApifyItem(item)).toEqual({
      name: 'Al Noor Clinic',
      industry: 'Medical clinic',
      address: '12 Al Wasl Road',
      city: 'Dubai',
      country: 'AE',
      phone: '+971 50 123 4567',
      website: 'https://al-noor.example',
      emails: [],
      social: {},
      sourceUrl: 'https://maps.example/place/al-noor',
    });
  });

  it('accepts a different field map', () => {
    const map = { ...APIFY_FIELD_MAP, name: 'businessName', website: 'site' };
    const mapped = mapApifyItem({ businessName: 'Falcon', site: 'https://falcon.example' }, map);
    expect(mapped.name).toBe('Falcon');
    expect(mapped.website).toBe('https://falcon.example');
  });

  it('collects emails as an array', () => {
    expect(mapApifyItem({ ...item, emails: ['info@al-noor.example'] }).emails).toEqual(['info@al-noor.example']);
  });
});

describe('buildApifyInput', () => {
  it('builds the search input from the job', () => {
    expect(buildApifyInput({ industry: 'clinics', city: 'Dubai', country: 'AE', max: 25 })).toEqual({
      searchStringsArray: ['clinics in Dubai'],
      locationQuery: 'Dubai, AE',
      maxCrawledPlacesPerSearch: 25,
      language: 'en',
    });
  });
});

describe('createApifySource', () => {
  it('yields mapped rows from a successful run', async () => {
    const source = createApifySource({ token: 'token', actorId: 'actor', client: fakeClient() });
    const rows = await collect(source, { industry: 'clinics', city: 'Dubai', country: 'AE', max: 5 });
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Al Noor Clinic');
    expect(fakeClient.lastInput.maxCrawledPlacesPerSearch).toBe(5);
  });

  it('blocks the job when the run does not succeed', async () => {
    const source = createApifySource({ token: 'token', actorId: 'actor', client: fakeClient({ status: 'FAILED' }) });
    await expect(collect(source, { industry: 'clinics', city: 'Dubai', max: 5 })).rejects.toBeInstanceOf(
      SourceBlockedError,
    );
  });

  it('explains missing credentials instead of calling out', async () => {
    const source = createApifySource({ token: '', actorId: '' });
    await expect(collect(source, {})).rejects.toThrow(/APIFY_TOKEN and APIFY_ACTOR_ID/);
  });
});
