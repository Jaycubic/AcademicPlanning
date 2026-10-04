// src/hooks/planning/useFeedbackMap.js
import { useState, useEffect, useRef } from 'react';
import { facultyService } from '../../services/planning/facultyService';

// Module-level cache: Map<id, { data, ts }>
const feedbackCache = new Map();
const TTL = 10 * 60 * 1000; // 10 minutes
const CHUNK_SIZE = 150;

function chunk(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

/**
 * Collects distinct faculty IDs from the provided rows,
 * diffs against module-level cache, fetches missing ones in chunks of 150.
 * Returns feedbackMap: Map<id, lightSummary|null>
 *
 * @param {SectionRow[]} rows
 * @returns {{ feedbackMap: Map, isLoading: boolean }}
 */
export function useFeedbackMap(rows) {
  const [feedbackMap, setFeedbackMap] = useState(new Map());
  const [isLoading, setIsLoading] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!rows?.length) return;

    // Collect distinct ids from pf and sf
    const ids = new Set();
    for (const row of rows) {
      if (row.pf_faculty_id) ids.add(row.pf_faculty_id);
      if (row.sf_faculty_id) ids.add(row.sf_faculty_id);
    }

    const now = Date.now();
    const missing = [];
    for (const id of ids) {
      const cached = feedbackCache.get(id);
      if (!cached || now - cached.ts > TTL) {
        missing.push(id);
      }
    }

    if (missing.length === 0) {
      // All cached — build map immediately
      const map = new Map();
      for (const id of ids) {
        map.set(id, feedbackCache.get(id)?.data ?? null);
      }
      if (mountedRef.current) setFeedbackMap(map);
      return;
    }

    setIsLoading(true);

    async function fetchMissing() {
      const chunks = chunk(missing, CHUNK_SIZE);
      for (const c of chunks) {
        try {
          const res = await facultyService.feedbackBulk(c);
          const list = res?.data ?? [];
          for (const item of list) {
            feedbackCache.set(item.faculty_id, { data: item, ts: Date.now() });
          }
          // Mark fetched-but-not-returned ids as null
          for (const id of c) {
            if (!feedbackCache.has(id)) {
              feedbackCache.set(id, { data: null, ts: Date.now() });
            }
          }
        } catch {
          // Feedback unavailable — mark as null (stale)
          for (const id of c) {
            feedbackCache.set(id, { data: null, ts: Date.now() });
          }
        }
      }

      if (!mountedRef.current) return;

      const map = new Map();
      for (const id of ids) {
        map.set(id, feedbackCache.get(id)?.data ?? null);
      }
      setFeedbackMap(map);
      setIsLoading(false);
    }

    fetchMissing();
  }, [rows]);

  return { feedbackMap, isLoading };
}
