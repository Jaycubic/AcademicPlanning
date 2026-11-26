// Code/src/components/planning/workflow/allocation/ShortNameBadge.jsx
import React from 'react';
import { Badge, Text, Tooltip } from '@chakra-ui/react';

// Annexure short names: major/minor x core/elective. Any other Annexure code is shown as-is in gray.
export const SHORT_NAME_META = {
  MjCo: { label: 'Major Core', color: 'green' },
  MjEl: { label: 'Major Elective', color: 'teal' },
  MnCo: { label: 'Minor Core', color: 'purple' },
  MnEl: { label: 'Minor Elective', color: 'pink' },
};

export function ShortNameBadge({ value }) {
  if (!value) return <Text fontSize="xs" color="gray.400">—</Text>;
  const meta = SHORT_NAME_META[value];
  return (
    <Tooltip label={meta?.label || value} hasArrow>
      <Badge fontSize="10px" colorScheme={meta?.color || 'gray'}>
        {value}
      </Badge>
    </Tooltip>
  );
}

export default ShortNameBadge;
