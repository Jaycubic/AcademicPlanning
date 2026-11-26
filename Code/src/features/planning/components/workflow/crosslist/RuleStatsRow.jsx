// Code/src/components/planning/workflow/crosslist/RuleStatsRow.jsx
import React from 'react';
import { StatsRow } from '../../../../../components/planning/workflow/StatsRow';

/**
 * Statistics overview row for the Cross-Listing stage.
 * Displays: Rules active · Disabled · Added this cycle · Courses covered · Batches covered
 */
export function RuleStatsRow({ stats = {}, isLoading = false }) {
  const statItems = [
    {
      title: 'Active Rules',
      value: stats.activeCount ?? 0,
      caption: 'Enforced during allocation',
      tone: 'emerald',
    },
    {
      title: 'Disabled Rules',
      value: stats.disabledCount ?? 0,
      caption: 'Temporarily suppressed',
      tone: 'amber',
    },
    {
      title: 'Added this Cycle',
      value: stats.manualCount ?? 0,
      caption: 'Cycle-specific manual rules',
      tone: 'purple',
    },
    {
      title: 'Courses Covered',
      value: stats.coursesCovered ?? 0,
      caption: 'Distinct course codes',
      tone: 'sky',
    },
    {
      title: 'Batches Covered',
      value: stats.batchesCovered ?? 0,
      caption: 'Batches with active rules',
      tone: 'slate',
    },
  ];

  return <StatsRow stats={statItems} isLoading={isLoading} isCompact={true} />;
}
