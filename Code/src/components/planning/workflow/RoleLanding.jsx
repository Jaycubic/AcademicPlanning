export const getRolePlanningRail = (scope) => {
  if (!scope) return [];

  if (scope.is_admin) {
    return ['SETUP', 'CROSSLIST', 'ALLOCATION', 'COURSE_REVIEW', 'ELECTIVES', 'CAPACITY', 'SECTIONING', 'FACULTY', 'FINAL'];
  }

  if (scope.department_id) {
    return ['FACULTY', 'FINAL'];
  }

  if (scope.school_id) {
    return ['FINAL'];
  }

  return [];
};

export function RoleLanding({ scope, stageKey, children }) {
  const allowedStages = getRolePlanningRail(scope);

  if (!allowedStages.length) {
    return null;
  }

  const visible = stageKey ? allowedStages.includes(stageKey) : allowedStages[0];

  if (children && typeof children === 'function') {
    return children({ allowedStages, visibleStage: visible });
  }

  return null;
}
