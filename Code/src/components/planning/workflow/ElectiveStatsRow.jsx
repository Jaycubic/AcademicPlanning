// Code/src/components/planning/workflow/ElectiveStatsRow.jsx
import React from 'react';
import { StatsRow } from './StatsRow';

/**
 * Statistics overview row for the Electives stage.
 * Displays: Electives tagged · Retained · Frozen · Dropped · Selections matched · Forced seats
 *          · Students short of credits (if configured) · Low-enrolment electives
 */
export function ElectiveStatsRow({ summary = {}, isLoading = false }) {
  const statItems = [
    {
      title: 'Electives Tagged',
      value: summary.eligible ?? 0,
      caption: 'Students marked ELIGIBLE',
      tone: 'blue',
    },
    {
      title: 'Retained',
      value: summary.retained ?? 0,
      caption: 'Active elective courses',
      tone: 'emerald',
    },
    {
      title: 'Frozen',
      value: summary.frozen ?? 0,
      caption: 'Held for review',
      tone: 'amber',
    },
    {
      title: 'Dropped',
      value: summary.dropped ?? 0,
      caption: 'Removed from plan',
      tone: 'red',
    },
    {
      title: 'Selections Matched',
      value: summary.selected ?? 0,
      caption: 'Student selections',
      tone: 'purple',
    },
    {
      title: 'Forced Seats',
      value: summary.forced ?? 0,
      caption: 'Admin-allocated',
      tone: 'orange',
    },
    {
      title: 'Short of Credits',
      value: summary.credit_shortfall ?? 0,
      caption: 'Students below minimum',
      tone: 'pink',
    },
    {
      title: 'Low Enrolment',
      value: summary.low_enrolment ?? 0,
      caption: 'Courses below threshold',
      tone: 'teal',
    },
  ];

  return <StatsRow stats={statItems} isLoading={isLoading} />;
}
