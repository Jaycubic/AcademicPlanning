// src/hooks/planning/useReadiness.js
'use strict';

import { useState, useEffect, useCallback, useRef } from 'react';
import { guideService } from '../../services/planning/guideService';

export function useReadiness(cycleId) {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(Boolean(cycleId));
  const [error, setError] = useState(null);
  const mountedRef = useRef(true);

  const fetchReadiness = useCallback(async () => {
    if (!cycleId) {
      setData(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const res = await guideService.readiness(cycleId);
      const payload = res?.data ?? res;
      if (mountedRef.current) {
        setData(payload);
        setIsLoading(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err);
        setIsLoading(false);
      }
    }
  }, [cycleId]);

  useEffect(() => {
    mountedRef.current = true;
    fetchReadiness();

    // Listen to window custom event planning:changed
    const handleChanged = () => {
      fetchReadiness();
    };
    window.addEventListener('planning:changed', handleChanged);

    // Auto poll every 60s when document is visible
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        fetchReadiness();
      }
    }, 60000);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('planning:changed', handleChanged);
      clearInterval(interval);
    };
  }, [fetchReadiness]);

  return {
    data,
    cycle: data?.cycle || null,
    next_step_key: data?.next_step_key || null,
    steps: data?.steps || [],
    roles: data?.roles || {},
    isLoading,
    error,
    refetch: fetchReadiness,
  };
}
