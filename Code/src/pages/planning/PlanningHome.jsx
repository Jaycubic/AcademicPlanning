// src/pages/planning/PlanningHome.jsx
// Retired per REMOVE_PLANNING_HOME_CENTRALIZE_PLANNING_CONSOLE.md.
// Planning Console (/planning/console) is the single canonical entry point for academic planning.
import { Navigate, useLocation } from 'react-router-dom';

export function PlanningHome() {
  const location = useLocation();
  return <Navigate to={`/planning/console${location.search}`} replace />;
}

export default PlanningHome;
