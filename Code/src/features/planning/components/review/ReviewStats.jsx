// src/components/planning/review/ReviewStats.jsx
import { SimpleGrid, HStack, Text } from '@chakra-ui/react';
import { StatTile } from '../../../../components/planning/StatTile';
import {
  BuildingOffice2Icon, ClockIcon, ArrowUturnLeftIcon, CheckCircleIcon, MinusCircleIcon,
} from '@heroicons/react/24/outline';

/**
 * 5 stat tiles for the Dean Review page.
 */
export function ReviewStats({ counts = {}, isLoading }) {
  return (
    <SimpleGrid columns={{ base: 2, md: 5 }} spacing={3} mb={4}>
      <StatTile
        icon={BuildingOffice2Icon}
        accent="blue"
        title="Departments"
        value={counts.total ?? 0}
        isLoading={isLoading}
      />
      <StatTile
        icon={ClockIcon}
        accent="blue"
        title="Awaiting review"
        value={counts.submitted ?? 0}
        isLoading={isLoading}
        tone={counts.submitted > 0 ? 'info' : undefined}
      />
      <StatTile
        icon={ArrowUturnLeftIcon}
        accent="red"
        title="Returned"
        value={counts.returned ?? 0}
        isLoading={isLoading}
        tone={counts.returned > 0 ? 'warning' : undefined}
      />
      <StatTile
        icon={CheckCircleIcon}
        accent="green"
        title="Approved"
        value={counts.approved ?? 0}
        isLoading={isLoading}
      />
      <StatTile
        icon={MinusCircleIcon}
        accent="gray"
        title="Not started"
        value={counts.open ?? 0}
        isLoading={isLoading}
      />
    </SimpleGrid>
  );
}
