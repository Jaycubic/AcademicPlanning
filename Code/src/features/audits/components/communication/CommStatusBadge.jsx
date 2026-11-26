// components/communication/CommStatusBadge.jsx
import React from 'react';
import { HStack, Badge, Tooltip, Text } from '@chakra-ui/react';

const TYPE_COLOR = { AW: 'orange', AP: 'red', LOA: 'blue' };

export default function CommStatusBadge({ history }) {
  if (!history || Object.keys(history).length === 0) {
    return (
      <Text fontSize="11px" color="#9CA3AF" fontStyle="italic">No contact</Text>
    );
  }
  return (
    <HStack spacing={1} flexWrap="wrap">
      {Object.entries(history).map(([code, info]) => (
        <Tooltip key={code} label={`${info.label || code}: ${info.count} email(s)`} hasArrow fontSize="xs">
          <Badge
            colorScheme={TYPE_COLOR[code] || 'gray'}
            variant="solid"
            fontSize="10px"
            borderRadius="4px"
            px="5px"
            py="1px"
            letterSpacing="0.02em"
          >
            {code} ×{info.count}
          </Badge>
        </Tooltip>
      ))}
    </HStack>
  );
}
