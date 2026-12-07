/** Builds the query string object the leads list and export endpoints accept. */

const TEXT_FILTERS = ['q', 'country', 'industry', 'tier', 'stage', 'source'];
const FLAG_FILTERS = ['hasEmail', 'hasWhatsapp'];

export function buildLeadQuery(filters, offset = 0, limit = 25) {
  const query = { limit, offset };
  for (const key of TEXT_FILTERS) {
    if (filters[key]) query[key] = filters[key];
  }
  for (const key of FLAG_FILTERS) {
    const value = filters[key];
    if (value === 'true' || value === 'false' || value === true || value === false) {
      query[key] = value === true || value === 'true';
    }
  }
  return query;
}

/** Export takes the same filters without paging. */
export function buildExportQuery(filters) {
  const query = buildLeadQuery(filters, 0, undefined);
  delete query.limit;
  delete query.offset;
  return query;
}
