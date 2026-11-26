import { useState, useCallback, useEffect } from 'react';
import { workflowService } from '../../../services/planning/workflowService';

/**
 * Loads a single department submission row and provides submit().
 * @param {number} cycleId
 * @param {number} departmentId
 */
export function useSubmission(cycleId, departmentId) {
  const [submission, setSubmission] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    if (!cycleId || !departmentId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await workflowService.submissions(cycleId, {});
      const list = res?.data ?? [];
      const found = list.find((s) => s.department_id === departmentId) ?? null;
      setSubmission(found);
    } catch (err) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, [cycleId, departmentId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const submit = useCallback(
    async ({ note } = {}) => {
      return workflowService.submit(cycleId, departmentId, { note });
    },
    [cycleId, departmentId]
  );

  const status = submission?.status ?? null;
  const completeness = submission?.completeness ?? null;
  const reviewNote = submission?.review_note ?? null;
  const canSubmit =
    status === 'OPEN' || status === 'RETURNED' || status === null;

  return {
    submission,
    isLoading,
    error,
    refresh,
    submit,
    status,
    completeness,
    reviewNote,
    canSubmit,
  };
}
