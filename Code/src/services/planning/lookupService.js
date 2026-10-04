// src/services/planning/lookupService.js
import { api } from './http';

/**
 * Normalises legacy raw-array responses to [{id, name, ...}].
 * If the response is already { data: [...] }, unwraps it.
 */
function normalise(res) {
  const raw = Array.isArray(res) ? res : (res?.data ?? []);
  return raw.map((item) => {
    if (typeof item === 'string') return { id: item, name: item };
    return item;
  });
}

// Module-level cache
const cache = {};
const TTL = 5 * 60 * 1000; // 5 minutes

async function cached(key, fn) {
  const entry = cache[key];
  if (entry && Date.now() - entry.ts < TTL) return entry.data;
  const data = normalise(await fn());
  cache[key] = { data, ts: Date.now() };
  return data;
}

export const lookupService = {
  /** GET /api/schools (legacy) */
  async schools() {
    return cached('schools', () => api('GET', '../schools'));
  },

  /** GET /api/departments (legacy) */
  async departments() {
    return cached('departments', () => api('GET', '../departments'));
  },

  /** GET /api/areas (legacy) */
  async areas() {
    return cached('areas', () => api('GET', '../areas'));
  },

  /** GET /api/annexurestudentcourses/unique-academic-years */
  async academicYears() {
    return cached('academicYears', () =>
      api('GET', '../annexurestudentcourses/unique-academic-years')
    );
  },
};
