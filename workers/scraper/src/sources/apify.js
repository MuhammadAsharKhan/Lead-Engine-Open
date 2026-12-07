import { ApifyClient } from 'apify-client';
import { SourceBlockedError } from '../errors.js';

/**
 * Actor output field names, configurable in one place. The defaults match the
 * common business listing actors (title, categoryName, address, phone, website).
 */
export const APIFY_FIELD_MAP = {
  name: 'title',
  industry: 'categoryName',
  address: 'address',
  city: 'city',
  country: 'countryCode',
  phone: 'phone',
  website: 'website',
  emails: 'emails',
  social: 'social',
  sourceUrl: 'url',
};

/** One actor item as a raw business. */
export function mapApifyItem(item, map = APIFY_FIELD_MAP) {
  const value = (key) => item?.[map[key]] ?? '';
  const emails = Array.isArray(value('emails')) ? value('emails') : value('emails') ? [value('emails')] : [];
  return {
    name: value('name'),
    industry: value('industry'),
    address: value('address'),
    city: value('city'),
    country: value('country'),
    phone: value('phone'),
    website: value('website'),
    emails,
    social: item?.[map.social] ?? {},
    sourceUrl: value('sourceUrl'),
  };
}

/** Actor input for one search job. */
export function buildApifyInput(job = {}) {
  return {
    searchStringsArray: [`${job.industry ?? ''} in ${job.city ?? ''}`.trim()],
    locationQuery: [job.city, job.country].filter(Boolean).join(', '),
    maxCrawledPlacesPerSearch: Number(job.max ?? 100),
    language: 'en',
  };
}

/** `discover(job)` over an Apify actor run. A failed run blocks the job, never retried blind. */
export function createApifySource({ token = process.env.APIFY_TOKEN, actorId = process.env.APIFY_ACTOR_ID, client } = {}) {
  return {
    type: 'apify',
    async *discover(job = {}) {
      if (!token || !actorId) {
        throw new Error('APIFY_TOKEN and APIFY_ACTOR_ID are required for --source apify');
      }
      const api = client ?? new ApifyClient({ token });
      const run = await api.actor(actorId).call(buildApifyInput(job));
      if (run?.status !== 'SUCCEEDED') {
        throw new SourceBlockedError(`Apify run ended ${run?.status ?? 'without a status'}`);
      }
      const { items } = await api.dataset(run.defaultDatasetId).listItems({ limit: Number(job.max ?? 100) });
      for (const item of items) yield mapApifyItem(item);
    },
  };
}
