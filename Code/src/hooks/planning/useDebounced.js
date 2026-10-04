// src/hooks/planning/useDebounced.js
import { useState, useEffect } from 'react';

/**
 * Returns a debounced version of `value`.
 * @param {*} value
 * @param {number} [ms=500]
 * @returns {*} debounced value
 */
export function useDebounced(value, ms = 500) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);

  return debounced;
}
