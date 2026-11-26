// src/components/planning/workspace/SubmissionBar.jsx
import {
  Box, HStack, VStack, Text, Progress, Button, Badge, Alert, AlertIcon,
  Tooltip,
} from '@chakra-ui/react';
import { formatDistanceToNow } from 'date-fns';
import { StatusChip } from '../../../../components/planning/StatusChip';
import { SUBMISSION_STATUS } from '../../../../components/planning/tokens';

/**
 * Sticky bar under the page title showing submission status + completeness.
 * Includes submit button for HOD/admin.
 */
export function SubmissionBar({
  submission,
  onSubmitClick,
  canSubmit,
  isLoading,
  cycle,
}) {
  if (!submission) return null;

  const c = submission.completeness ?? {};
  const pct = c.sections > 0 ? Math.round((c.with_pf / c.sections) * 100) : 0;
  const status = submission.status ?? 'OPEN';
  const deadline = cycle?.config?.deadline ? new Date(cycle.config.deadline) : null;
  const daysUntilDeadline = deadline ? Math.ceil((deadline - new Date()) / (1000 * 60 * 60 * 24)) : null;

  return (
    <Box
      bg="white"
      border="1px solid"
      borderColor="gray.200"
      borderRadius="xl"
      px={4}
      py={3}
      mb={4}
      boxShadow="sm"
    >
      <HStack justify="space-between" align="center" wrap="wrap" gap={3}>
        {/* Left: status + completeness */}
        <VStack align="start" spacing={1} flex={1} minW={0}>
          <HStack spacing={2} wrap="wrap">
            <StatusChip kind="submission" status={status} />
            {deadline && (
              <Badge
                colorScheme={daysUntilDeadline <= 0 ? 'red' : daysUntilDeadline <= 3 ? 'orange' : 'gray'}
                variant="outline"
                fontSize="xs"
              >
                Due {deadline.toLocaleDateString()}
              </Badge>
            )}
          </HStack>
          <HStack spacing={2} w="100%" maxW="360px">
            <Progress value={pct} colorScheme="blue" size="sm" flex={1} borderRadius="full" />
            <Text fontSize="xs" color="gray.600" whiteSpace="nowrap">
              {c.with_pf ?? 0}/{c.sections ?? 0} assigned
              {c.tbd > 0 && ` · ${c.tbd} TBD`}
              {c.missing > 0 && ` · ${c.missing} missing`}
            </Text>
          </HStack>
        </VStack>

        {/* Right: action */}
        <Box flexShrink={0}>
          {status === 'SUBMITTED' && (
            <Text fontSize="sm" color="blue.600">
              Submitted{submission.submitted_at
                ? ` ${formatDistanceToNow(new Date(submission.submitted_at), { addSuffix: true })}`
                : ''}. Editing locked until Dean responds.
            </Text>
          )}
          {status === 'APPROVED' && (
            <Text fontSize="sm" color="green.600" fontWeight="semibold">✓ Approved</Text>
          )}
          {(status === 'OPEN' || status === 'RETURNED') && (
            <Tooltip
              isDisabled={canSubmit}
              label="Fix all errors before submitting"
              hasArrow
            >
              <Button
                colorScheme="blue"
                size="sm"
                onClick={onSubmitClick}
                isDisabled={!canSubmit}
                isLoading={isLoading}
              >
                Submit for review
              </Button>
            </Tooltip>
          )}
        </Box>
      </HStack>
    </Box>
  );
}
