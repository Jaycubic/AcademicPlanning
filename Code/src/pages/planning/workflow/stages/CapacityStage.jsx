// Code/src/pages/planning/workflow/stages/CapacityStage.jsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  VStack,
  HStack,
  Text,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Spinner,
  useToast,
  Input,
  Select,
  Flex,
  Stat,
  StatLabel,
  StatNumber,
  StatHelpText,
  SimpleGrid,
  IconButton,
} from '@chakra-ui/react';
import { XMarkIcon } from '@heroicons/react/24/outline';

import { capacityService } from '../../../../services/planning/capacityService';

/**
 * Simplified Capacity stage – read-only view of core courses with allocated student counts.
 * Capacity editing, reconciliation, and freeze features are deferred to the Sectioning stage.
 */
export function CapacityStage({ cycleId, stage, canComplete, onComplete, onDataMutated }) {
  const toast = useToast();

  const [courses, setCourses] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  // Filters
  const [filterBatch, setFilterBatch] = useState('');
  const [filterDepartment, setFilterDepartment] = useState('');
  const [filterArea, setFilterArea] = useState('');
  const [filterSearch, setFilterSearch] = useState('');

  const fetchCourses = useCallback(async () => {
    if (!cycleId) return;
    setIsLoading(true);
    try {
      const query = {
        batch: filterBatch || undefined,
        department: filterDepartment || undefined,
        area: filterArea || undefined,
        search: filterSearch || undefined,
      };
      const res = await capacityService.getCourses(cycleId, query);
      setCourses(res.data.data || []);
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
  }, [cycleId, filterBatch, filterDepartment, filterArea, filterSearch, toast]);

  useEffect(() => {
    fetchCourses();
  }, [fetchCourses]);

  // Only active courses
  const activeCourses = useMemo(() =>
    courses.filter(c => (c.decision || 'ACTIVE') === 'ACTIVE'),
  [courses]);

  // Summary stats
  const stats = useMemo(() => {
    const totalCourses = activeCourses.length;
    const coreCourses = activeCourses.filter(c => c.alloc_class === 'CORE').length;
    const electiveCourses = activeCourses.filter(c => c.alloc_class === 'ELECTIVE').length;
    const totalStudents = activeCourses.reduce((sum, c) => sum + (Number(c.headcount) || 0), 0);
    return { totalCourses, coreCourses, electiveCourses, totalStudents };
  }, [activeCourses]);

  // Unique batches for filter dropdown
  const batchOptions = useMemo(() => {
    const set = new Set(courses.map(c => c.batch).filter(Boolean));
    return [...set].sort();
  }, [courses]);

  const hasFilters = filterBatch || filterDepartment || filterArea || filterSearch;
  const clearFilters = () => {
    setFilterBatch('');
    setFilterDepartment('');
    setFilterArea('');
    setFilterSearch('');
  };

  return (
    <VStack spacing={4} align="stretch">
      {/* Summary Stats */}
      <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4}>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="blue.200">
          <StatLabel fontSize="xs" color="gray.600">Total Courses</StatLabel>
          <StatNumber fontSize="xl" color="blue.700">{stats.totalCourses}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>Active offerings</StatHelpText>
        </Stat>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="green.200">
          <StatLabel fontSize="xs" color="gray.600">Core Courses</StatLabel>
          <StatNumber fontSize="xl" color="green.700">{stats.coreCourses}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>Mandatory allocations</StatHelpText>
        </Stat>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="purple.200">
          <StatLabel fontSize="xs" color="gray.600">Elective Tags</StatLabel>
          <StatNumber fontSize="xl" color="purple.700">{stats.electiveCourses}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>Optional courses</StatHelpText>
        </Stat>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="orange.200">
          <StatLabel fontSize="xs" color="gray.600">Total Students</StatLabel>
          <StatNumber fontSize="xl" color="orange.700">{stats.totalStudents.toLocaleString()}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>Active headcount</StatHelpText>
        </Stat>
      </SimpleGrid>

      {/* Filters */}
      <Flex gap={3} wrap="wrap" align="center">
        <Select
          size="sm"
          width="140px"
          placeholder="All Batches"
          value={filterBatch}
          onChange={(e) => setFilterBatch(e.target.value)}
        >
          {batchOptions.map(b => (
            <option key={b} value={b}>{b}</option>
          ))}
        </Select>
        <Input
          placeholder="Department"
          size="sm"
          width="150px"
          value={filterDepartment}
          onChange={(e) => setFilterDepartment(e.target.value)}
        />
        <Input
          placeholder="Area"
          size="sm"
          width="120px"
          value={filterArea}
          onChange={(e) => setFilterArea(e.target.value)}
        />
        <Input
          placeholder="Search course..."
          size="sm"
          width="160px"
          value={filterSearch}
          onChange={(e) => setFilterSearch(e.target.value)}
        />
        {hasFilters && (
          <IconButton
            size="sm"
            variant="ghost"
            icon={<XMarkIcon className="h-4 w-4" />}
            onClick={clearFilters}
            aria-label="Clear filters"
          />
        )}
        <Text fontSize="xs" color="gray.500" ml="auto">
          Showing {activeCourses.length} active course{activeCourses.length !== 1 ? 's' : ''}
        </Text>
      </Flex>

      {/* Course Table – Read Only */}
      <Box overflowX="auto" borderWidth="1px" borderRadius="md">
        {isLoading ? (
          <Box py={8} textAlign="center">
            <Spinner size="lg" />
          </Box>
        ) : (
          <Table size="sm" style={{ width: '100%', tableLayout: 'auto' }}>
            <Thead bg="gray.50">
              <Tr>
                <Th fontSize="10px" whiteSpace="nowrap">Batch</Th>
                <Th fontSize="10px" whiteSpace="nowrap">Semester</Th>
                <Th fontSize="10px" whiteSpace="nowrap">Course Code</Th>
                <Th fontSize="10px">Course Title</Th>
                <Th fontSize="10px" whiteSpace="nowrap">Department</Th>
                <Th fontSize="10px" whiteSpace="nowrap">Type</Th>
                <Th fontSize="10px" isNumeric whiteSpace="nowrap">Students</Th>
              </Tr>
            </Thead>
            <Tbody>
              {activeCourses.map((course) => {
                const key = `${course.batch}|${course.semester_norm}|${course.course_code}`;
                const headcount = Number(course.headcount) || 0;
                return (
                  <Tr key={key}>
                    <Td fontSize="xs" whiteSpace="nowrap">{course.batch}</Td>
                    <Td fontSize="xs" whiteSpace="nowrap">{course.semester_norm}</Td>
                    <Td fontSize="xs" fontWeight="bold" color="blue.700" whiteSpace="nowrap">{course.course_code}</Td>
                    <Td fontSize="xs">{course.course_title}</Td>
                    <Td fontSize="xs" whiteSpace="nowrap">{course.department}</Td>
                    <Td fontSize="xs" whiteSpace="nowrap">
                      <Badge
                        colorScheme={course.alloc_class === 'CORE' ? 'green' : 'purple'}
                        fontSize="10px"
                      >
                        {course.alloc_class}
                      </Badge>
                    </Td>
                    <Td fontSize="xs" isNumeric fontWeight="semibold">{headcount}</Td>
                  </Tr>
                );
              })}
              {activeCourses.length === 0 && (
                <Tr>
                  <Td colSpan={7} textAlign="center" py={8} color="gray.500">
                    No active courses found
                  </Td>
                </Tr>
              )}
            </Tbody>
          </Table>
        )}
      </Box>
    </VStack>
  );
}
