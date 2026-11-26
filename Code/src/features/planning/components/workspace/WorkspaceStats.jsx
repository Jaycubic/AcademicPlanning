// src/components/planning/workspace/WorkspaceStats.jsx
import { SimpleGrid } from '@chakra-ui/react';
import { StatTile } from '../../../../components/planning/StatTile';
import {
  BookOpenIcon, AcademicCapIcon, CheckCircleIcon, ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';

/**
 * 4 stat tiles for the Faculty Assignment workspace.
 * Data from submission completeness + a load-alerts endpoint (hidden if 404).
 */
export function WorkspaceStats({ submission, isLoading }) {
  const c = submission?.completeness ?? {};

  const pct = c.sections > 0
    ? Math.round((c.with_pf / c.sections) * 100)
    : 0;

  return (
    <SimpleGrid columns={{ base: 2, md: 4 }} spacing={3} mb={4}>
      <StatTile
        icon={BookOpenIcon}
        accent="blue"
        title="Sections"
        value={c.sections ?? 0}
        isLoading={isLoading}
      />
      <StatTile
        icon={AcademicCapIcon}
        accent="teal"
        title="Credits to teach"
        value={c.total_credits ?? 0}
        caption="Σ course credits"
        isLoading={isLoading}
      />
      <StatTile
        icon={CheckCircleIcon}
        accent="green"
        title="Assigned"
        value={`${pct}%`}
        caption={`${c.with_pf ?? 0} of ${c.sections ?? 0} have PF`}
        isLoading={isLoading}
      />
      <StatTile
        icon={ExclamationTriangleIcon}
        accent="orange"
        title="Load alerts"
        value={c.overload_count ?? 0}
        caption="Faculty over workload"
        isLoading={isLoading}
        tone={c.overload_count > 0 ? 'warning' : undefined}
      />
    </SimpleGrid>
  );
}
