// src/hooks/planning/usePlanningScope.js
import { useState, useEffect } from 'react';
import { authService } from '../../services/authService';
import { workflowService } from '../../services/planning/workflowService';

// Module-level cache (5 min TTL) — shared across all hook instances
let _cache = null;
let _cacheTs = 0;
const TTL = 5 * 60 * 1000;

/**
 * Fetches the user's planning scope.
 * Until P5 ships the /me/scope endpoint, falls back to deriving
 * { is_admin, departments: [], schools: [] } from authService.
 */
export function usePlanningScope() {
  const [scope, setScope] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      // Return cached value if still fresh
      if (_cache && Date.now() - _cacheTs < TTL) {
        if (!cancelled) {
          setScope(_cache);
          setIsLoading(false);
        }
        return;
      }

      try {
        const res = await workflowService.scope();
        const data = res?.data ?? res;
        _cache = data;
        _cacheTs = Date.now();
        if (!cancelled) {
          setScope(data);
          setIsLoading(false);
        }
      } catch {
        // Fallback: derive from local auth user
        const user = authService.getCurrentUser();
        const fallback = {
          is_admin: user?.role === 'admin',
          departments: [],
          schools: [],
          can: { review: false, submit: false, edit: user?.role === 'admin' },
        };
        _cache = fallback;
        _cacheTs = Date.now();
        if (!cancelled) {
          setScope(fallback);
          setIsLoading(false);
        }
      }
    }

    load();
    return () => { cancelled = true; };
  }, []);

  return { scope, isLoading };
}
