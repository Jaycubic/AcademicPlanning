// src/components/planning/guide/InfoTip.jsx
import React from 'react';
import { Tooltip, Box } from '@chakra-ui/react';
import { InformationCircleIcon } from '@heroicons/react/24/outline';
import { TOOLTIPS } from '../../../utils/planning/helpContent';

export function InfoTip({ label, tooltipKey, maxW = '260px', children }) {
  const content = label || (tooltipKey ? TOOLTIPS[tooltipKey] : '');
  if (!content) return children || null;

  return (
    <Tooltip label={content} maxW={maxW} hasArrow placement="top" fontSize="xs" borderRadius="8px" p={2}>
      <Box as="span" display="inline-flex" alignItems="center" cursor="help" verticalAlign="middle" ml={1}>
        {children || <InformationCircleIcon className="h-4 w-4 text-gray-400 hover:text-gray-600 inline" />}
      </Box>
    </Tooltip>
  );
}
