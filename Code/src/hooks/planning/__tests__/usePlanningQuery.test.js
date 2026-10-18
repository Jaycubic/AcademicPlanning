import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { usePlanningQuery } from '../usePlanningQuery';

describe('usePlanningQuery', () => {
  it('does not fetch when enabled is false', () => {
    const fetcher = vi.fn(() => Promise.resolve({ data: { ok: true } }));

    const { result } = renderHook(() => usePlanningQuery('disabled-query', fetcher, { enabled: false }));

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('supports the legacy deps array form and resolves data', async () => {
    const fetcher = vi.fn(() => Promise.resolve({ data: { ok: true } }));

    const { result } = renderHook(() => usePlanningQuery('array-query', fetcher, ['alpha', 'beta']));

    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toEqual({ ok: true });
  });
});
