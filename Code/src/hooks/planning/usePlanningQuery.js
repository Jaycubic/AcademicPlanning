// src/hooks/planning/usePlanningQuery.js
import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Generic data-fetching hook for planning service calls.
 * Supports both the legacy array-form deps and an object-form options object.
 *
 * usePlanningQuery(key, fn, [dep1, dep2])
 * usePlanningQuery(key, fn, { deps: [dep1, dep2], enabled: false })
 */
export function usePlanningQuery(key, fn, optionsOrDeps = []) {
  const options = Array.isArray(optionsOrDeps) ? { deps: optionsOrDeps } : (optionsOrDeps ?? {});
  const deps = options.deps ?? [];
  const enabled = options.enabled !== false;

  const [state, setState] = useState({
    data: null,
    meta: null,
    error: null,
    isLoading: enabled,
  });

  const mountedRef = useRef(true);
  const abortRef = useRef(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const serializedKey = typeof key === 'object' ? JSON.stringify(key) : String(key);
  const serializedDeps = JSON.stringify(deps);

  const fetch = useCallback(async () => {
    if (!enabled) {
      setState({ data: null, meta: null, error: null, isLoading: false });
      return;
    }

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
      if (err?.name === 'AbortError' || err?.name === 'CanceledError') return;
      setState((prev) => ({ ...prev, error: err, isLoading: false }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, serializedKey, serializedDeps]);

  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) {
      setState({ data: null, meta: null, error: null, isLoading: false });
      return () => {
        mountedRef.current = false;
        if (abortRef.current) abortRef.current.abort();
      };
    }

    fetch();

    return () => {
      mountedRef.current = false;
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetch, enabled]);

  return { ...state, refetch: fetch };
}
