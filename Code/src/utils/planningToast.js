// Code/src/utils/planningToast.js

/**
 * Checks if an error is due to an action attempted on a COMPLETED, LOCKED, or NOT_STARTED stage.
 *
 * @param {Error|object} err
 * @returns {boolean}
 */
export function isStageCompletedError(err) {
  if (!err) return false;
  const code = err?.response?.data?.code || err?.code || err?.data?.code;
  const message =
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    err?.message ||
    err?.failedReason ||
    '';

  return (
    code === 'STAGE_NOT_OPEN' ||
    /is COMPLETED.*must be (IN_PROGRESS|REOPENED)/i.test(message) ||
    /must be in_progress or reopened/i.test(message) ||
    (/is COMPLETED/i.test(message) && /reopen/i.test(message))
  );
}

/**
 * Normalizes and displays planning workflow notifications:
 * - Actions attempted on a COMPLETED/LOCKED stage -> Pale Blue notification (status: 'info')
 *   alerting the user to reopen the stage first to proceed.
 * - Stage blocked errors -> Amber warning (status: 'warning').
 * - Runtime or server errors -> Standard red error toast (status: 'error').
 *
 * @param {Function} toast - Chakra UI useToast instance
 * @param {Error|object} err - Error object or rejection payload
 * @param {string} [defaultTitle='Action Failed'] - Title when treated as general error
 * @param {object} [options] - Configuration overrides (e.g. stageName)
 * @returns {boolean} - Returns true if intercepted as a stage-state notice
 */
export function notifyPlanningError(toast, err, defaultTitle = 'Action Failed', options = {}) {
  if (!toast) return false;

  const message =
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    err?.message ||
    err?.failedReason ||
    '';

  // 1. Stage completed/locked state notice (Pale Blue info snackbar)
  if (isStageCompletedError(err)) {
    const match = message.match(/Stage\s*["']?([A-Z_]+)["']?\s*is\s*COMPLETED/i);
    const stageName = options.stageName || (match ? match[1] : '');
    const stageDesc = stageName ? `Stage "${stageName}"` : 'This planning stage';

    toast({
      title: 'Stage is Completed',
      description: `${stageDesc} is currently marked as COMPLETED. Please reopen the stage first to proceed with modifications.`,
      status: 'info',
      duration: 6000,
      isClosable: true,
    });
    return true;
  }

  // 2. Stage blocked by upstream dependencies (Warning snackbar)
  const code = err?.response?.data?.code || err?.code;
  if (code === 'STAGE_BLOCKED' || /upstream dependencies are incomplete/i.test(message)) {
    toast({
      title: 'Stage is Blocked',
      description: message || 'Please complete upstream stages before progressing here.',
      status: 'warning',
      duration: 6000,
      isClosable: true,
    });
    return true;
  }

  // 3. Regular error (Red error snackbar)
  toast({
    title: defaultTitle,
    description: message || 'An unexpected error occurred.',
    status: 'error',
    duration: 5000,
    isClosable: true,
  });
  return false;
}
