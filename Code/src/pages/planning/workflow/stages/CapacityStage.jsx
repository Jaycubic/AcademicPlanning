// Code/src/pages/planning/workflow/stages/CapacityStage.jsx
import React, { useState, useEffect } from 'react';
import {
  Box,
  VStack,
  HStack,
  Heading,
  Text,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Input,
  Checkbox,
  Badge,
  Button,
  Spinner,
  useToast,
  Select,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalFooter,
  ModalBody,
  ModalCloseButton,
  Alert,
  AlertIcon,
  useDisclosure,
} from '@chakra-ui/react';

import { capacityService } from '../../../../services/planning/capacityService';
import { CapacityStatsRow } from '../../../../components/planning/workflow/CapacityStatsRow';
import { StatusChip } from '../../../../components/planning/StatusChip';

export function CapacityStage({ cycleId, stage, canComplete, onComplete, onDataMutated }) {
  const toast = useToast();
  const { isOpen: isFreezeConfirmOpen, onOpen: onFreezeConfirmOpen, onClose: onFreezeConfirmClose } = useDisclosure();

  const [courses, setCourses] = useState([]);
  const [summary, setSummary] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [isFreezing, setIsFreezing] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());

  // Filters
  const [filterBatch, setFilterBatch] = useState('');
  const [filterDepartment, setFilterDepartment] = useState('');
  const [filterArea, setFilterArea] = useState('');
  const [filterUnreconciledOnly, setFilterUnreconciledOnly] = useState(false);
  const [filterOverCapacity, setFilterOverCapacity] = useState(false);

  const fetchCourses = async () => {
    setIsLoading(true);
    try {
      const query = {
        batch: filterBatch || undefined,
        department: filterDepartment || undefined,
        area: filterArea || undefined,
        unreconciledOnly: filterUnreconciledOnly ? 'true' : undefined,
        overCapacity: filterOverCapacity ? 'true' : undefined,
      };
      const res = await capacityService.getCourses(cycleId, query);
      setCourses(res.data.data);
    } catch (e) {
      toast({
        title: 'Failed to load courses',
        description: e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const fetchSummary = async () => {
    try {
      const res = await capacityService.getSummary(cycleId);
      setSummary(res.data);
    } catch (e) {
      console.error('Failed to load summary:', e);
    }
  };

  useEffect(() => {
    fetchCourses();
    fetchSummary();
  }, [cycleId, filterBatch, filterDepartment, filterArea, filterUnreconciledOnly, filterOverCapacity]);

  const handleCapacityChange = async (course, newCapacity) => {
    try {
      await capacityService.setCapacity(cycleId, {
        policies: [{
          batch: course.batch,
          course_code: course.course_code,
          area: course.area,
          capacity: parseInt(newCapacity, 10),
          min_tail_ratio: course.min_tail_ratio,
        }],
      });
      toast({
        title: 'Capacity updated',
        status: 'success',
        duration: 2000,
      });
      fetchCourses();
      onDataMutated?.();
    } catch (e) {
      toast({
        title: 'Failed to update capacity',
        description: e.message,
        status: 'error',
        duration: 4000,
      });
    }
  };

  const handleReconcile = async (course) => {
    try {
      await capacityService.reconcile(cycleId, {
        batch: course.batch,
        semester_norm: course.semester_norm,
        course_code: course.course_code,
        note: 'Reconciled from Capacity stage',
      });
      toast({
        title: 'Course reconciled',
        status: 'success',
        duration: 2000,
      });
      fetchCourses();
      fetchSummary();
      onDataMutated?.();
    } catch (e) {
      toast({
        title: 'Failed to reconcile',
        description: e.message,
        status: 'error',
        duration: 4000,
      });
    }
  };

  const handleBulkReconcile = async () => {
    const items = courses.filter(c => selectedIds.has(`${c.batch}|${c.semester_norm}|${c.course_code}`));
    try {
      await capacityService.bulkReconcile(cycleId, {
        items: items.map(c => ({
          batch: c.batch,
          semester_norm: c.semester_norm,
          course_code: c.course_code,
          note: 'Bulk reconciled from Capacity stage',
        })),
      });
      toast({
        title: `${items.length} courses reconciled`,
        status: 'success',
        duration: 3000,
      });
      setSelectedIds(new Set());
      fetchCourses();
      fetchSummary();
      onDataMutated?.();
    } catch (e) {
      toast({
        title: 'Failed to bulk reconcile',
        description: e.message,
        status: 'error',
        duration: 4000,
      });
    }
  };

  const handleFreezeDemand = async (allowUnreconciled = false) => {
    setIsFreezing(true);
    try {
      await capacityService.freezeDemand(cycleId, {
        allowUnreconciled,
        reason: 'Freeze demand for sectioning',
      });
      toast({
        title: 'Demand frozen successfully',
        description: 'DEMAND offerings created for sectioning',
        status: 'success',
        duration: 5000,
      });
      onFreezeConfirmClose();
      await onComplete?.();
      onDataMutated?.();
    } catch (e) {
      toast({
        title: 'Failed to freeze demand',
        description: e.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsFreezing(false);
    }
  };

  const toggleSelection = (course) => {
    const key = `${course.batch}|${course.semester_norm}|${course.course_code}`;
    const newSet = new Set(selectedIds);
    if (newSet.has(key)) {
      newSet.delete(key);
    } else {
      newSet.add(key);
    }
    setSelectedIds(newSet);
  };

  const toggleAll = () => {
    if (selectedIds.size === courses.length) {
      setSelectedIds(new Set());
    } else {
      const newSet = new Set();
      courses.forEach(c => {
        newSet.add(`${c.batch}|${c.semester_norm}|${c.course_code}`);
      });
      setSelectedIds(newSet);
    }
  };

  const activeCourses = courses.filter(c => c.decision === 'ACTIVE');

  return (
    <VStack spacing={6} align="stretch">
      {/* Stats */}
      <CapacityStatsRow data={summary} />

      {/* Filters */}
      <HStack spacing={4} wrap="wrap">
        <Input
          placeholder="Filter by batch"
          value={filterBatch}
          onChange={(e) => setFilterBatch(e.target.value)}
          width="150px"
        />
        <Input
          placeholder="Filter by department"
          value={filterDepartment}
          onChange={(e) => setFilterDepartment(e.target.value)}
          width="200px"
        />
        <Input
          placeholder="Filter by area"
          value={filterArea}
          onChange={(e) => setFilterArea(e.target.value)}
          width="150px"
        />
        <Checkbox
          isChecked={filterUnreconciledOnly}
          onChange={(e) => setFilterUnreconciledOnly(e.target.checked)}
        >
          Unreconciled only
        </Checkbox>
        <Checkbox
          isChecked={filterOverCapacity}
          onChange={(e) => setFilterOverCapacity(e.target.checked)}
        >
          Over capacity
        </Checkbox>
      </HStack>

      {/* Bulk Actions */}
      {selectedIds.size > 0 && (
        <Alert status="info" borderRadius="md">
          <AlertIcon />
          <Box flex="1">
            <Text fontWeight="semibold">{selectedIds.size} courses selected</Text>
          </Box>
          <Button size="sm" colorScheme="green" onClick={handleBulkReconcile}>
            Reconcile Selected
          </Button>
        </Alert>
      )}

      {/* Table */}
      <Box overflowX="auto" borderWidth="1px" borderRadius="md">
        {isLoading ? (
          <Box py={8} textAlign="center">
            <Spinner size="lg" />
          </Box>
        ) : (
          <Table size="sm">
            <Thead bg="gray.50">
              <Tr>
                <Th width="40px">
                  <Checkbox isChecked={selectedIds.size === activeCourses.length && activeCourses.length > 0} onChange={toggleAll} />
                </Th>
                <Th>Batch</Th>
                <Th>Semester</Th>
                <Th>Course Code</Th>
                <Th>Course Title</Th>
                <Th width="80px">Headcount</Th>
                <Th width="80px">Capacity</Th>
                <Th width="60px">Sections</Th>
                <Th width="60px">Status</Th>
                <Th width="60px">Drifted</Th>
                <Th width="80px">Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {activeCourses.map((course) => {
                const key = `${course.batch}|${course.semester_norm}|${course.course_code}`;
                const isSelected = selectedIds.has(key);
                return (
                  <Tr key={key}>
                    <Td>
                      <Checkbox isChecked={isSelected} onChange={() => toggleSelection(course)} />
                    </Td>
                    <Td>{course.batch}</Td>
                    <Td>{course.semester_norm}</Td>
                    <Td fontWeight="bold">{course.course_code}</Td>
                    <Td>{course.course_title}</Td>
                    <Td>{course.headcount}</Td>
                    <Td>
                      <Input
                        size="sm"
                        width="70px"
                        defaultValue={course.policy_capacity}
                        onBlur={(e) => handleCapacityChange(course, e.target.value)}
                      />
                    </Td>
                    <Td>{course.expected_sections}</Td>
                    <Td>
                      {course.reconciled ? (
                        <Badge colorScheme="green">Reconciled</Badge>
                      ) : (
                        <Badge colorScheme="gray">Pending</Badge>
                      )}
                    </Td>
                    <Td>
                      {course.drifted ? (
                        <Badge colorScheme="red">Drifted</Badge>
                      ) : (
                        <Text color="gray.400">—</Text>
                      )}
                    </Td>
                    <Td>
                      {!course.reconciled && (
                        <Button size="xs" colorScheme="blue" onClick={() => handleReconcile(course)}>
                          Reconcile
                        </Button>
                      )}
                    </Td>
                  </Tr>
                );
              })}
              {activeCourses.length === 0 && (
                <Tr>
                  <Td colSpan={11} textAlign="center" py={8} color="gray.500">
                    No active courses found
                  </Td>
                </Tr>
              )}
            </Tbody>
          </Table>
        )}
      </Box>

      {/* Freeze Demand Button */}
      <HStack justify="flex-end">
        <Button
          colorScheme="purple"
          onClick={onFreezeConfirmOpen}
          isDisabled={summary.unreconciled_courses > 0}
        >
          Freeze Demand
        </Button>
      </HStack>

      {/* Freeze Confirmation Modal */}
      <Modal isOpen={isFreezeConfirmOpen} onClose={onFreezeConfirmClose} isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Freeze Demand</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={4}>
              {summary.unreconciled_courses > 0 ? (
                <Alert status="warning" borderRadius="md">
                  <AlertIcon />
                  <Box>
                    <Text fontWeight="semibold">{summary.unreconciled_courses} courses are not reconciled</Text>
                    <Text fontSize="sm">You can still proceed, but it is recommended to reconcile all courses first.</Text>
                  </Box>
                </Alert>
              ) : (
                <Alert status="info" borderRadius="md">
                  <AlertIcon />
                  <Box>
                    <Text fontWeight="semibold">All {summary.active_courses} active courses are reconciled</Text>
                    <Text fontSize="sm">This will create DEMAND offerings for sectioning with the current headcount and capacity.</Text>
                  </Box>
                </Alert>
              )}
              <Text fontSize="sm">
                After freezing, any allocation or decision changes will mark courses as drifted.
                This action is audit-logged and idempotent (re-runs are safe if no faculty are assigned).
              </Text>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onClick={onFreezeConfirmClose}>
              Cancel
            </Button>
            {summary.unreconciled_courses > 0 ? (
              <Button
                colorScheme="orange"
                onClick={() => handleFreezeDemand(true)}
                isLoading={isFreezing}
              >
                Proceed Anyway
              </Button>
            ) : (
              <Button
                colorScheme="purple"
                onClick={() => handleFreezeDemand(false)}
                isLoading={isFreezing}
              >
                Freeze Demand
              </Button>
            )}
          </ModalFooter>
        </ModalContent>
      </Modal>
    </VStack>
  );
}
