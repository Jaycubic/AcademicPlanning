// src/hooks/planning/usePlanningQuery.js
import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Generic data-fetching hook for planning service calls.
 * @param {string|string[]} key - Cache/dependency key
 * @param {(signal: AbortSignal) => Promise<{data, meta}>} fn - Fetcher function
 * @param {Array} deps - Additional dependencies that trigger refetch
 * @returns {{ data, meta, error, isLoading, refetch }}
 */
export function usePlanningQuery(key, fn, deps = []) {
  const [state, setState] = useState({
    data: null,
    meta: null,
    error: null,
    isLoading: true,
  });

  const mountedRef = useRef(true);
  const abortRef = useRef(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  // Serialize key and deps to prevent object/array identity re-creation loops
  const serializedKey = typeof key === 'object' ? JSON.stringify(key) : String(key);
  const serializedDeps = JSON.stringify(deps);

  const fetch = useCallback(async () => {
    // Abort previous request
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setState((prev) => ({ ...prev, isLoading: true, error: null }));

    try {
      const result = await fnRef.current(controller.signal);
      if (!mountedRef.current || controller.signal.aborted) return;

      setState({
        data: result?.data ?? result,
        meta: result?.meta ?? null,
        error: null,
        isLoading: false,
      });
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted) return;
      // Don't treat AbortError as an error
      if (err?.name === 'AbortError' || err?.name === 'CanceledError') return;
      setState((prev) => ({ ...prev, error: err, isLoading: false }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serializedKey, serializedDeps]);

  useEffect(() => {
    mountedRef.current = true;
    fetch();
    return () => {
      mountedRef.current = false;
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetch]);

  return { ...state, refetch: fetch };
}
