import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { cycleService } from '../../services/planning/cycleService';
import { usePlanningQuery } from './usePlanningQuery';

const STORAGE_KEY = 'planning.selectedCycleId';

export function useSelectedCycle() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryParamId = searchParams.get('cycle');
  const routeCycleId = queryParamId ? Number(queryParamId) : null;

  const { data, isLoading, error, refetch } = usePlanningQuery(
    'planning-cycles',
    () => cycleService.list(),
    { enabled: true }
  );

  const cycles = useMemo(() => {
    if (!data) return [];
    const list = Array.isArray(data) ? data : data.items ?? data.data ?? [];
    return Array.isArray(list) ? list : [];
  }, [data]);

  const cycle = useMemo(() => {
    if (!cycles.length) return null;

    if (routeCycleId) {
      return cycles.find((item) => Number(item.id) === routeCycleId) ?? cycles[0];
    }

    const savedCycleId = Number(localStorage.getItem(STORAGE_KEY) ?? '0');
    if (savedCycleId) {
      const saved = cycles.find((item) => Number(item.id) === savedCycleId);
      if (saved) return saved;
    }

    const orderedCycles = [...cycles].sort((a, b) => Number(b.id ?? 0) - Number(a.id ?? 0));
    const latestCycle = orderedCycles.find((item) => Number(item.workflow_version) === 2)
      ?? orderedCycles[0]
      ?? null;

    return latestCycle;
  }, [cycles, routeCycleId]);

  useEffect(() => {
    if (!cycle) return;
    if (routeCycleId && Number(routeCycleId) === Number(cycle.id)) return;

    setSearchParams({ cycle: String(cycle.id) }, { replace: true });
    localStorage.setItem(STORAGE_KEY, String(cycle.id));
  }, [cycle, routeCycleId, setSearchParams]);

  const setCycleId = (nextCycleId) => {
    if (!nextCycleId) return;
    const nextId = Number(nextCycleId);
    localStorage.setItem(STORAGE_KEY, String(nextId));
    setSearchParams({ cycle: String(nextId) }, { replace: true });
  };

  return {
    cycles,
    cycle,
    setCycleId,
    isLoading,
    error,
    refetch,
  };
}
