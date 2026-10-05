// src/hooks/planning/useStartContext.js
'use strict';

import { useState, useEffect, useCallback, useRef } from 'react';
import { guideService } from '../../services/planning/guideService';

let cachedContext = null;
let cacheExpiresAt = 0;
const CACHE_TTL_MS = 60 * 1000;

export function useStartContext() {
  const [data, setData] = useState(cachedContext);
  const [isLoading, setIsLoading] = useState(!cachedContext);
  const [error, setError] = useState(null);
  const mountedRef = useRef(true);

  const fetchContext = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && cachedContext && cacheExpiresAt > now) {
      setData(cachedContext);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const res = await guideService.startContext();
      const payload = res?.data ?? res;
      cachedContext = payload;
      cacheExpiresAt = Date.now() + CACHE_TTL_MS;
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
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    fetchContext();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchContext]);

  const refetch = useCallback(() => fetchContext(true), [fetchContext]);

  return {
    data,
    ledger_years: data?.ledger_years || [],
    cycles: data?.cycles || [],
    suggested: data?.suggested || null,
    blockers: data?.blockers || [],
    isAdmin: Boolean(data?.my?.is_admin),
    isLoading,
    error,
    refetch,
  };
}
