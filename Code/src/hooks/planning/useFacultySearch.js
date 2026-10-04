// src/hooks/planning/useFacultySearch.js
import { useState, useEffect, useRef } from 'react';
import { facultyService } from '../../services/planning/facultyService';

/**
 * Debounced faculty search hook.
 * @param {{ departmentId, cycleId, scope }} config
 * @returns {{ results, isLoading, error, query, setQuery }}
 */
export function useFacultySearch({ departmentId, cycleId, scope } = {}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const abortRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);

    if (!query || query.length < 2) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    timerRef.current = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await facultyService.search({
          q: query,
          scope,
          department_id: departmentId,
          cycle_id: cycleId,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setResults(res?.data ?? []);
        setError(null);
      } catch (err) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setError(err);
        setResults([]);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timerRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, [query, departmentId, cycleId, scope]);

  return { results, isLoading, error, query, setQuery };
}
