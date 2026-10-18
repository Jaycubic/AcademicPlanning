// Code/src/components/planning/workflow/StatsRow.jsx
import React from 'react';
import { SimpleGrid, Box } from '@chakra-ui/react';
import { StatTile } from '../StatTile';

/**
 * Standard statistics row for stages.
 * Wraps StatTile and accepts an array of stat objects:
 * [{ title, value, caption, tone, icon, accent, isLoading }]
 */
export function StatsRow({ stats = [], isLoading = false, columns, mb, isCompact = false }) {
  if (!stats || stats.length === 0) return null;

  // Responsive grid columns based on item count
  const cols = columns || {
    base: 1,
    sm: 2,
    md: Math.min(stats.length, 3),
    lg: Math.min(stats.length, 5),
  };

  const resolvedMb = mb !== undefined ? mb : (isCompact ? 3 : 6);

  return (
    <SimpleGrid columns={cols} spacing={isCompact ? 2.5 : 4} mb={resolvedMb}>
      {stats.map((stat, idx) => (
        <StatTile
          key={stat.key || stat.title || idx}
          title={stat.title}
          value={stat.value}
          caption={stat.caption}
          tone={stat.tone}
          icon={stat.icon}
          accent={stat.accent}
          isLoading={stat.isLoading ?? isLoading}
          isCompact={isCompact}
        />
      ))}
    </SimpleGrid>
  );
}
