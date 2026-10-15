// Code/src/components/planning/workflow/StageGateBanner.jsx
import React from 'react';
import { Alert, AlertIcon, AlertTitle, AlertDescription, Box, HStack, Text } from '@chakra-ui/react';
import { LockClosedIcon, ExclamationTriangleIcon, CheckCircleIcon } from '@heroicons/react/24/outline';

/**
 * Renders warning/info banners indicating if a stage is blocked, stale, or completed.
 */
export function StageGateBanner({ stage, onReopenClick }) {
  if (!stage) return null;

  const { is_blocked, is_stale, status, upstream = [], completed_at, note } = stage;

  return (
    <Box mb={4}>
      {is_blocked && (
        <Alert
          status="warning"
          borderRadius="12px"
          border="1px solid"
          borderColor="orange.200"
          bg="orange.50"
          mb={3}
        >
          <Box as={LockClosedIcon} boxSize={5} color="orange.600" mr={3} flexShrink={0} />
          <Box>
            <AlertTitle fontSize="sm" fontWeight="700" color="orange.900">
              Stage Blocked
            </AlertTitle>
            <AlertDescription fontSize="xs" color="orange.800">
              This stage depends on upstream stage(s):{' '}
              <strong>{upstream.join(', ')}</strong>. Complete upstream stages before progressing here.
            </AlertDescription>
          </Box>
        </Alert>
      )}

      {is_stale && !is_blocked && (
        <Alert
          status="warning"
          borderRadius="12px"
          border="1px solid"
          borderColor="amber.300"
          bg="amber.50"
          mb={3}
        >
          <Box as={ExclamationTriangleIcon} boxSize={5} color="amber.600" mr={3} flexShrink={0} />
          <Box>
            <AlertTitle fontSize="sm" fontWeight="700" color="amber.900">
              Upstream Data Changed (Stale)
            </AlertTitle>
            <AlertDescription fontSize="xs" color="amber.800">
              One or more upstream stages have updated since this stage was last run. Review the data or re-run this stage to incorporate the latest changes.
            </AlertDescription>
          </Box>
        </Alert>
      )}

      {status === 'COMPLETED' && !is_stale && (
        <Alert
          status="success"
          borderRadius="12px"
          border="1px solid"
          borderColor="green.200"
          bg="green.50"
          mb={3}
        >
          <Box as={CheckCircleIcon} boxSize={5} color="green.600" mr={3} flexShrink={0} />
          <Box>
            <AlertTitle fontSize="sm" fontWeight="700" color="green.900">
              Stage Completed
            </AlertTitle>
            <AlertDescription fontSize="xs" color="green.800">
              This stage has been finalized and is read-only.
              {completed_at && ` Completed on ${new Date(completed_at).toLocaleDateString()}.`}
              {note && ` Note: "${note}".`}
            </AlertDescription>
          </Box>
        </Alert>
      )}
    </Box>
  );
}
