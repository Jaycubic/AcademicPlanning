// Code/src/pages/planning/workflow/stages/ElectivesStage.jsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Flex,
  HStack,
  VStack,
  Heading,
  Text,
  Input,
  Select,
  Button,
  ButtonGroup,
  Badge,
  Tooltip,
  IconButton,
  useDisclosure,
  useToast,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Alert,
  AlertIcon,
  Divider,
} from '@chakra-ui/react';
import {
  ArrowDownTrayIcon,
  FunnelIcon,
  XMarkIcon,
  PlusIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline';

import { electivesService } from '../../../../services/planning/electivesService';
import { workflowStageService } from '../../../../services/planning/workflowStageService';
import { ForceAllocateDrawer } from '../../../../components/planning/workflow/electives/ForceAllocateDrawer';
import { ImportWizard } from '../../../../components/planning/workflow/electives/ImportWizard';
import { StatusChip } from '../../../../components/planning/StatusChip';

const PAGE_SIZE = 50;

const REASON_CODES = [
  { value: 'FACULTY_DISCUSSION', label: 'Faculty Discussion' },
  { value: 'LOW_ENROLMENT', label: 'Low Enrolment' },
  { value: 'CURRICULUM', label: 'Curriculum Change' },
  { value: 'NO_FACULTY', label: 'No Faculty Available' },
  { value: 'OTHER', label: 'Other' },
];

export default function ElectivesStage({ cycle, stage, onDataMutated }) {
  const toast = useToast();
  const cycleId = cycle?.id;

  // ── Tab state ────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState(0);

  // ── Courses tab data ─────────────────────────────────────────────────────
  const [coursesData, setCoursesData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isCoursesLoading, setIsCoursesLoading] = useState(true);
  const [coursesPage, setCoursesPage] = useState(1);

  // ── Students tab data ────────────────────────────────────────────────────
  const [studentSearch, setStudentSearch] = useState('');
  const [studentData, setStudentData] = useState(null);
  const [isStudentLoading, setIsStudentLoading] = useState(false);

  // ── Needs reselection data ───────────────────────────────────────────────
  const [needsReselect, setNeedsReselect] = useState([]);
  const [isReselectLoading, setIsReselectLoading] = useState(false);

  // ── Credit shortfall data ────────────────────────────────────────────────
  const [creditShortfall, setCreditShortfall] = useState([]);
  const [isShortfallLoading, setIsShortfallLoading] = useState(false);

  // ── Summary stats ────────────────────────────────────────────────────────
  const [summary, setSummary] = useState({});
  const [isSummaryLoading, setIsSummaryLoading] = useState(true);

  // ── Filters (Courses tab) ───────────────────────────────────────────────
  const [batchFilter, setBatchFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('');
  const [minEnrolment, setMinEnrolment] = useState(10);

  // ── Force allocate drawer ───────────────────────────────────────────────
  const forceDrawer = useDisclosure();
  const [isForcing, setIsForcing] = useState(false);

  const scopeBatches = useMemo(() => {
    return cycle?.config?.allocation?.batches || [];
  }, [cycle]);

  // ── Fetch courses ───────────────────────────────────────────────────────
  const coursesQueryParams = useMemo(() => ({
    page: coursesPage,
    limit: PAGE_SIZE,
    batch: batchFilter,
    department: departmentFilter,
    area: areaFilter,
    decision: decisionFilter,
    minEnrolment,
  }), [coursesPage, batchFilter, departmentFilter, areaFilter, decisionFilter, minEnrolment]);

  const fetchCourses = useCallback(async () => {
    if (!cycleId) return;
    setIsCoursesLoading(true);
    try {
      const res = await electivesService.getCourses(cycleId, coursesQueryParams);
      setCoursesData(res.data || { data: [], total: 0, page: 1, pages: 1 });
    } catch (e) {
      toast({
        title: 'Error loading elective courses',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsCoursesLoading(false);
    }
  }, [cycleId, coursesQueryParams, toast]);

  // ── Fetch student electives ─────────────────────────────────────────────
  const fetchStudentElectives = useCallback(async () => {
    if (!cycleId || !studentSearch) return;
    setIsStudentLoading(true);
    try {
      const res = await electivesService.getStudentElectives(cycleId, studentSearch);
      setStudentData(res.data || null);
    } catch (e) {
      toast({
        title: 'Error loading student electives',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsStudentLoading(false);
    }
  }, [cycleId, studentSearch, toast]);

  // ── Fetch needs reselection ────────────────────────────────────────────
  const fetchNeedsReselect = useCallback(async () => {
    if (!cycleId) return;
    setIsReselectLoading(true);
    try {
      const res = await electivesService.getNeedsReselect(cycleId);
      setNeedsReselect(res.data || []);
    } catch (e) {
      console.warn('[ElectivesStage] fetchNeedsReselect:', e.message);
    } finally {
      setIsReselectLoading(false);
    }
  }, [cycleId]);

  // ── Fetch credit shortfall ───────────────────────────────────────────────
  const fetchCreditShortfall = useCallback(async () => {
    if (!cycleId) return;
    setIsShortfallLoading(true);
    try {
      const res = await electivesService.getCreditShortfall(cycleId, {});
      setCreditShortfall(res.data || []);
    } catch (e) {
      console.warn('[ElectivesStage] fetchCreditShortfall:', e.message);
    } finally {
      setIsShortfallLoading(false);
    }
  }, [cycleId]);

  // ── Fetch summary ───────────────────────────────────────────────────────
  const fetchSummary = useCallback(async () => {
    if (!cycleId) return;
    setIsSummaryLoading(true);
    try {
      // Fetch full set of courses (up to 2000) for accurate cycle-wide summary
      const res = await electivesService.getCourses(cycleId, { limit: 2000 });
      const courses = res.data?.data || coursesData.data || [];
      const summary = {
        eligible: courses.reduce((sum, c) => sum + (Number(c.eligible) || 0), 0),
        retained: courses.filter(c => c.decision === 'ACTIVE').length,
        dropped: courses.filter(c => c.decision === 'DROPPED' || c.decision === 'FROZEN').length,
        selected: courses.reduce((sum, c) => sum + (Number(c.selected) || 0), 0),
        forced: courses.reduce((sum, c) => sum + (Number(c.forced) || 0), 0),
        low_enrolment: courses.filter(c => c.low_enrolment).length,
        credit_shortfall: creditShortfall.length,
      };
      setSummary(summary);
    } catch (e) {
      console.warn('[ElectivesStage] fetchSummary:', e.message);
      const courses = coursesData.data || [];
      const summary = {
        eligible: courses.reduce((sum, c) => sum + (Number(c.eligible) || 0), 0),
        retained: courses.filter(c => c.decision === 'ACTIVE').length,
        dropped: courses.filter(c => c.decision === 'DROPPED' || c.decision === 'FROZEN').length,
        selected: courses.reduce((sum, c) => sum + (Number(c.selected) || 0), 0),
        forced: courses.reduce((sum, c) => sum + (Number(c.forced) || 0), 0),
        low_enrolment: courses.filter(c => c.low_enrolment).length,
        credit_shortfall: creditShortfall.length,
      };
      setSummary(summary);
    } finally {
      setIsSummaryLoading(false);
    }
  }, [cycleId, coursesData.data, creditShortfall.length]);

  useEffect(() => {
    fetchCourses();
    fetchNeedsReselect();
    fetchCreditShortfall();
  }, [fetchCourses, fetchNeedsReselect, fetchCreditShortfall]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  // ── Force allocate handler ───────────────────────────────────────────────
  const handleForceAllocate = async (payload) => {
    setIsForcing(true);
    try {
      const res = await electivesService.forceAllocate(cycleId, payload);
      toast({
        title: 'Force allocation completed',
        description: `${res.data.forced} student(s) forced${res.data.skipped?.length > 0 ? `, ${res.data.skipped.length} skipped due to conflicts` : ''}`,
        status: 'success',
        duration: 5000,
      });
      forceDrawer.onClose();
      fetchCourses();
      fetchNeedsReselect();
      onDataMutated?.();
    } catch (e) {
      toast({
        title: 'Force allocation failed',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsForcing(false);
    }
  };

  // ── Export ─────────────────────────────────────────────────────────────
  const handleExport = async () => {
    try {
      await workflowStageService.downloadExport(cycleId, 'ELECTIVES');
    } catch (e) {
      toast({ title: 'Export failed', description: e.message, status: 'error', duration: 4000 });
    }
  };

  return (
    <Box p={0}>
      <VStack align="stretch" spacing={3}>
        {/* Tabs */}
        <Tabs index={activeTab} onChange={setActiveTab}>
          <TabList>
            <Tab>Overview</Tab>
            <Tab>Courses</Tab>
            <Tab>Students</Tab>
            <Tab>Selections</Tab>
            <Tab>Needs Re-selection</Tab>
            <Tab>Credit Shortfall</Tab>
          </TabList>

          <TabPanels>
            {/* Overview Tab (Coming Soon) */}
            <TabPanel>
              <Box
                p={12}
                borderWidth="1px"
                borderStyle="dashed"
                borderColor="gray.300"
                borderRadius="lg"
                bg="white"
                textAlign="center"
              >
                <VStack spacing={3}>
                  <Box p={3} bg="blue.50" color="blue.600" borderRadius="full">
                    <InformationCircleIcon className="h-8 w-8" />
                  </Box>
                  <Heading size="md" color="gray.700">Overview</Heading>
                  <Text color="gray.500" fontSize="sm" maxW="md">
                    Overview dashboard for Electives Selection is coming soon. Use the Courses, Students, Selections, and Credit Shortfall tabs to review and manage elective allocations.
                  </Text>
                  <Badge colorScheme="blue" variant="subtle" px={3} py={1} borderRadius="full">
                    Coming Soon
                  </Badge>
                </VStack>
              </Box>
            </TabPanel>

            {/* Courses Tab */}
            <TabPanel>
              <VStack spacing={4} align="stretch">
                {/* Filters */}
                <Flex gap={3} wrap="wrap" align="center">
                  <Select
                    size="sm"
                    width="140px"
                    placeholder="Batch"
                    value={batchFilter}
                    onChange={(e) => setBatchFilter(e.target.value)}
                  >
                    <option value="">All Batches</option>
                    {scopeBatches.map(b => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </Select>
                  <Input
                    placeholder="Department"
                    size="sm"
                    width="140px"
                    value={departmentFilter}
                    onChange={(e) => setDepartmentFilter(e.target.value)}
                  />
                  <Input
                    placeholder="Area"
                    size="sm"
                    width="140px"
                    value={areaFilter}
                    onChange={(e) => setAreaFilter(e.target.value)}
                  />
                  <Select
                    size="sm"
                    width="140px"
                    placeholder="Decision"
                    value={decisionFilter}
                    onChange={(e) => setDecisionFilter(e.target.value)}
                  >
                    <option value="">All Decisions</option>
                    <option value="ACTIVE">Active</option>
                    <option value="DROPPED">Dropped</option>
                  </Select>
                  <Input
                    size="sm"
                    width="100px"
                    type="number"
                    placeholder="Min enrol"
                    value={minEnrolment}
                    onChange={(e) => setMinEnrolment(parseInt(e.target.value, 10) || 10)}
                  />
                  {(batchFilter || departmentFilter || areaFilter || decisionFilter) && (
                    <IconButton
                      size="sm"
                      icon={<XMarkIcon className="h-4 w-4" />}
                      onClick={() => {
                        setBatchFilter('');
                        setDepartmentFilter('');
                        setAreaFilter('');
                        setDecisionFilter('');
                        setCoursesPage(1);
                      }}
                      aria-label="Clear filters"
                    />
                  )}
                  <Button
                    size="sm"
                    colorScheme="blue"
                    leftIcon={<PlusIcon className="h-4 w-4" />}
                    onClick={forceDrawer.onOpen}
                  >
                    Force Allocate…
                  </Button>
                </Flex>

                {/* Courses Table */}
                <Box overflowX="auto" borderWidth="1px" borderRadius="md">
                  <Table size="sm">
                    <Thead bg="gray.50">
                      <Tr>
                        <Th width="120px">Batch</Th>
                        <Th width="100px">Semester</Th>
                        <Th width="110px">Course Code</Th>
                        <Th width="250px">Title</Th>
                        <Th width="80px">Credits</Th>
                        <Th width="80px">Eligible</Th>
                        <Th width="80px">Selected</Th>
                        <Th width="80px">Forced</Th>
                        <Th width="80px">Headcount</Th>
                        <Th width="100px">Decision</Th>
                        <Th width="100px">Low Enrolment</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {isCoursesLoading ? (
                        <Tr>
                          <Td colSpan={11} textAlign="center" py={8}>
                            Loading...
                          </Td>
                        </Tr>
                      ) : coursesData.data.length === 0 ? (
                        <Tr>
                          <Td colSpan={11} textAlign="center" py={8}>
                            No elective courses found
                          </Td>
                        </Tr>
                      ) : (
                        coursesData.data.map((row, idx) => (
                          <Tr key={idx}>
                            <Td>{row.batch}</Td>
                            <Td>{row.semester_norm}</Td>
                            <Td fontWeight="bold">{row.course_code}</Td>
                            <Td>
                              <Tooltip label={row.course_title}>
                                <Text noOfLines={1}>{row.course_title}</Text>
                              </Tooltip>
                            </Td>
                            <Td>{row.credits}</Td>
                            <Td>{row.eligible}</Td>
                            <Td>{row.selected}</Td>
                            <Td>{row.forced}</Td>
                            <Td fontWeight="semibold">{row.headcount}</Td>
                            <Td>
                              <StatusChip status={row.decision} kind="stage" size="sm" />
                            </Td>
                            <Td>
                              {row.low_enrolment && (
                                <Badge colorScheme="orange" size="sm">Low</Badge>
                              )}
                            </Td>
                          </Tr>
                        ))
                      )}
                    </Tbody>
                  </Table>
                </Box>

                {/* Pagination */}
                {coursesData.pages > 1 && (
                  <Flex justify="center" gap={2}>
                    <Button
                      size="sm"
                      isDisabled={coursesPage === 1}
                      onClick={() => setCoursesPage(p => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Text fontSize="sm" alignSelf="center">
                      Page {coursesPage} of {coursesData.pages} ({coursesData.total} total)
                    </Text>
                    <Button
                      size="sm"
                      isDisabled={coursesPage === coursesData.pages}
                      onClick={() => setCoursesPage(p => Math.min(coursesData.pages, p + 1))}
                    >
                      Next
                    </Button>
                  </Flex>
                )}
              </VStack>
            </TabPanel>

            {/* Students Tab */}
            <TabPanel>
              <VStack spacing={4} align="stretch">
                <Flex gap={3} align="center">
                  <Input
                    placeholder="Search by student ID..."
                    size="sm"
                    width="300px"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                  />
                  <Button
                    size="sm"
                    colorScheme="blue"
                    onClick={fetchStudentElectives}
                    isDisabled={!studentSearch}
                  >
                    Search
                  </Button>
                </Flex>

                {studentData ? (
                  <VStack spacing={4} align="stretch">
                    <Alert status="info" borderRadius="md">
                      <AlertIcon />
                      <Box>
                        <Text fontWeight="semibold">{studentData.student_name} ({studentData.student_id})</Text>
                        <Text fontSize="xs" color="gray.600">Batch: {studentData.electives[0]?.batch || 'N/A'}</Text>
                      </Box>
                    </Alert>

                    <Box>
                      <Heading size="sm" mb={3}>Elective Tags</Heading>
                      <Box overflowX="auto" borderWidth="1px" borderRadius="md">
                        <Table size="sm">
                          <Thead bg="gray.50">
                            <Tr>
                              <Th>Course Code</Th>
                              <Th>Title</Th>
                              <Th>Status</Th>
                              <Th>Decision</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {studentData.electives.map((elective, idx) => (
                              <Tr key={idx}>
                                <Td fontWeight="bold">{elective.course_code}</Td>
                                <Td>{elective.course_title}</Td>
                                <Td>
                                  <StatusChip status={elective.status} kind="stage" size="sm" />
                                </Td>
                                <Td>
                                  <StatusChip status={elective.decision} kind="stage" size="sm" />
                                </Td>
                              </Tr>
                            ))}
                          </Tbody>
                        </Table>
                      </Box>
                    </Box>
                  </VStack>
                ) : (
                  <Text color="gray.500" textAlign="center" py={8}>
                    Enter a student ID to view their elective tags
                  </Text>
                )}
              </VStack>
            </TabPanel>

            {/* Selections Tab */}
            <TabPanel>
              <ImportWizard cycleId={cycleId} onImportComplete={() => {
                fetchCourses();
                fetchNeedsReselect();
                onDataMutated?.();
              }} />
            </TabPanel>

            {/* Needs Re-selection Tab */}
            <TabPanel>
              <VStack spacing={4} align="stretch">
                {isReselectLoading ? (
                  <Text>Loading...</Text>
                ) : needsReselect.length === 0 ? (
                  <Text color="gray.500" textAlign="center" py={8}>
                    No students need re-selection
                  </Text>
                ) : (
                  <>
                    <Alert status="warning" borderRadius="md">
                      <AlertIcon />
                      <Box>
                        <Text fontWeight="semibold">
                          {needsReselect.length} student(s) holding selections in dropped/frozen electives
                        </Text>
                        <Text fontSize="sm">
                          These students need to re-select their electives.
                        </Text>
                      </Box>
                    </Alert>

                    <Box overflowX="auto" borderWidth="1px" borderRadius="md">
                      <Table size="sm">
                        <Thead bg="gray.50">
                          <Tr>
                            <Th>Student ID</Th>
                            <Th>Student Name</Th>
                            <Th>Batch</Th>
                            <Th>Course Code</Th>
                            <Th>Title</Th>
                            <Th>Status</Th>
                            <Th>Course Decision</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {needsReselect.map((row, idx) => (
                            <Tr key={idx}>
                              <Td>{row.student_id}</Td>
                              <Td>{row.student_name}</Td>
                              <Td>{row.batch}</Td>
                              <Td fontWeight="bold">{row.course_code}</Td>
                              <Td>{row.course_title}</Td>
                              <Td>
                                <StatusChip status={row.status} kind="stage" size="sm" />
                              </Td>
                              <Td>
                                <StatusChip status={row.course_decision} kind="stage" size="sm" />
                              </Td>
                            </Tr>
                          ))}
                        </Tbody>
                      </Table>
                    </Box>
                  </>
                )}
              </VStack>
            </TabPanel>

            {/* Credit Shortfall Tab */}
            <TabPanel>
              <VStack spacing={4} align="stretch">
                {isShortfallLoading ? (
                  <Text>Loading...</Text>
                ) : creditShortfall.length === 0 ? (
                  <Alert status="info" borderRadius="md">
                    <AlertIcon />
                    <Box>
                      <Text fontWeight="semibold">Credit Shortfall Not Configured</Text>
                      <Text fontSize="sm">
                        Minimum term credits must be configured in cycle settings to enable this feature.
                      </Text>
                    </Box>
                  </Alert>
                ) : (
                  <>
                    <Alert status="warning" borderRadius="md">
                      <AlertIcon />
                      <Box>
                        <Text fontWeight="semibold">
                          {creditShortfall.length} student(s) below minimum term credits
                        </Text>
                        <Text fontSize="sm">
                          These students may need additional elective allocations.
                        </Text>
                      </Box>
                    </Alert>

                    <Box overflowX="auto" borderWidth="1px" borderRadius="md">
                      <Table size="sm">
                        <Thead bg="gray.50">
                          <Tr>
                            <Th>Student ID</Th>
                            <Th>Student Name</Th>
                            <Th>Batch</Th>
                            <Th>Semester</Th>
                            <Th>Total Credits</Th>
                            <Th>Program</Th>
                            <th>Configured Min</th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {creditShortfall.map((row, idx) => (
                            <Tr key={idx}>
                              <Td>{row.student_id}</Td>
                              <Td>{row.student_name}</Td>
                              <Td>{row.batch}</Td>
                              <Td>{row.semester_norm}</Td>
                              <Td fontWeight="semibold" color="red.600">{row.total_credits}</Td>
                              <Td>{row.program}</Td>
                              <Td>{row.configured_min}</Td>
                            </Tr>
                          ))}
                        </Tbody>
                      </Table>
                    </Box>
                  </>
                )}
              </VStack>
            </TabPanel>
          </TabPanels>
        </Tabs>

        {/* Force Allocate Drawer */}
        <ForceAllocateDrawer
          isOpen={forceDrawer.isOpen}
          onClose={forceDrawer.onClose}
          onConfirm={handleForceAllocate}
          cycleId={cycleId}
          scopeBatches={scopeBatches}
          isLoading={isForcing}
        />
      </VStack>
    </Box>
  );
}
