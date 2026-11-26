// Code/src/components/planning/console/OwnershipCandidates.jsx
import React from 'react';
import {
  Box,
  Text,
  Badge,
  Button,
  Stack,
  Flex,
  Icon,
  Tooltip,
} from '@chakra-ui/react';
import { CheckCircleIcon, ExclamationTriangleIcon, TrashIcon } from '@heroicons/react/24/solid';

export function OwnershipCandidates({
  row,
  onSelectCandidate,
  onRemoveOverride,
  onMapName,
  isMutating,
}) {
  const candidates = row.candidates || [];
  const isOverridden = row.method === 'MANUAL' || Boolean(row.override);

  return (
    <Box p={4} bg="gray.50" borderTop="1px solid" borderColor="gray.200" borderRadius="0 0 8px 8px">
      <Flex justify="space-between" align="center" mb={3}>
        <Box>
          <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.600">
            Ownership Candidates from Annexure ({candidates.length})
          </Text>
          <Text fontSize="xs" color="gray.500">
            The Annexure records teaching assignments across batches. Choose an owner or map unknown names.
          </Text>
        </Box>

        {isOverridden && (
          <Button
            size="xs"
            colorScheme="red"
            variant="outline"
            leftIcon={<Icon as={TrashIcon} boxSize={3} />}
            onClick={() => onRemoveOverride(row.course_code)}
            isLoading={isMutating}
          >
            Remove Override
          </Button>
        )}
      </Flex>

      {candidates.length === 0 ? (
        <Text fontSize="xs" color="gray.500" fontStyle="italic">
          No Annexure rows recorded for this course.
        </Text>
      ) : (
        <Stack spacing={2}>
          {candidates.map((cand, idx) => {
            const isSelected =
              Number(row.department_id) === Number(cand.department_id) &&
              (cand.area_id == null || Number(row.area_id) === Number(cand.area_id));

            return (
              <Box
                key={idx}
                p={3}
                bg="white"
                borderRadius="6px"
                border="1px solid"
                borderColor={isSelected ? 'blue.400' : 'gray.200'}
                boxShadow={isSelected ? '0 0 0 1px rgba(66, 153, 225, 0.6)' : 'none'}
              >
                <Flex justify="space-between" align="center" wrap="wrap" gap={2}>
                  <Box flex="1" minW="240px">
                    <Flex align="center" gap={2} mb={1}>
                      {cand.valid ? (
                        <Tooltip label="Resolves to valid Department & School in master">
                          <Icon as={CheckCircleIcon} color="green.500" boxSize={4} />
                        </Tooltip>
                      ) : (
                        <Tooltip label={cand.invalid_reason || 'Name not matched to master table'}>
                          <Icon as={ExclamationTriangleIcon} color="orange.400" boxSize={4} />
                        </Tooltip>
                      )}

                      <Text fontSize="sm" fontWeight="bold" color="gray.800">
                        {cand.department || cand.department_text || '(Unknown Department)'}
                      </Text>

                      {isSelected && (
                        <Badge colorScheme="blue" fontSize="2xs">
                          Active Selection
                        </Badge>
                      )}
                    </Flex>

                    <Flex gap={2} align="center" wrap="wrap" fontSize="xs" color="gray.600">
                      <Text>
                        <Text as="span" color="gray.400">School: </Text>
                        {cand.school || <Text as="span" color="red.500">Unmatched</Text>}
                      </Text>
                      <Text color="gray.300">•</Text>
                      <Text>
                        <Text as="span" color="gray.400">Area: </Text>
                        {cand.area || cand.area_text || '—'}
                      </Text>
                      <Text color="gray.300">•</Text>
                      <Text color="gray.500">
                        {cand.rows} Annexure rows (Batches: {(cand.batches || []).join(', ') || '—'})
                      </Text>
                    </Flex>

                    {!cand.valid && (
                      <Flex mt={2} align="center" gap={2}>
                        <Text fontSize="xs" color="orange.600" fontStyle="italic">
                          Annexure text "{cand.department_text}" has no master match.
                        </Text>
                        <Button
                          size="2xs"
                          colorScheme="teal"
                          variant="solid"
                          onClick={() =>
                            onMapName({
                              kind: 'DEPARTMENT',
                              text: cand.department_text,
                            })
                          }
                        >
                          Map this name…
                        </Button>
                      </Flex>
                    )}
                  </Box>

                  <Flex align="center" gap={2}>
                    {cand.valid && !isSelected && (
                      <Button
                        size="xs"
                        colorScheme="blue"
                        variant="ghost"
                        onClick={() => onSelectCandidate(row.course_code, cand)}
                        isLoading={isMutating}
                      >
                        Use this owner
                      </Button>
                    )}
                  </Flex>
                </Flex>
              </Box>
            );
          })}
        </Stack>
      )}
    </Box>
  );
}
