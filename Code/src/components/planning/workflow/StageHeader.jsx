// Code/src/components/planning/workflow/StageHeader.jsx
import {
  Box,
  Flex,
  Heading,
  HStack,
  Text,
  Button,
  Icon,
} from '@chakra-ui/react';
import {
  PlayIcon,
  CheckIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { StatusChip } from '../StatusChip';
import { ExportMenu } from './ExportMenu';

/**
 * Top header of the active stage with action buttons:
 * Start, Complete, Reopen, and Export.
 */
export function StageHeader({
  stage,
  cycle,
  onStart,
  onCompleteClick,
  onReopenClick,
  canComplete = true,
  showComplete = true,
  isLoading = false,
}) {
  if (!stage) return null;

  const isCompleted = stage.status === 'COMPLETED';
  const isNotStarted = stage.status === 'NOT_STARTED';
  const isBlocked = !!stage.is_blocked;

  return (
    <Box
      bg="white"
      borderBottom="1px solid"
      borderColor="gray.200"
      px={{ base: 3, md: 4 }}
      py={2.5}
    >
      <Flex
        direction={{ base: 'column', md: 'row' }}
        justify="space-between"
        align={{ base: 'flex-start', md: 'center' }}
        gap={3}
      >
        {/* Title and metadata */}
        <Box>
          <HStack spacing={2.5} align="center" mb={0.5}>
            <Heading size="sm" color="gray.800" fontWeight="700">
              {stage.label || stage.stage_key}
            </Heading>
            <StatusChip status={stage.status} kind="stage" size="sm" />
            {stage.data_version > 0 && (
              <Text fontSize="xs" color="gray.400" fontFamily="mono">
                (version {stage.data_version})
              </Text>
            )}
          </HStack>
          <Text fontSize="11px" color="gray.500">
            {stage.owns ? `Owns: ${stage.owns}` : 'Workflow stage'}
          </Text>
        </Box>

        {/* Export stays immediately before the stage's primary action. */}
        <HStack spacing={3} wrap="wrap">
          <ExportMenu
            cycleId={cycle?.id || cycle?.cycle_id}
            stageKey={stage.stage_key}
            stageLabel={stage.label}
          />

          {/* Start stage */}
          {isNotStarted && (
            <Button
              size="sm"
              colorScheme="blue"
              leftIcon={<Icon as={PlayIcon} />}
              onClick={onStart}
              isLoading={isLoading}
              isDisabled={isBlocked}
            >
              Start Stage
            </Button>
          )}

          {/* Complete stage */}
          {showComplete && !isNotStarted && !isCompleted && (
            <Button
              size="sm"
              colorScheme="green"
              leftIcon={<Icon as={CheckIcon} />}
              onClick={onCompleteClick}
              isLoading={isLoading}
              isDisabled={isBlocked || !canComplete}
            >
              Complete Stage
            </Button>
          )}

          {/* Reopen stage */}
          {isCompleted && (
            <Button
              size="sm"
              colorScheme="purple"
              variant="outline"
              leftIcon={<Icon as={ArrowPathIcon} />}
              onClick={onReopenClick}
              isLoading={isLoading}
            >
              Reopen Stage
            </Button>
          )}
        </HStack>
      </Flex>
    </Box>
  );
}
