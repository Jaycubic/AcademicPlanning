// src/pages/LoadSportsAttendanceDashboard.jsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Box,
  Flex,
  Text,
  Heading,
  Card,
  CardBody,
  Button,
  IconButton,
  Input,
  InputGroup,
  InputLeftElement,
  Select,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Skeleton,
  HStack,
  VStack,
  SimpleGrid,
  Progress,
  useToast,
  useColorModeValue,
  useDisclosure,
  ButtonGroup,
  AlertDialog,
  AlertDialogBody,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogContent,
  AlertDialogOverlay,
  Spinner,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CalendarIcon,
  ArrowPathIcon,
  TrashIcon,
  CloudArrowDownIcon,
  UserGroupIcon,
  AcademicCapIcon,
  ChartBarIcon,
  ClockIcon,
} from '@heroicons/react/24/outline';
import { useNavigate } from 'react-router-dom';
import { sportsAttendanceService } from '../services/sportsAttendanceService';
import { authService } from '../services/authService';
import { AttendanceCalendar } from './SportsAttendanceDashboard';

export default function LoadSportsAttendanceDashboard() {
  const navigate = useNavigate();
  const toast = useToast();
  const currentUser = authService.getCurrentUser();

  // Colors & Theme (Matching Flame Dark Blue Sidebar theme)
  const cardBg = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const hoverRowBg = useColorModeValue('blue.50', 'gray.700');
  const tableHeaderBg = useColorModeValue('gray.50', 'gray.900');
  const textMuted = useColorModeValue('gray.600', 'gray.400');
  const primaryBlueGradient = 'linear-gradient(135deg, #1E3C72 0%, #2563eb 100%, #2A5298 50%)';

  // Data State
  const [records, setRecords] = useState([]);
  const [kpis, setKpis] = useState({
    total_records: 0,
    unique_students: 0,
    unique_courses: 0,
    average_attendance: 0,
    last_sync: null,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [limit] = useState(25);

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sportFilter, setSportFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [availableSports, setAvailableSports] = useState([]);

  // Calendar Modal State
  const {
    isOpen: isCalendarOpen,
    onOpen: openCalendarModal,
    onClose: closeCalendarModal,
  } = useDisclosure();
  const [calendarStudent, setCalendarStudent] = useState(null);
  const [calendarLoading, setCalendarLoading] = useState(false);

  // Delete Alert Dialog State
  const {
    isOpen: isDeleteOpen,
    onOpen: openDeleteDialog,
    onClose: closeDeleteDialog,
  } = useDisclosure();
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const cancelDeleteRef = useRef();

  // Search Debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load available sports courses
  useEffect(() => {
    const fetchCourses = async () => {
      try {
        const res = await sportsAttendanceService.getLoadedCourses();
        if (res?.courses) {
          setAvailableSports(res.courses);
        }
      } catch (err) {
        console.error('Failed to fetch sports courses:', err);
      }
    };
    fetchCourses();
  }, []);

  // Fetch Loaded Attendance Records
  const fetchLoadedRecords = useCallback(async () => {
    setIsLoading(true);
    try {
      const filters = {};
      if (debouncedSearch) filters.search = debouncedSearch;
      if (sportFilter) filters.sports_course = sportFilter;
      if (gradeFilter) filters.grade = gradeFilter;

      const res = await sportsAttendanceService.getLoadedAttendance(currentPage, limit, filters);
      if (res?.success) {
        setRecords(res.data || []);
        if (res.kpis) setKpis(res.kpis);
        if (res.pagination) {
          setTotalPages(res.pagination.totalPages || 1);
          setTotalRecords(res.pagination.totalRecords || 0);
        }
      }
    } catch (err) {
      console.error('Error fetching loaded sports attendance:', err);
      toast({
        title: 'Error Loading Data',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsLoading(false);
    }
  }, [currentPage, limit, debouncedSearch, sportFilter, gradeFilter, toast]);

  useEffect(() => {
    fetchLoadedRecords();
  }, [fetchLoadedRecords]);

  // Sync from Google Sheets
  const handleSyncFromSheet = async () => {
    setIsSyncing(true);
    try {
      const res = await sportsAttendanceService.syncLoadedAttendanceFromSheet();
      if (res?.success) {
        toast({
          title: 'Google Sheet Sync Successful',
          description: res.message || 'Loaded attendance synchronized and calendar dates fitted.',
          status: 'success',
          duration: 5000,
          isClosable: true,
        });
        fetchLoadedRecords();
      } else {
        toast({
          title: 'Sync Notice',
          description: res?.message || 'Sync finished with no changes.',
          status: 'warning',
          duration: 5000,
          isClosable: true,
        });
      }
    } catch (err) {
      console.error('Sync failed:', err);
      toast({
        title: 'Sync Failed',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 6000,
        isClosable: true,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // View Calendar for a student
  const handleViewCalendar = async (stuNum) => {
    setCalendarLoading(true);
    try {
      const data = await sportsAttendanceService.getStudentDetails(stuNum);
      if (data) {
        setCalendarStudent(data);
        openCalendarModal();
      }
    } catch (err) {
      console.error('Failed to load student calendar:', err);
      toast({
        title: 'Failed to load calendar',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setCalendarLoading(false);
    }
  };

  // Confirm and delete record
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await sportsAttendanceService.deleteLoadedAttendance(deleteTarget.id);
      toast({
        title: 'Record Deleted',
        description: `Loaded attendance record for ${deleteTarget.stu_num} removed and pipeline updated.`,
        status: 'info',
        duration: 4000,
      });
      closeDeleteDialog();
      setDeleteTarget(null);
      fetchLoadedRecords();
    } catch (err) {
      console.error('Failed to delete record:', err);
      toast({
        title: 'Delete Failed',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setSportFilter('');
    setGradeFilter('');
    setCurrentPage(1);
  };

  return (
    <Box minH="100vh" p={{ base: 4, md: 6 }} bg={useColorModeValue('gray.50', 'gray.900')}>
      {/* ─── Top Sub-Navigation Pills ─────────────────────────────────────────── */}
      <Flex mb={5} gap={2} flexWrap="wrap" align="center">
        <Button
          size="sm"
          variant="outline"
          borderRadius="full"
          colorScheme="blue"
          onClick={() => navigate('/sports-dashboard')}
          _hover={{ bg: 'blue.50' }}
        >
          Sports Attendance Records
        </Button>
        <Button
          size="sm"
          variant="outline"
          borderRadius="full"
          colorScheme="blue"
          onClick={() => navigate('/sports-special-exemptions')}
          _hover={{ bg: 'blue.50' }}
        >
          Special Exemptions (U Grade)
        </Button>
        <Button
          size="sm"
          borderRadius="full"
          bg={primaryBlueGradient}
          color="white"
          boxShadow="0 2px 8px rgba(37, 99, 235, 0.3)"
          _hover={{ transform: 'translateY(-1px)' }}
          _active={{ transform: 'translateY(0)' }}
        >
          Load Sports Attendance
        </Button>
        <Button
          size="sm"
          variant="outline"
          borderRadius="full"
          colorScheme="gray"
          onClick={() => navigate('/sports-override-logs')}
        >
          Attendance Override Logs
        </Button>
      </Flex>

      {/* ─── Header & Action Bar ─────────────────────────────────────────────── */}
      <Flex justify="space-between" align={{ base: 'flex-start', md: 'center' }} mb={5} direction={{ base: 'column', md: 'row' }} gap={4}>
        <Box>
          <Heading size="lg" color={useColorModeValue('gray.800', 'white')}>
            Load Sports Attendance
          </Heading>
          <Text fontSize="sm" color={textMuted} mt={1}>
            Import and synchronize off-campus sports attendance from Google Sheet with background date prediction.
          </Text>
        </Box>

        <HStack spacing={3}>
          <Button
            leftIcon={<ArrowPathIcon style={{ width: '18px', height: '18px' }} />}
            variant="outline"
            size="md"
            onClick={fetchLoadedRecords}
            isLoading={isLoading}
          >
            Refresh
          </Button>

          <Button
            leftIcon={isSyncing ? <Spinner size="sm" /> : <CloudArrowDownIcon style={{ width: '20px', height: '20px' }} />}
            bg={primaryBlueGradient}
            color="white"
            size="md"
            px={5}
            fontWeight="bold"
            boxShadow="0 4px 12px rgba(37, 99, 235, 0.25)"
            _hover={{ transform: 'translateY(-1px)', boxShadow: '0 6px 16px rgba(37, 99, 235, 0.35)' }}
            _active={{ transform: 'translateY(0)' }}
            onClick={handleSyncFromSheet}
            isLoading={isSyncing}
            loadingText="Syncing from Google Sheet..."
          >
            Sync from Google Sheet
          </Button>
        </HStack>
      </Flex>

      {/* ─── Metric / Summary KPI Cards ──────────────────────────────────────── */}
      <SimpleGrid columns={{ base: 1, sm: 2, lg: 4 }} spacing={4} mb={5}>
        <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm">
          <CardBody p={5}>
            <Flex justify="space-between" align="center">
              <Box>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                  Loaded Records
                </Text>
                <Heading size="lg" color="blue.700" mt={1}>
                  {kpis.total_records}
                </Heading>
                <Text fontSize="xs" color={textMuted} mt={1}>
                  Total offline course entries
                </Text>
              </Box>
              <Box p={3} borderRadius="xl" bg="blue.50" color="blue.600">
                <AcademicCapIcon style={{ width: '26px', height: '26px' }} />
              </Box>
            </Flex>
          </CardBody>
        </Card>

        <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm">
          <CardBody p={5}>
            <Flex justify="space-between" align="center">
              <Box>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                  Unique Students
                </Text>
                <Heading size="lg" color="blue.600" mt={1}>
                  {kpis.unique_students}
                </Heading>
                <Text fontSize="xs" color={textMuted} mt={1}>
                  Distinct enrolled students
                </Text>
              </Box>
              <Box p={3} borderRadius="xl" bg="blue.50" color="blue.600">
                <UserGroupIcon style={{ width: '26px', height: '26px' }} />
              </Box>
            </Flex>
          </CardBody>
        </Card>

        <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm">
          <CardBody p={5}>
            <Flex justify="space-between" align="center">
              <Box>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                  Average Attendance
                </Text>
                <Heading size="lg" color="blue.700" mt={1}>
                  {kpis.average_attendance}%
                </Heading>
                <Text fontSize="xs" color={textMuted} mt={1}>
                  Overall average across entries
                </Text>
              </Box>
              <Box p={3} borderRadius="xl" bg="blue.50" color="blue.600">
                <ChartBarIcon style={{ width: '26px', height: '26px' }} />
              </Box>
            </Flex>
          </CardBody>
        </Card>

        <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm">
          <CardBody p={5}>
            <Flex justify="space-between" align="center">
              <Box>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                  Last Synchronized
                </Text>
                <Text fontSize="md" fontWeight="bold" color="blue.800" mt={2} noOfLines={1}>
                  {kpis.last_sync ? new Date(kpis.last_sync).toLocaleString() : 'Never'}
                </Text>
                <Text fontSize="xs" color={textMuted} mt={1}>
                  Google Sheet: LoadSportsAttendance
                </Text>
              </Box>
              <Box p={3} borderRadius="xl" bg="blue.50" color="blue.600">
                <ClockIcon style={{ width: '26px', height: '26px' }} />
              </Box>
            </Flex>
          </CardBody>
        </Card>
      </SimpleGrid>

      {/* ─── Search & Filters Bar ────────────────────────────────────────────── */}
      <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm" mb={5}>
        <CardBody p={4}>
          <Flex direction={{ base: 'column', md: 'row' }} gap={3} align={{ base: 'stretch', md: 'center' }} flexWrap="wrap">
            {/* Search Input */}
            <InputGroup maxW={{ base: '100%', md: '300px' }}>
              <InputLeftElement pointerEvents="none">
                <MagnifyingGlassIcon style={{ width: '18px', height: '18px', color: '#9CA3AF' }} />
              </InputLeftElement>
              <Input
                placeholder="Search student, ID, or course..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                borderRadius="lg"
                size="md"
              />
            </InputGroup>

            {/* Sport Course Filter */}
            <Select
              placeholder="All Sports Courses"
              maxW={{ base: '100%', md: '250px' }}
              value={sportFilter}
              onChange={(e) => {
                setSportFilter(e.target.value);
                setCurrentPage(1);
              }}
              borderRadius="lg"
              size="md"
            >
              {availableSports.map((sport) => (
                <option key={sport} value={sport}>
                  {sport}
                </option>
              ))}
            </Select>

            {/* Grade Filter */}
            <Select
              placeholder="All Grades (S / U)"
              maxW={{ base: '100%', md: '180px' }}
              value={gradeFilter}
              onChange={(e) => {
                setGradeFilter(e.target.value);
                setCurrentPage(1);
              }}
              borderRadius="lg"
              size="md"
            >
              <option value="S">Grade S (Satisfactory / ≥75%)</option>
              <option value="U">Grade U (Unsatisfactory / &lt;75%)</option>
            </Select>

            {/* Reset Filters */}
            {(searchInput || sportFilter || gradeFilter) && (
              <Button
                leftIcon={<XMarkIcon style={{ width: '16px', height: '16px' }} />}
                variant="ghost"
                colorScheme="gray"
                size="md"
                onClick={handleResetFilters}
              >
                Clear
              </Button>
            )}

            <Text ml="auto" fontSize="sm" color={textMuted} alignSelf="center">
              Showing {records.length} of {totalRecords} records
            </Text>
          </Flex>
        </CardBody>
      </Card>

      {/* ─── Loaded Records Table ────────────────────────────────────────────── */}
      <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm" overflow="hidden" mb={5}>
        <Box overflowX="auto">
          <Table variant="simple" size="md">
            <Thead bg={tableHeaderBg}>
              <Tr>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase">Student</Th>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase">Sport Course & Coach</Th>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase" textAlign="center">Attended (P)</Th>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase" textAlign="center">Absent (A)</Th>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase" textAlign="center">Total Sessions</Th>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase" textAlign="center">Attendance %</Th>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase" textAlign="center">Grade</Th>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase">Sync Time</Th>
                <Th color={textMuted} fontSize="xs" textTransform="uppercase" textAlign="center">Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {isLoading ? (
                [...Array(6)].map((_, i) => (
                  <Tr key={i}>
                    <Td><Skeleton height="20px" width="140px" mb={1} /><Skeleton height="14px" width="90px" /></Td>
                    <Td><Skeleton height="20px" width="180px" mb={1} /><Skeleton height="14px" width="100px" /></Td>
                    <Td textAlign="center"><Skeleton height="20px" width="40px" mx="auto" /></Td>
                    <Td textAlign="center"><Skeleton height="20px" width="40px" mx="auto" /></Td>
                    <Td textAlign="center"><Skeleton height="20px" width="40px" mx="auto" /></Td>
                    <Td textAlign="center"><Skeleton height="20px" width="80px" mx="auto" /></Td>
                    <Td textAlign="center"><Skeleton height="20px" width="50px" mx="auto" /></Td>
                    <Td><Skeleton height="18px" width="110px" /></Td>
                    <Td textAlign="center"><Skeleton height="32px" width="90px" mx="auto" /></Td>
                  </Tr>
                ))
              ) : records.length === 0 ? (
                <Tr>
                  <Td colSpan={9} textAlign="center" py={12}>
                    <VStack spacing={3}>
                      <CloudArrowDownIcon style={{ width: '40px', height: '40px', color: '#9CA3AF' }} />
                      <Text fontSize="md" fontWeight="medium" color={textMuted}>
                        No loaded sports attendance records found.
                      </Text>
                      <Text fontSize="xs" color={textMuted}>
                        Click &ldquo;Sync from Google Sheet&rdquo; to pull the latest offline attendance from Google Sheet.
                      </Text>
                    </VStack>
                  </Td>
                </Tr>
              ) : (
                records.map((r) => {
                  const pct = parseFloat(r.attendance_percentage || 0);
                  const isSatisfactory = pct >= 75;

                  return (
                    <Tr key={r.id} _hover={{ bg: hoverRowBg }} transition="background 0.15s ease">
                      {/* Student Info */}
                      <Td>
                        <VStack align="start" spacing={0.5}>
                          <Text fontWeight="semibold" fontSize="sm" color={useColorModeValue('gray.800', 'white')}>
                            {r.student_name || r.stu_num}
                          </Text>
                          <Text fontSize="xs" color="gray.500" fontFamily="mono">
                            {r.stu_num}
                          </Text>
                        </VStack>
                      </Td>

                      {/* Sport Course */}
                      <Td>
                        <VStack align="start" spacing={0.5}>
                          <Text fontSize="sm" fontWeight="medium" color="blue.700">
                            {r.sports_course}
                          </Text>
                          <Text fontSize="xs" color="gray.500">
                            {r.coach_name || 'Coach'} • Term {r.term || 1}
                          </Text>
                        </VStack>
                      </Td>

                      {/* Attended (P) */}
                      <Td textAlign="center">
                        <Badge colorScheme="green" px={2} py={0.5} borderRadius="md" fontSize="xs">
                          {r.attended_count} P
                        </Badge>
                      </Td>

                      {/* Absent (A) */}
                      <Td textAlign="center">
                        <Badge colorScheme="gray" px={2} py={0.5} borderRadius="md" fontSize="xs">
                          {r.absent_count} A
                        </Badge>
                      </Td>

                      {/* Total Sessions */}
                      <Td textAlign="center">
                        <Text fontSize="sm" fontWeight="medium">
                          {r.total_sessions}
                        </Text>
                      </Td>

                      {/* Attendance % */}
                      <Td textAlign="center" minW="130px">
                        <VStack spacing={1} align="center">
                          <Text fontSize="sm" fontWeight="bold" color={isSatisfactory ? 'green.600' : 'orange.600'}>
                            {pct.toFixed(1)}%
                          </Text>
                          <Progress
                            value={pct}
                            size="xs"
                            width="90px"
                            borderRadius="full"
                            colorScheme={isSatisfactory ? 'green' : 'orange'}
                          />
                        </VStack>
                      </Td>

                      {/* Calculated Grade */}
                      <Td textAlign="center">
                        <Badge
                          colorScheme={isSatisfactory ? 'green' : 'orange'}
                          fontSize="xs"
                          px={2.5}
                          py={0.5}
                          borderRadius="full"
                        >
                          Grade {r.calculated_grade || (isSatisfactory ? 'S' : 'U')}
                        </Badge>
                      </Td>

                      {/* Synced Time */}
                      <Td>
                        <Text fontSize="xs" color={textMuted}>
                          {r.synced_at ? new Date(r.synced_at).toLocaleString() : 'N/A'}
                        </Text>
                        <Text fontSize="2xs" color="gray.400">
                          via {r.synced_by || 'GoogleSheet'}
                        </Text>
                      </Td>

                      {/* Actions */}
                      <Td textAlign="center">
                        <HStack spacing={2} justify="center">
                          <Button
                            size="xs"
                            leftIcon={<CalendarIcon style={{ width: '14px', height: '14px' }} />}
                            colorScheme="blue"
                            variant="outline"
                            onClick={() => handleViewCalendar(r.stu_num)}
                            isLoading={calendarLoading}
                          >
                            Calendar
                          </Button>

                          <IconButton
                            size="xs"
                            icon={<TrashIcon style={{ width: '14px', height: '14px' }} />}
                            colorScheme="red"
                            variant="ghost"
                            aria-label="Delete Record"
                            onClick={() => {
                              setDeleteTarget(r);
                              openDeleteDialog();
                            }}
                          />
                        </HStack>
                      </Td>
                    </Tr>
                  );
                })
              )}
            </Tbody>
          </Table>
        </Box>

        {/* ─── Pagination Footer ──────────────────────────────────────────────── */}
        <Flex justify="space-between" align="center" px={6} py={4} borderTop="1px" borderColor={borderColor}>
          <Text fontSize="xs" color={textMuted}>
            Page {currentPage} of {totalPages} ({totalRecords} records)
          </Text>
          <ButtonGroup size="sm" isAttached variant="outline">
            <IconButton
              icon={<ChevronLeftIcon style={{ width: '16px', height: '16px' }} />}
              onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
              isDisabled={currentPage <= 1 || isLoading}
              aria-label="Previous Page"
            />
            <Button minW="70px" pointerEvents="none">
              {currentPage} / {totalPages}
            </Button>
            <IconButton
              icon={<ChevronRightIcon style={{ width: '16px', height: '16px' }} />}
              onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
              isDisabled={currentPage >= totalPages || isLoading}
              aria-label="Next Page"
            />
          </ButtonGroup>
        </Flex>
      </Card>

      {/* ─── Calendar Preview Modal ──────────────────────────────────────────── */}
      {calendarStudent && (
        <AttendanceCalendar
          studentDetails={calendarStudent}
          isOpen={isCalendarOpen}
          onClose={closeCalendarModal}
          onDataRefresh={fetchLoadedRecords}
        />
      )}

      {/* ─── Delete Confirmation Dialog ─────────────────────────────────────── */}
      <AlertDialog
        isOpen={isDeleteOpen}
        leastDestructiveRef={cancelDeleteRef}
        onClose={closeDeleteDialog}
        isCentered
      >
        <AlertDialogOverlay>
          <AlertDialogContent borderRadius="xl">
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              Remove Loaded Attendance Record
            </AlertDialogHeader>
            <AlertDialogBody>
              Are you sure you want to remove the loaded attendance record for student{' '}
              <strong>{deleteTarget?.student_name || deleteTarget?.stu_num}</strong> in{' '}
              <strong>{deleteTarget?.sports_course}</strong>?
              <Text fontSize="xs" color="gray.500" mt={2}>
                Upon removal, the student&apos;s attendance pipeline will automatically rebuild back to standard biometric records.
              </Text>
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelDeleteRef} onClick={closeDeleteDialog} size="sm">
                Cancel
              </Button>
              <Button
                colorScheme="red"
                onClick={handleConfirmDelete}
                ml={3}
                size="sm"
                isLoading={isDeleting}
              >
                Delete Record
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Box>
  );
}
