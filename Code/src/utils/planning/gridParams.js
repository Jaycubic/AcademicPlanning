// src/utils/planning/gridParams.js
/**
 * Builds a flat query object for planning grid API calls.
 * Array values are joined by comma. Empty/null/undefined values are dropped.
 *
 * Convention mirrors AnnexureStudent.buildFilters.
 *
 * @param {{
 *   page?: number,
 *   limit?: number,
 *   sortField?: string,
 *   sortDir?: 'ASC'|'DESC',
 *   search?: string,
 *   filters?: Record<string, string | string[]>
 * }} opts
 * @returns {Record<string, string|number>}
 */
export function buildGridParams({
  page = 1,
  limit = 100,
  sortField,
  sortDir,
  search,
  filters = {},
} = {}) {
  const params = {};

  if (page && page !== 1) params.page = page;
  if (limit && limit !== 100) params.limit = limit;
  if (sortField) params.sortField = sortField;
  if (sortDir) params.sortDir = sortDir;
  if (search && String(search).trim()) params.q = String(search).trim();

  for (const [key, value] of Object.entries(filters)) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value)) {
      const joined = value.filter(Boolean).join(',');
      if (joined) params[key] = joined;
    } else {
      params[key] = value;
    }
  }

  return params;
}
