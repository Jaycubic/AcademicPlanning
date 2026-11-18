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
import { ShortNameBadge } from './ShortNameBadge';

function ProgramItem({ label, value }) {
  return (
    <HStack spacing={1}>
      <Text fontSize="xs" color="gray.500">{label}</Text>
      <Text fontSize="xs" fontWeight="semibold" color={value ? 'gray.800' : 'gray.400'}>
        {value || '—'}
      </Text>
    </HStack>
  );
}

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
    <Modal isOpen={isOpen} onClose={onClose} size="5xl" scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent maxW={{ base: '95vw', md: '920px', lg: '1040px' }}>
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
              <HStack spacing={5} mt={2} wrap="wrap" fontWeight="normal">
                <ProgramItem label="Major" value={data?.student_major} />
                {data?.student_secondary_major && (
                  <ProgramItem label="2nd Major" value={data.student_secondary_major} />
                )}
                <ProgramItem label="Minor" value={data?.student_minor} />
              </HStack>
            </Box>
          )}
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody py={4} px={6}>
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
                <Table size="sm" variant="simple" style={{ width: '100%', tableLayout: 'auto' }}>
                  <Thead bg="gray.50">
                    <Tr>
                      <Th fontSize="10px" whiteSpace="nowrap" width="12%">Semester</Th>
                      <Th fontSize="10px" whiteSpace="nowrap" width="12%">Code</Th>
                      <Th fontSize="10px">Title</Th>
                      <Th fontSize="10px" isNumeric whiteSpace="nowrap" width="10%">Credits</Th>
                      <Th fontSize="10px" whiteSpace="nowrap" width="10%">Short Name</Th>
                      <Th fontSize="10px" whiteSpace="nowrap" width="14%">Source</Th>
                      <Th fontSize="10px" whiteSpace="nowrap" width="12%">Status</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {data.allocatedCore?.map((c) => (
                      <Tr key={c.id}>
                        <Td fontSize="xs" whiteSpace="nowrap">{c.semester_norm || c.semester}</Td>
                        <Td fontSize="xs" fontWeight="bold" color="blue.700" whiteSpace="nowrap">{c.course_code}</Td>
                        <Td fontSize="xs">{c.course_title}</Td>
                        <Td fontSize="xs" isNumeric>{c.credits}</Td>
                        <Td fontSize="xs" whiteSpace="nowrap">
                          <ShortNameBadge value={c.short_name} />
                        </Td>
                        <Td fontSize="xs" whiteSpace="nowrap">
                          <Badge fontSize="10px">{c.source_type}</Badge>
                        </Td>
                        <Td fontSize="xs" whiteSpace="nowrap">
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
                <Table size="sm" variant="simple" style={{ width: '100%', tableLayout: 'auto' }}>
                  <Thead bg="gray.50">
                    <Tr>
                      <Th fontSize="10px" whiteSpace="nowrap" width="12%">Semester</Th>
                      <Th fontSize="10px" whiteSpace="nowrap" width="12%">Code</Th>
                      <Th fontSize="10px">Title</Th>
                      <Th fontSize="10px" isNumeric whiteSpace="nowrap" width="10%">Credits</Th>
                      <Th fontSize="10px" whiteSpace="nowrap" width="16%">Attribute</Th>
                      <Th fontSize="10px" whiteSpace="nowrap" width="10%">Short Name</Th>
                      <Th fontSize="10px" whiteSpace="nowrap" width="12%">Status</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {data.electiveOptions?.map((c) => (
                      <Tr key={c.id}>
                        <Td fontSize="xs" whiteSpace="nowrap">{c.semester_norm || c.semester}</Td>
                        <Td fontSize="xs" fontWeight="bold" whiteSpace="nowrap">{c.course_code}</Td>
                        <Td fontSize="xs">{c.course_title}</Td>
                        <Td fontSize="xs" isNumeric>{c.credits}</Td>
                        <Td fontSize="xs" whiteSpace="nowrap">{c.attribute}</Td>
                        <Td fontSize="xs" whiteSpace="nowrap">
                          <ShortNameBadge value={c.short_name} />
                        </Td>
                        <Td fontSize="xs" whiteSpace="nowrap">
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
      </ModalContent>
    </Modal>
  );
}
