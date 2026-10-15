// Code/src/components/planning/workflow/StageRail.jsx
import React from 'react';
import {
  Box,
  VStack,
  HStack,
  Text,
  Badge,
  Tooltip,
  Icon,
} from '@chakra-ui/react';
import {
  LockClosedIcon,
  ExclamationTriangleIcon,
  CheckCircleIcon,
} from '@heroicons/react/24/outline';
import { StatusChip } from '../StatusChip.jsx';

/**
 * Vertical Stepper rail for the 9 workflow stages.
 * Shows status chip, lock icon for blocked stages, and ⚠ for stale stages.
 */
export function StageRail({
  stages = [],
  activeStageKey,
  onSelectStage,
}) {
  return (
    <Box
      w={{ base: '100%', md: '280px' }}
      flexShrink={0}
      bg="white"
      borderRight={{ base: 'none', md: '1px solid' }}
      borderBottom={{ base: '1px solid', md: 'none' }}
      borderColor="gray.200"
      p={4}
      minH={{ md: 'calc(100vh - 120px)' }}
    >
      <Text
        fontSize="xs"
        fontWeight="700"
        textTransform="uppercase"
        letterSpacing="wider"
        color="gray.400"
        mb={3}
        px={2}
      >
        Workflow Stages
      </Text>

      <VStack align="stretch" spacing={2}>
        {stages.map((stage, idx) => {
          const isActive = stage.stage_key === activeStageKey;
          const isBlocked = !!stage.is_blocked;
          const isStale = !!stage.is_stale;
          const isCompleted = stage.status === 'COMPLETED';

          return (
            <Box
              key={stage.stage_key}
              onClick={() => onSelectStage(stage.stage_key)}
              as="button"
              textAlign="left"
              w="100%"
              p={3}
              borderRadius="12px"
              bg={isActive ? 'blue.50' : 'transparent'}
              border="1px solid"
              borderColor={isActive ? 'blue.200' : 'transparent'}
              _hover={{
                bg: isActive ? 'blue.50' : 'gray.50',
                borderColor: isActive ? 'blue.300' : 'gray.200',
              }}
              transition="all 0.15s ease-in-out"
              position="relative"
              cursor="pointer"
              opacity={isBlocked && !isActive ? 0.65 : 1}
            >
              <HStack justify="space-between" align="center" mb={1}>
                <HStack spacing={2} align="center">
                  <Text
                    fontSize="xs"
                    fontWeight="700"
                    color={isActive ? 'blue.700' : 'gray.500'}
                  >
                    {idx + 1}.
                  </Text>
                  <Text
                    fontSize="sm"
                    fontWeight={isActive ? '700' : '600'}
                    color={isActive ? 'blue.800' : 'gray.800'}
                    noOfLines={1}
                  >
                    {stage.label || stage.stage_key}
                  </Text>
                </HStack>

                <HStack spacing={1}>
                  {isStale && (
                    <Tooltip label="Upstream data changed (Stale)" placement="top">
                      <span>
                        <Icon as={ExclamationTriangleIcon} boxSize={4} color="amber.500" />
                      </span>
                    </Tooltip>
                  )}
                  {isBlocked && (
                    <Tooltip label={`Blocked by upstream: ${(stage.upstream || []).join(', ')}`} placement="top">
                      <span>
                        <Icon as={LockClosedIcon} boxSize={4} color="gray.400" />
                      </span>
                    </Tooltip>
                  )}
                  {isCompleted && !isStale && (
                    <Icon as={CheckCircleIcon} boxSize={4} color="green.500" />
                  )}
                </HStack>
              </HStack>

              <HStack justify="space-between" align="center" mt={1}>
                <StatusChip status={stage.status} kind="stage" size="sm" />
                {stage.data_version > 0 && (
                  <Text fontSize="10px" color="gray.400" fontFamily="mono">
                    v{stage.data_version}
                  </Text>
                )}
              </HStack>
            </Box>
          );
        })}
      </VStack>
    </Box>
  );
}
