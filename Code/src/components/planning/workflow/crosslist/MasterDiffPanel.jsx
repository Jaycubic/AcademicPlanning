// Code/src/components/planning/workflow/crosslist/MasterDiffPanel.jsx
import React, { useState } from 'react';
import {
  Box,
  Heading,
  Text,
  VStack,
  HStack,
  Button,
  Badge,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Alert,
  AlertIcon,
  Collapse,
  useToast,
  Divider,
} from '@chakra-ui/react';
import { crossListService } from '../../../../services/planning/crossListService';

export function MasterDiffPanel({
  diff = null,
  cycleId,
  isOpen,
  onClose,
  onApplied,
}) {
  const toast = useToast();
  const [processingId, setProcessingId] = useState(null);

  if (!diff) return null;

  const { added = [], changed = [], removedInMaster = [] } = diff;
  const totalCount = added.length + changed.length + removedInMaster.length;

  const handleAcceptAdded = async (item, idx) => {
    setProcessingId(`added-${idx}`);
    try {
      await crossListService.createRule(cycleId, {
        batch: item.batch,
        major: item.major,
        minor: item.minor,
        course_code: item.course_code,
        conflict_codes: item.conflict_codes,
        note: 'Imported from Master Sheet update',
      });
      toast({
        title: 'Rule added to cycle',
        description: `${item.course_code} (${item.batch}) added`,
        status: 'success',
        duration: 3000,
      });
      onApplied?.();
    } catch (e) {
      toast({
        title: 'Error applying rule',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleAcceptChanged = async (item, idx) => {
    setProcessingId(`changed-${idx}`);
    try {
      await crossListService.updateRule(cycleId, item.id, {
        conflict_codes: item.new_conflict_codes,
        note: 'Updated from Master Sheet conflicts',
      });
      toast({
        title: 'Rule updated in cycle',
        description: `${item.course_code} conflicts updated`,
        status: 'success',
        duration: 3000,
      });
      onApplied?.();
    } catch (e) {
      toast({
        title: 'Error updating rule',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleRemoveInCycle = async (item, idx) => {
    setProcessingId(`removed-${idx}`);
    try {
      await crossListService.updateRule(cycleId, item.id, {
        status: 'REMOVED',
        note: 'Removed in Master Sheet',
      });
      toast({
        title: 'Rule removed from cycle',
        description: `${item.course_code} marked as REMOVED`,
        status: 'info',
        duration: 3000,
      });
      onApplied?.();
    } catch (e) {
      toast({
        title: 'Error updating status',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <Collapse in={isOpen} animateOpacity>
      <Box
        p={4}
        mb={6}
        bg="white"
        border="1px solid"
        borderColor="blue.200"
        borderRadius="md"
        boxShadow="sm"
      >
        <HStack justify="space-between" mb={3}>
          <HStack spacing={2}>
            <Heading size="xs" textTransform="uppercase" color="blue.700">
              Master Sheet Updates Review ({totalCount} changes)
            </Heading>
            <Badge colorScheme="blue">{totalCount} pending</Badge>
          </HStack>
          <Button size="xs" variant="ghost" onClick={onClose}>
            Close Review Panel
          </Button>
        </HStack>

        <Text fontSize="xs" color="gray.600" mb={4}>
          Review changes pulled from the master sheet. You can accept each update individually to
          sync your cycle rules with master, or leave cycle-specific overrides untouched.
        </Text>

        {totalCount === 0 ? (
          <Alert status="success" borderRadius="md" py={2}>
            <AlertIcon />
            <Text fontSize="xs">
              Cycle rules are completely in sync with the Master sheet! No changes detected.
            </Text>
          </Alert>
        ) : (
          <VStack align="stretch" spacing={4}>
            {/* Added Section */}
            {added.length > 0 && (
              <Box>
                <Text fontSize="xs" fontWeight="bold" color="green.700" mb={2}>
                  New in Master ({added.length})
                </Text>
                <Table size="sm" variant="simple">
                  <Thead bg="gray.50">
                    <Tr>
                      <Th fontSize="10px">Batch</Th>
                      <Th fontSize="10px">Scope</Th>
                      <Th fontSize="10px">Course</Th>
                      <Th fontSize="10px">Master Conflicts</Th>
                      <Th fontSize="10px" textAlign="right">Action</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {added.map((item, idx) => (
                      <Tr key={idx}>
                        <Td fontSize="xs" fontWeight="semibold">{item.batch}</Td>
                        <Td fontSize="xs">{item.major || 'Batch-wide'}</Td>
                        <Td fontSize="xs" fontWeight="bold" color="blue.600">{item.course_code}</Td>
                        <Td fontSize="xs">
                          {item.conflict_codes?.map(c => (
                            <Badge key={c} mr={1} fontSize="10px" colorScheme="purple">{c}</Badge>
                          ))}
                        </Td>
                        <Td textAlign="right">
                          <Button
                            size="xs"
                            colorScheme="green"
                            isLoading={processingId === `added-${idx}`}
                            onClick={() => handleAcceptAdded(item, idx)}
                          >
                            Accept
                          </Button>
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </Box>
            )}

            {/* Changed Section */}
            {changed.length > 0 && (
              <Box>
                <Text fontSize="xs" fontWeight="bold" color="orange.700" mb={2}>
                  Changed Conflicts ({changed.length})
                </Text>
                <Table size="sm" variant="simple">
                  <Thead bg="gray.50">
                    <Tr>
                      <Th fontSize="10px">Batch</Th>
                      <Th fontSize="10px">Course</Th>
                      <Th fontSize="10px">Cycle Conflicts</Th>
                      <Th fontSize="10px">Master Conflicts</Th>
                      <Th fontSize="10px" textAlign="right">Action</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {changed.map((item, idx) => (
                      <Tr key={idx}>
                        <Td fontSize="xs" fontWeight="semibold">{item.batch}</Td>
                        <Td fontSize="xs" fontWeight="bold">{item.course_code}</Td>
                        <Td fontSize="xs">
                          {item.old_conflict_codes?.map(c => (
                            <Badge key={c} mr={1} fontSize="10px" colorScheme="gray">{c}</Badge>
                          ))}
                        </Td>
                        <Td fontSize="xs">
                          {item.new_conflict_codes?.map(c => (
                            <Badge key={c} mr={1} fontSize="10px" colorScheme="purple">{c}</Badge>
                          ))}
                        </Td>
                        <Td textAlign="right">
                          <Button
                            size="xs"
                            colorScheme="orange"
                            isLoading={processingId === `changed-${idx}`}
                            onClick={() => handleAcceptChanged(item, idx)}
                          >
                            Update
                          </Button>
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </Box>
            )}

            {/* Removed in Master Section */}
            {removedInMaster.length > 0 && (
              <Box>
                <Text fontSize="xs" fontWeight="bold" color="red.700" mb={2}>
                  Missing from Master ({removedInMaster.length})
                </Text>
                <Table size="sm" variant="simple">
                  <Thead bg="gray.50">
                    <Tr>
                      <Th fontSize="10px">Batch</Th>
                      <Th fontSize="10px">Course</Th>
                      <Th fontSize="10px">Current Conflicts</Th>
                      <Th fontSize="10px" textAlign="right">Action</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {removedInMaster.map((item, idx) => (
                      <Tr key={idx}>
                        <Td fontSize="xs">{item.batch}</Td>
                        <Td fontSize="xs" fontWeight="bold">{item.course_code}</Td>
                        <Td fontSize="xs">
                          {item.conflict_codes?.map(c => (
                            <Badge key={c} mr={1} fontSize="10px" colorScheme="gray">{c}</Badge>
                          ))}
                        </Td>
                        <Td textAlign="right">
                          <Button
                            size="xs"
                            variant="outline"
                            colorScheme="red"
                            isLoading={processingId === `removed-${idx}`}
                            onClick={() => handleRemoveInCycle(item, idx)}
                          >
                            Remove
                          </Button>
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </Box>
            )}
          </VStack>
        )}
      </Box>
    </Collapse>
  );
}
