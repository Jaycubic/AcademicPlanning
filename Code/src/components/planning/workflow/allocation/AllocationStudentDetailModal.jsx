// Code/src/components/planning/workflow/allocation/AllocationStudentDetailModal.jsx
import React, { useState, useEffect } from 'react';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
  Button,
  VStack,
  HStack,
  Text,
  Badge,
  Box,
  Divider,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Spinner,
  Alert,
  AlertIcon,
} from '@chakra-ui/react';
import { allocationService } from '../../../../services/planning/allocationService';

export function AllocationStudentDetailModal({
  isOpen,
  onClose,
  cycleId,
  studentId,
}) {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!cycleId || !studentId || !isOpen) return;
    setIsLoading(true);
    allocationService
      .getStudentAllocations(cycleId, studentId)
      .then((res) => setData(res.data))
      .catch((err) => console.error(err))
      .finally(() => setIsLoading(false));
  }, [cycleId, studentId, isOpen]);

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader borderBottomWidth="1px">
          {isLoading ? (
            <Text fontSize="md">Loading Student Details...</Text>
          ) : (
            <Box>
              <HStack spacing={3}>
                <Text fontSize="md" fontWeight="bold">
                  {data?.student_name || studentId}
                </Text>
                <Badge colorScheme="blue">{data?.batch}</Badge>
                <Text fontSize="xs" color="gray.500">ID: {studentId}</Text>
              </HStack>
            </Box>
          )}
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody py={4}>
          {isLoading ? (
            <HStack justify="center" py={12}>
              <Spinner size="lg" color="blue.500" />
            </HStack>
          ) : !data ? (
            <Alert status="error" borderRadius="md">
              <AlertIcon />
              <Text fontSize="sm">Unable to load allocations for {studentId}</Text>
            </Alert>
          ) : (
            <VStack spacing={6} align="stretch">
              {/* Conflicts Banner */}
              {data.conflicts?.length > 0 && (
                <Alert status="warning" borderRadius="md" py={2}>
                  <AlertIcon />
                  <Box fontSize="xs">
                    <Text fontWeight="bold">Cross-Listing Conflicts Detected ({data.conflicts.length})</Text>
                    {data.conflicts.map((c) => (
                      <Text key={c.id}>
                        • {c.course_code} collides with {c.conflict_with?.join(', ')} ({c.alloc_class})
                      </Text>
                    ))}
                  </Box>
                </Alert>
              )}

              {/* Section 1: Allocated Core */}
              <Box>
                <HStack justify="space-between" mb={2}>
                  <Text fontSize="sm" fontWeight="bold" color="blue.800">
                    Allocated Core Courses ({data.allocatedCore?.length || 0})
                  </Text>
                  <Badge colorScheme="green">Counted in Headcount</Badge>
                </HStack>
                <Table size="sm" variant="simple">
                  <Thead bg="gray.50">
                    <Tr>
                      <Th fontSize="10px">Semester</Th>
                      <Th fontSize="10px">Code</Th>
                      <Th fontSize="10px">Title</Th>
                      <Th fontSize="10px">Credits</Th>
                      <Th fontSize="10px">Source</Th>
                      <Th fontSize="10px">Status</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {data.allocatedCore?.map((c) => (
                      <Tr key={c.id}>
                        <Td fontSize="xs">{c.semester_norm || c.semester}</Td>
                        <Td fontSize="xs" fontWeight="bold" color="blue.700">{c.course_code}</Td>
                        <Td fontSize="xs">{c.course_title}</Td>
                        <Td fontSize="xs">{c.credits}</Td>
                        <Td fontSize="xs">
                          <Badge fontSize="10px">{c.source_type}</Badge>
                        </Td>
                        <Td fontSize="xs">
                          <Badge colorScheme="green" fontSize="10px">{c.status}</Badge>
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </Box>

              <Divider />

              {/* Section 2: Elective Options (Tagged) */}
              <Box>
                <HStack justify="space-between" mb={2}>
                  <Text fontSize="sm" fontWeight="bold" color="purple.800">
                    Elective Options Tagged ({data.electiveOptions?.length || 0})
                  </Text>
                  <Badge colorScheme="purple">Eligible / Options</Badge>
                </HStack>
                <Table size="sm" variant="simple">
                  <Thead bg="gray.50">
                    <Tr>
                      <Th fontSize="10px">Semester</Th>
                      <Th fontSize="10px">Code</Th>
                      <Th fontSize="10px">Title</Th>
                      <Th fontSize="10px">Credits</Th>
                      <Th fontSize="10px">Attribute</Th>
                      <Th fontSize="10px">Status</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {data.electiveOptions?.map((c) => (
                      <Tr key={c.id}>
                        <Td fontSize="xs">{c.semester_norm || c.semester}</Td>
                        <Td fontSize="xs" fontWeight="bold">{c.course_code}</Td>
                        <Td fontSize="xs">{c.course_title}</Td>
                        <Td fontSize="xs">{c.credits}</Td>
                        <Td fontSize="xs">{c.attribute}</Td>
                        <Td fontSize="xs">
                          <Badge
                            colorScheme={
                              c.status === 'ELIGIBLE'
                                ? 'purple'
                                : c.status === 'BLOCKED_NEGATIVE'
                                ? 'red'
                                : 'gray'
                            }
                            fontSize="10px"
                          >
                            {c.status}
                          </Badge>
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </Box>
            </VStack>
          )}
        </ModalBody>

        <ModalFooter borderTopWidth="1px">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </ModalFooter>
      </DrawerContent>
    </Modal>
  );
}
