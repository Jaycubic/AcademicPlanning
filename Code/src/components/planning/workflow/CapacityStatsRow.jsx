// Code/src/components/planning/workflow/CapacityStatsRow.jsx
import React from 'react';
import { HStack, Text, useColorModeValue } from '@chakra-ui/react';
import { StatsRow } from './StatsRow';

export function CapacityStatsRow({ data = {} }) {
  const {
    total_courses = 0,
    active_courses = 0,
    reconciled_courses = 0,
    unreconciled_courses = 0,
    expected_sections = 0,
    courses_needing_many_sections = 0,
    drifted_courses = 0,
    total_headcount = 0,
  } = data;

  const stats = [
    {
      label: 'Active Courses',
      value: active_courses,
      total: total_courses,
      color: 'blue',
    },
    {
      label: 'Reconciled',
      value: reconciled_courses,
      total: active_courses,
      color: 'green',
    },
    {
      label: 'Expected Sections',
      value: expected_sections,
      color: 'purple',
    },
    {
      label: 'Need >3 Sections',
      value: courses_needing_many_sections,
      color: 'orange',
    },
    {
      label: 'Drifted',
      value: drifted_courses,
      color: 'red',
    },
    {
      label: 'Total Headcount',
      value: total_headcount,
      color: 'gray',
    },
  ];

  return <StatsRow stats={stats} />;
}
