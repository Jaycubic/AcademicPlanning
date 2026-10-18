// Code/src/components/planning/workflow/allocation/ConflictsDrawer.jsx
import React, { useState, useEffect, useCallback } from 'react';
import {
  Drawer,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerOverlay,
  DrawerContent,
  DrawerCloseButton,
  Button,
  VStack,
  HStack,
  Text,
  Badge,
  Box,
  Alert,
  AlertIcon,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  useToast,
  Spinner,
} from '@chakra-ui/react';
import { CheckCircleIcon } from '@heroicons/react/24/outline';
import { allocationService } from '../../../../services/planning/allocationService';

export function ConflictsDrawer({ isOpen, onClose, cycleId, onAcknowledged }) {
  const toast = useToast();
  const [conflicts, setConflicts] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [ackingId, setAckingId] = useState(null);

  const fetchConflicts = useCallback(async () => {
    if (!cycleId || !isOpen) return;
    setIsLoading(true);
    try {
      const res = await allocationService.getConflicts(cycleId);
      setConflicts(res.data?.conflicts || []);
    } catch (e) {
      toast({
        title: 'Error loading conflicts',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsLoading(false);
    }
  }, [cycleId, isOpen]);

  useEffect(() => {
    fetchConflicts();
  }, [fetchConflicts]);

  const handleAcknowledge = async (id, courseCode) => {
    setAckingId(id);
    try {
      await allocationService.acknowledgeConflict(cycleId, id);
      toast({
        title: 'Conflict Acknowledged',
        description: `Conflict for ${courseCode} acknowledged. Both courses will be retained.`,
        status: 'success',
        duration: 3000,
      });
      fetchConflicts();
      onAcknowledged?.();
    } catch (e) {
      toast({
        title: 'Error acknowledging conflict',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setAckingId(null);
    }
  };

  return (
    <Drawer isOpen={isOpen} placement="right" size="lg" onClose={onClose}>
      <DrawerOverlay />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader borderBottomWidth="1px">
          <HStack spacing={2}>
            <Text fontSize="md" fontWeight="bold">Cross-Listing Conflicts</Text>
            <Badge colorScheme="amber">{conflicts.length} Unacknowledged</Badge>
          </HStack>
        </DrawerHeader>

        <DrawerBody>
          <VStack spacing={4} align="stretch" py={3}>
            <Alert status="info" borderRadius="md" py={2}>
              <AlertIcon />
              <Text fontSize="xs">
                Negative prerequisite rules are enforced even for core courses: conflicting courses
                are never both allocated. For a retained core course, acknowledging confirms that
                course and locks it for later allocation runs.
              </Text>
            </Alert>

            {isLoading ? (
              <HStack justify="center" py={8}>
                <Spinner size="md" color="blue.500" />
                <Text fontSize="sm" color="gray.500">Loading conflicts...</Text>
              </HStack>
            ) : conflicts.length === 0 ? (
              <Box textAlign="center" py={12}>
                <CheckCircleIcon className="h-10 w-10 text-green-500 mx-auto mb-2" />
                <Text fontSize="sm" fontWeight="bold" color="gray.700">No Unacknowledged Conflicts</Text>
                <Text fontSize="xs" color="gray.500">All cross-listing conflicts are resolved or acknowledged.</Text>
              </Box>
            ) : (
              <Table size="sm" variant="simple">
                <Thead bg="gray.50">
                  <Tr>
                    <Th fontSize="10px">Student</Th>
                    <Th fontSize="10px">Batch</Th>
                    <Th fontSize="10px">Course</Th>
                    <Th fontSize="10px">Collides With</Th>
                    <Th fontSize="10px">Class</Th>
                    <Th fontSize="10px" textAlign="right">Action</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {conflicts.map((r) => (
                    <Tr key={r.id}>
                      <Td fontSize="xs">
                        <Text fontWeight="semibold">{r.student_name || r.student_id}</Text>
                        <Text fontSize="10px" color="gray.500">{r.student_id}</Text>
                      </Td>
                      <Td fontSize="xs">{r.batch}</Td>
                      <Td fontSize="xs" fontWeight="bold" color="blue.700">{r.course_code}</Td>
                      <Td fontSize="xs">
                        {(r.conflict_with || []).map((code) => (
                          <Badge key={code} colorScheme="red" mr={1} fontSize="10px">
                            {code}
                          </Badge>
                        ))}
                      </Td>
                      <Td fontSize="xs">
                        <Badge colorScheme={r.alloc_class === 'CORE' ? 'blue' : 'purple'} fontSize="10px">
                          {r.alloc_class}
                        </Badge>
                      </Td>
                      <Td textAlign="right">
                        {r.status === 'BLOCKED_NEGATIVE' ? (
                          <Badge colorScheme="red" fontSize="10px">Blocked by rule</Badge>
                        ) : r.alloc_class === 'CORE' && !r.conflict_ack ? (
                          <Button
                            size="xs"
                            colorScheme="green"
                            isLoading={ackingId === r.id}
                            onClick={() => handleAcknowledge(r.id, r.course_code)}
                          >
                            Acknowledge
                          </Button>
                        ) : r.conflict_ack ? (
                          <Badge colorScheme="green" fontSize="10px">Acknowledged</Badge>
                        ) : (
                          <Badge colorScheme="purple" fontSize="10px">Choice required</Badge>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            )}
          </VStack>
        </DrawerBody>

        <DrawerFooter borderTopWidth="1px">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
