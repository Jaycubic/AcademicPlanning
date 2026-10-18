// Code/src/components/planning/workflow/StageGateBanner.jsx
import React from 'react';
import { Alert, AlertIcon, AlertTitle, AlertDescription, Box, HStack, Text } from '@chakra-ui/react';
import { LockClosedIcon, ExclamationTriangleIcon, CheckCircleIcon } from '@heroicons/react/24/outline';

/**
 * Renders warning/info banners indicating if a stage is blocked, stale, or completed.
 */
export function StageGateBanner({ stage, onReopenClick }) {
  if (!stage) return null;

  const { is_blocked, is_stale, status, upstream = [] } = stage;

  if (!is_blocked && !is_stale) return null;

  return (
    <Box mb={2}>
      {is_blocked && (
        <Alert
          status="error"
          borderRadius="md"
          border="1px solid"
          borderColor="red.200"
          bg="red.50"
          py={1.5}
          px={3}
          fontSize="xs"
        >
          <Box as={LockClosedIcon} boxSize={4} color="red.600" mr={2} flexShrink={0} />
          <Text color="red.900" fontWeight="600" mr={1.5}>Stage Blocked:</Text>
          <Text color="red.800">
            Depends on upstream stage(s): <strong>{upstream.join(', ')}</strong>. Complete upstream stages before progressing here.
          </Text>
        </Alert>
      )}

      {is_stale && !is_blocked && (
        <Alert
          status="warning"
          borderRadius="md"
          border="1px solid"
          borderColor="amber.300"
          bg="amber.50"
          py={1.5}
          px={3}
          fontSize="xs"
        >
          <Box as={ExclamationTriangleIcon} boxSize={4} color="amber.600" mr={2} flexShrink={0} />
          <Text color="amber.900" fontWeight="600" mr={1.5}>Upstream Data Changed (Stale):</Text>
          <Text color="amber.800">
            One or more upstream stages have updated since this stage was last run. Review the data or re-run this stage.
          </Text>
        </Alert>
      )}
    </Box>
  );
}
