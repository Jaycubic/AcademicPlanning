// src/services/planning/lookupService.js
import { api } from './http';

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  if (Array.isArray(res?.data?.rows)) return res.data.rows;
  if (Array.isArray(res?.rows)) return res.rows;
  return [];
}

// Module-level cache
const cache = {};
const TTL = 5 * 60 * 1000; // 5 minutes

async function cached(key, fn) {
  const entry = cache[key];
  if (entry && Date.now() - entry.ts < TTL) return entry.data;
  const data = await fn();
  cache[key] = { data, ts: Date.now() };
  return data;
}

export const lookupService = {
  /** GET /api/school (legacy) */
  async schools() {
    return cached('schools', async () => {
      const res = await api('GET', '../school', { params: { limit: 1000 } });
      const rows = extractRows(res);
      return rows.map((item) => ({
        id: item.id,
        name: item.description ?? item.name ?? '',
        code: item.code ?? null,
        school_id: null,
      }));
    });
  },

  /** GET /api/department (legacy) */
  async departments() {
    return cached('departments', async () => {
      const res = await api('GET', '../department', { params: { limit: 1000 } });
      const rows = extractRows(res);
      return rows.map((item) => ({
        id: item.id,
        name: item.description ?? item.name ?? '',
        school_id: item.school_id ?? null,
      }));
    });
  },

  /** GET /api/area (legacy) */
  async areas() {
    return cached('areas', async () => {
      const res = await api('GET', '../area', { params: { limit: 1000 } });
      const rows = extractRows(res);
      return rows.map((item) => ({
        id: item.id,
        name: item.name ?? item.description ?? '',
        department_id: item.department_id ?? null,
      }));
    });
  },

  /** GET /api/annexurestudentcourses/unique-academic-years */
  async academicYears() {
    return cached('academicYears', async () => {
      const res = await api('GET', '../annexurestudentcourses/unique-academic-years');
      const rows = extractRows(res);
      return rows.map((item) => {
        if (typeof item === 'string') return { id: item, name: item };
        return item;
      });
    });
  },
};
