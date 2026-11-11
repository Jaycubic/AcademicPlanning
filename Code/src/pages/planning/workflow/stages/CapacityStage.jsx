// Code/src/pages/planning/workflow/stages/CapacityStage.jsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Box,
  VStack,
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
  Button,
  Input,
  Select,
  Flex,
  Stat,
  StatLabel,
  StatNumber,
  StatHelpText,
  SimpleGrid,
  IconButton,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverBody,
  useDisclosure,
  Tooltip,
  HStack,
} from '@chakra-ui/react';
import { ChevronDownIcon, XMarkIcon } from '@heroicons/react/24/outline';

import { capacityService } from '../../../../services/planning/capacityService';
import { lookupService } from '../../../../services/planning/lookupService';

/**
 * Simplified Capacity stage – read-only view of core allocations and elective tags.
 * Capacity editing, reconciliation, and freeze features are deferred to the Sectioning stage.
 */
export function CapacityStage({ cycleId, stage, canComplete, onComplete, onDataMutated }) {
  const toast = useToast();

  const [courses, setCourses] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [departments, setDepartments] = useState([]);

  // Filters
  const [filterBatch, setFilterBatch] = useState('');
  const [filterDepartment, setFilterDepartment] = useState('');
  const [departmentSearch, setDepartmentSearch] = useState('');
  const [filterArea, setFilterArea] = useState('');
  const [filterSearch, setFilterSearch] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('');
  const departmentPopover = useDisclosure();
  const latestRequest = useRef(0);
  const requestController = useRef(null);

  useEffect(() => {
    let isCurrent = true;
    lookupService.departments()
      .then((results) => {
        if (isCurrent) setDepartments(results.filter((department) => department.name));
      })
      .catch((e) => {
        if (!isCurrent) return;
        toast({
          title: 'Failed to load departments',
          description: e.message,
          status: 'error',
          duration: 4000,
        });
      });
    return () => { isCurrent = false; };
  }, [toast]);

  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(filterSearch.trim()), 350);
    return () => clearTimeout(timer);
  }, [filterSearch]);

  const fetchCourses = useCallback(async () => {
    if (!cycleId) return;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    const requestId = ++latestRequest.current;
    setIsLoading(true);
    try {
      const query = {
        batch: filterBatch || undefined,
        department: filterDepartment || undefined,
        area: filterArea || undefined,
        type: filterType || undefined,
        search: searchQuery || undefined,
      };
      const res = await capacityService.getCourses(cycleId, query, { signal: controller.signal });
      if (requestId === latestRequest.current) setCourses(res.data.data || []);
    } catch (e) {
      if (requestId === latestRequest.current) {
        toast({
          title: 'Failed to load courses',
          description: e.message,
          status: 'error',
          duration: 4000,
        });
      }
    } finally {
      if (requestId === latestRequest.current) setIsLoading(false);
    }
  }, [cycleId, filterBatch, filterDepartment, filterArea, filterType, searchQuery, toast]);

  useEffect(() => {
    fetchCourses();
    return () => {
      latestRequest.current += 1;
      requestController.current?.abort();
    };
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
    const allocatedStudents = activeCourses.reduce((sum, c) => sum + (Number(c.headcount) || 0), 0);
    const taggedStudents = activeCourses.reduce((sum, c) => sum + (Number(c.tagged_students) || 0), 0);
    return { totalCourses, coreCourses, electiveCourses, allocatedStudents, taggedStudents };
  }, [activeCourses]);

  // Unique batches for filter dropdown
  const batchOptions = useMemo(() => {
    const set = new Set(courses.map(c => c.batch).filter(Boolean));
    return [...set].sort();
  }, [courses]);

  const filteredDepartments = useMemo(() => {
    const normalizedSearch = departmentSearch.trim().toLocaleLowerCase();
    return departments
      .filter((department) => department.name.toLocaleLowerCase().includes(normalizedSearch))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [departments, departmentSearch]);
  const visibleDepartments = filteredDepartments.slice(0, 10);

  const hasFilters = filterBatch || filterDepartment || filterArea || filterSearch || filterType;
  const clearFilters = () => {
    setFilterBatch('');
    setFilterDepartment('');
    setDepartmentSearch('');
    setFilterArea('');
    setFilterSearch('');
    setSearchQuery('');
    setFilterType('');
    departmentPopover.onClose();
  };

  return (
    <VStack spacing={4} align="stretch">
      {/* Summary Stats */}
      <SimpleGrid columns={{ base: 2, md: 5 }} spacing={4}>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="blue.200">
          <StatLabel fontSize="xs" color="gray.600">Total Courses</StatLabel>
          <StatNumber fontSize="xl" color="blue.700">{stats.totalCourses}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>
            {filterDepartment ? `Active offerings in ${filterDepartment}` : 'Active offerings'}
          </StatHelpText>
        </Stat>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="green.200">
          <StatLabel fontSize="xs" color="gray.600">Core Courses</StatLabel>
          <StatNumber fontSize="xl" color="green.700">{stats.coreCourses}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>
            {filterDepartment ? `Mandatory allocations in ${filterDepartment}` : 'Mandatory allocations'}
          </StatHelpText>
        </Stat>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="purple.200">
          <StatLabel fontSize="xs" color="gray.600">Elective Courses</StatLabel>
          <StatNumber fontSize="xl" color="purple.700">{stats.electiveCourses}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>
            {filterDepartment ? `Tagged offerings in ${filterDepartment}` : 'Tagged offerings'}
          </StatHelpText>
        </Stat>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="blue.200">
          <StatLabel fontSize="xs" color="gray.600">Allocated Student Rows</StatLabel>
          <StatNumber fontSize="xl" color="blue.700">{stats.allocatedStudents.toLocaleString()}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>
            Allocated course-student assignments
          </StatHelpText>
        </Stat>
        <Stat bg="white" borderWidth="1px" borderRadius="md" p={3} borderColor="orange.200">
          <StatLabel fontSize="xs" color="gray.600">Elective Student Tags</StatLabel>
          <StatNumber fontSize="xl" color="orange.700">{stats.taggedStudents.toLocaleString()}</StatNumber>
          <StatHelpText fontSize="xs" mb={0}>
            {filterDepartment ? `Eligible students tagged in ${filterDepartment}` : 'Eligible elective-student tags'}
          </StatHelpText>
        </Stat>
      </SimpleGrid>
      <Text fontSize="xs" color="gray.600">
        Elective tags show eligible students for planning; they are not final student selections.
        Planning demand and expected capacity include allocated students plus elective tags.
      </Text>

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
        <Popover
          isOpen={departmentPopover.isOpen}
          onClose={departmentPopover.onClose}
          onOpen={() => {
            setDepartmentSearch('');
            departmentPopover.onOpen();
          }}
          placement="bottom-start"
          autoFocus={false}
        >
          <PopoverTrigger>
            <Button
              size="sm"
              width="220px"
              variant="outline"
              justifyContent="space-between"
              fontWeight="normal"
              aria-label="Filter by department"
              aria-expanded={departmentPopover.isOpen}
            >
              <Text noOfLines={1}>
                {filterDepartment || 'All Departments'}
              </Text>
              <ChevronDownIcon className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent width="260px" overflow="hidden">
            <PopoverBody p={2}>
              <Input
                placeholder="Search departments..."
                size="sm"
                mb={2}
                value={departmentSearch}
                onChange={(e) => setDepartmentSearch(e.target.value)}
                aria-label="Search departments in filter"
              />
              <Box overflowY="auto" maxH="260px">
                <Button
                  variant="ghost"
                  size="sm"
                  width="100%"
                  justifyContent="flex-start"
                  onClick={() => {
                    setFilterDepartment('');
                    setDepartmentSearch('');
                    departmentPopover.onClose();
                  }}
                >
                  All Departments
                </Button>
              {visibleDepartments.length ? visibleDepartments.map((department) => (
                <Button
                  key={department.id || department.name}
                  variant="ghost"
                  size="sm"
                  width="100%"
                  justifyContent="flex-start"
                  whiteSpace="normal"
                  textAlign="left"
                  onClick={() => {
                    setFilterDepartment(department.name);
                    setDepartmentSearch(department.name);
                    departmentPopover.onClose();
                  }}
                >
                  {department.name}
                </Button>
              )) : (
                <Text px={2} py={2} fontSize="sm" color="gray.500">No departments found</Text>
              )}
              {filteredDepartments.length > 10 && (
                <Text px={2} py={2} fontSize="xs" color="gray.500">Showing first 10. Search to narrow the list.</Text>
              )}
              </Box>
            </PopoverBody>
          </PopoverContent>
        </Popover>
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
        <Select
          size="sm"
          width="140px"
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          aria-label="Filter by course type"
        >
          <option value="">All Types</option>
          <option value="CORE">Core</option>
          <option value="ELECTIVE">Elective</option>
        </Select>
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
                <Th fontSize="10px" isNumeric whiteSpace="nowrap">
                  <Tooltip label="Students who must take this course as Core. Fixed — not affected by elective drops." hasArrow>
                    <Text as="span" color="green.700">Core Allocated</Text>
                  </Tooltip>
                </Th>
                <Th fontSize="10px" isNumeric whiteSpace="nowrap">
                  <Tooltip label="Students who already chose or were force-allocated this course as an Elective." hasArrow>
                    <Text as="span" color="purple.700">Elective Chosen</Text>
                  </Tooltip>
                </Th>
                <Th fontSize="10px" isNumeric whiteSpace="nowrap">
                  <Tooltip label="Students tagged as eligible for this Elective who have not chosen yet." hasArrow>
                    <Text as="span" color="purple.700">Elective Tagged</Text>
                  </Tooltip>
                </Th>
                <Th fontSize="10px" isNumeric whiteSpace="nowrap">
                  <Tooltip label="Core Allocated + Elective Chosen + Elective Tagged" hasArrow>
                    <Text as="span">Planning Demand</Text>
                  </Tooltip>
                </Th>
              </Tr>
            </Thead>
            <Tbody>
              {activeCourses.map((course) => {
                const key = `${course.batch}|${course.semester_norm}|${course.course_code}`;
                const headcount = Number(course.headcount) || 0;
                const hasCore = course.has_core ?? course.alloc_class === 'CORE';
                const hasElective = course.has_elective ?? course.alloc_class === 'ELECTIVE';
                const coreCount = course.core_headcount ?? (hasCore ? headcount : 0);
                const electiveChosen = course.elective_headcount ?? (hasElective ? headcount : 0);
                const taggedStudents = Number(course.tagged_students) || 0;
                const planningHeadcount = Number(course.planning_headcount) || headcount + taggedStudents;
                return (
                  <Tr key={key}>
                    <Td fontSize="xs" whiteSpace="nowrap">{course.batch}</Td>
                    <Td fontSize="xs" whiteSpace="nowrap">{course.semester_norm}</Td>
                    <Td fontSize="xs" fontWeight="bold" color="blue.700" whiteSpace="nowrap">{course.course_code}</Td>
                    <Td fontSize="xs">{course.course_title}</Td>
                    <Td fontSize="xs" whiteSpace="nowrap">{course.department}</Td>
                    <Td fontSize="xs" whiteSpace="nowrap">
                      <HStack spacing={1}>
                        {hasCore && <Badge colorScheme="green" fontSize="10px">CORE</Badge>}
                        {hasElective && <Badge colorScheme="purple" fontSize="10px">ELECTIVE</Badge>}
                      </HStack>
                    </Td>
                    <Td fontSize="xs" isNumeric fontWeight="semibold" color={hasCore ? 'green.700' : 'gray.400'}>
                      {hasCore ? coreCount : '—'}
                    </Td>
                    <Td fontSize="xs" isNumeric fontWeight="semibold" color={hasElective ? 'purple.700' : 'gray.400'}>
                      {hasElective ? electiveChosen : '—'}
                    </Td>
                    <Td fontSize="xs" isNumeric fontWeight="semibold" color={hasElective ? 'purple.700' : 'gray.400'}>
                      {hasElective ? taggedStudents : '—'}
                    </Td>
                    <Td fontSize="xs" isNumeric fontWeight="semibold">{planningHeadcount}</Td>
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
    </VStack>
  );
}
