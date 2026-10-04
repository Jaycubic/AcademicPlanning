// src/hooks/planning/useSectionsQuery.js
import { useState, useCallback, useRef } from 'react';
import { gridService } from '../../services/planning/gridService';

/**
 * Hook that owns the sections data for a planning grid page.
 * Provides patchRow for optimistic local updates and removeRow.
 *
 * @param {number} cycleId
 * @param {object} params - Filter/sort/page params
 * @returns {{ rows, meta, isLoading, error, refetch, patchRow, removeRow }}
 */
export function useSectionsQuery(cycleId, params) {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const abortRef = useRef(null);

  const refetch = useCallback(async () => {
    if (!cycleId) return;

    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setError(null);

    try {
      const res = await gridService.listSections(cycleId, params, controller.signal);
      if (controller.signal.aborted) return;
      setRows(res?.data ?? []);
      setMeta(res?.meta ?? null);
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      setError(err);
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }, [cycleId, JSON.stringify(params)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Optimistic local row update
  const patchRow = useCallback((pk, updatedRow) => {
    setRows((prev) =>
      prev.map((r) => (r.section_pk === pk ? { ...r, ...updatedRow } : r))
    );
  }, []);

  // Remove a row locally (after cancel/hard-delete)
  const removeRow = useCallback((pk) => {
    setRows((prev) => prev.filter((r) => r.section_pk !== pk));
  }, []);

  return { rows, meta, isLoading, error, refetch, patchRow, removeRow };
}
