// Code/src/components/planning/workflow/ReviewStatsRow.jsx
import React, { useState } from 'react';
import { Flex, Box, Input, Text, IconButton } from '@chakra-ui/react';
import { PencilIcon, CheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { StatsRow } from './StatsRow';

/**
 * Statistics overview row for the Course Review stage.
 * Displays: Active courses · Dropped · Frozen · Total students · Core rows · Elective tags
 *          · Courses over N (editable) · Courses under M (editable)
 */
export function ReviewStatsRow({ summary = {}, isLoading = false }) {
  const [overThreshold, setOverThreshold] = useState(80);
  const [underThreshold, setUnderThreshold] = useState(10);
  const [editingOver, setEditingOver] = useState(false);
  const [editingUnder, setEditingUnder] = useState(false);
  const [tempOver, setTempOver] = useState(80);
  const [tempUnder, setTempUnder] = useState(10);

  const handleSaveOver = () => {
    setOverThreshold(tempOver);
    setEditingOver(false);
  };

  const handleCancelOver = () => {
    setTempOver(overThreshold);
    setEditingOver(false);
  };

  const handleSaveUnder = () => {
    setUnderThreshold(tempUnder);
    setEditingUnder(false);
  };

  const handleCancelUnder = () => {
    setTempUnder(underThreshold);
    setEditingUnder(false);
  };

  const statItems = [
    {
      title: 'Active Courses',
      value: summary.active_courses ?? 0,
      caption: 'Currently offered',
      tone: 'emerald',
    },
    {
      title: 'Dropped',
      value: summary.dropped_courses ?? 0,
      caption: 'Removed from plan',
      tone: 'red',
    },
    {
      title: 'Frozen',
      value: summary.frozen_courses ?? 0,
      caption: 'Held for review',
      tone: 'amber',
    },
    {
      title: 'Total Students',
      value: summary.total_students ?? 0,
      caption: 'Distinct across active courses',
      tone: 'sky',
    },
    {
      title: 'Core Rows',
      value: summary.core_rows ?? 0,
      caption: 'Mandatory allocations',
      tone: 'purple',
    },
    {
      title: 'Elective Tags',
      value: summary.elective_tags ?? 0,
      caption: 'Eligible student tags',
      tone: 'pink',
    },
    {
      title: (
        <Flex align="center" gap={1}>
          <span>Courses Over</span>
          {editingOver ? (
            <Flex align="center" gap={1}>
              <Input
                size="xs"
                width="50px"
                value={tempOver}
                onChange={(e) => setTempOver(parseInt(e.target.value, 10) || 0)}
                onBlur={handleSaveOver}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveOver();
                  if (e.key === 'Escape') handleCancelOver();
                }}
                autoFocus
              />
              <IconButton
                size="xs"
                icon={<CheckIcon className="h-3 w-3" />}
                onClick={handleSaveOver}
                aria-label="Save"
              />
              <IconButton
                size="xs"
                icon={<XMarkIcon className="h-3 w-3" />}
                onClick={handleCancelOver}
                aria-label="Cancel"
              />
            </Flex>
          ) : (
            <Flex align="center" gap={1}>
              <Text fontWeight="bold">{overThreshold}</Text>
              <IconButton
                size="xs"
                variant="ghost"
                icon={<PencilIcon className="h-3 w-3" />}
                onClick={() => setEditingOver(true)}
                aria-label="Edit threshold"
              />
            </Flex>
          )}
        </Flex>
      ),
      value: summary.courses_over_80 ?? 0,
      caption: `Students > ${overThreshold}`,
      tone: 'orange',
      key: 'courses-over',
    },
    {
      title: (
        <Flex align="center" gap={1}>
          <span>Courses Under</span>
          {editingUnder ? (
            <Flex align="center" gap={1}>
              <Input
                size="xs"
                width="50px"
                value={tempUnder}
                onChange={(e) => setTempUnder(parseInt(e.target.value, 10) || 0)}
                onBlur={handleSaveUnder}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveUnder();
                  if (e.key === 'Escape') handleCancelUnder();
                }}
                autoFocus
              />
              <IconButton
                size="xs"
                icon={<CheckIcon className="h-3 w-3" />}
                onClick={handleSaveUnder}
                aria-label="Save"
              />
              <IconButton
                size="xs"
                icon={<XMarkIcon className="h-3 w-3" />}
                onClick={handleCancelUnder}
                aria-label="Cancel"
              />
            </Flex>
          ) : (
            <Flex align="center" gap={1}>
              <Text fontWeight="bold">{underThreshold}</Text>
              <IconButton
                size="xs"
                variant="ghost"
                icon={<PencilIcon className="h-3 w-3" />}
                onClick={() => setEditingUnder(true)}
                aria-label="Edit threshold"
              />
            </Flex>
          )}
        </Flex>
      ),
      value: summary.courses_under_10 ?? 0,
      caption: `Students < ${underThreshold}`,
      tone: 'teal',
      key: 'courses-under',
    },
  ];

  return <StatsRow stats={statItems} isLoading={isLoading} />;
}
