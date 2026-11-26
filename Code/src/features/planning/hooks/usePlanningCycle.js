// src/hooks/planning/usePlanningCycle.js
import { useState, useEffect, useCallback } from 'react';
import { cycleService } from '../../../services/planning/cycleService';

/**
 * Hook that loads the currently selected planning cycle.
 * Exposes derived booleans per spec §3.3.
 */
export function usePlanningCycle(cycleId) {
  const [cycle, setCycle] = useState(null);
  const [isLoading, setIsLoading] = useState(!!cycleId);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!cycleId) {
      setCycle(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await cycleService.get(cycleId);
      setCycle(res?.data ?? res);
    } catch (err) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, [cycleId]);

  useEffect(() => {
    load();
  }, [load]);

  const isLocked = !!(
    cycle?.status === 'LOCKED' || cycle?.is_baseline
  );
  const canStructEdit = !isLocked && cycle?.status !== 'DRAFT';

  return { cycle, isLoading, error, refetch: load, isLocked, canStructEdit };
}
