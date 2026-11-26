// src/components/SportsStudentUniqueSchedule.jsx
import React, { useState, useEffect } from 'react';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  IconButton,
  useDisclosure,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  useBreakpointValue,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Stack,
  Spinner,
  Tooltip,
  HStack,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  VStack,
  Checkbox,
  Skeleton,
  Button,
  ButtonGroup,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  SimpleGrid,
  Badge,
  Heading,
  Radio,
  RadioGroup,
  Select,
  Textarea,
  Alert,
  AlertIcon,
  FormLabel,
  FormControl,
  Divider,
  Tag,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon,
  FunnelIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CalendarIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { sportsStudentUniqueScheduleService } from '../services/sportsStudentUniqueScheduleService';
import { authService } from '../../../services/authService';

// Shimmer Animation
const Shimmer = () => (
  <Box
    position="absolute"
    top={0}
    left="-150%"
    height="100%"
    width="150%"
    background="linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)"
    animation="shimmer 2s infinite"
  />
);

const SkeletonRow = () => (
  <Tr>
    {[...Array(7)].map((_, i) => (
      <Td key={i} borderColor="gray.200">
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="20px" />
          <Shimmer />
        </Box>
      </Td>
    ))}
  </Tr>
);

const SkeletonMobileCard = () => (
  <Card p={4} mb={4}>
    <VStack align="start" spacing={3}>
      <Skeleton height="16px" width="70%" />
      <Skeleton height="14px" width="60%" />
      <Skeleton height="14px" width="80%" />
      <Skeleton height="14px" width="50%" />
      <Skeleton height="32px" width="40px" borderRadius="full" />
    </VStack>
  </Card>
);

const formatTerm = (term) => {
  const num = parseFloat(term);
  return isNaN(num) ? 'N/A' : Math.floor(num).toString();
};

const REASON_CATEGORIES = [
  { code: 'WEATHER', label: 'Weather (Rain / Extreme Heat / Ground Wet)' },
  { code: 'FACILITY_UNAVAILABLE', label: 'Facility / Ground Unavailable / Maintenance' },
  { code: 'FACULTY_ABSENT', label: 'Coach / Faculty Leave or Emergency' },
  { code: 'MEDICAL_EXEMPTION', label: 'Medical Exemption / Excused Sick Leave' },
  { code: 'EVENT_DUTY', label: 'University Representation / Tournament Duty' },
  { code: 'HOLIDAY', label: 'Holiday / Campus Closure' },
  { code: 'SPORTS_CLASS_ENDED', label: 'Sports Class Ended (Term / Season Over)' },
  { code: 'OTHER', label: 'Other Administrative Reason' },
];

const REASON_LABELS = REASON_CATEGORIES.reduce((acc, r) => {
  acc[r.code] = r.label;
  return acc;
}, {});

// Calendar Component with Individual & Class-Wide Cancellation Support
const ScheduleCalendar = ({ record, schedule: propSchedule, studentName: propStudentName, isOpen, onClose }) => {
  const currentRecord = record || { schedule: propSchedule, student_name: propStudentName };
  const schedule = currentRecord?.schedule;
  const studentName = currentRecord?.student_name || 'Unknown Student';
  const sportsCourse = currentRecord?.sports_course;
  const term = currentRecord?.term;
  const stuNum = currentRecord?.stu_num;

  const [cancellations, setCancellations] = useState([]);
  const [selectedDateForCancel, setSelectedDateForCancel] = useState(null);
  const [selectedDateDays, setSelectedDateDays] = useState([]);
  const [cancellationScope, setCancellationScope] = useState('INDIVIDUAL');
  const [reasonCategory, setReasonCategory] = useState('WEATHER');
  const [reasonDetails, setReasonDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [revertTarget, setRevertTarget] = useState(null);
  const [isReverting, setIsReverting] = useState(false);

  const toast = useToast();
  const currentUser = authService.getCurrentUser();
  const allowedRoles = ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'];
  const canManageCancellations = currentUser && allowedRoles.includes(currentUser.role);

  const fetchCancellations = async () => {
    if (!sportsCourse || term === undefined) return;
    try {
      const data = await sportsStudentUniqueScheduleService.getCancellations({
        sports_course: sportsCourse,
        term: term,
        stu_num: stuNum,
      });
      setCancellations(data || []);
    } catch (err) {
      console.error('Failed to load cancellations:', err);
    }
  };

  useEffect(() => {
    if (isOpen && currentRecord) {
      fetchCancellations();
    }
  }, [isOpen, sportsCourse, term, stuNum]);

  if (!schedule || Object.keys(schedule).length === 0) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} size="xl" position="fixed">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>No Schedule Available</ModalHeader>
          <ModalCloseButton />
          <ModalBody>No scheduled dates found.</ModalBody>
        </ModalContent>
      </Modal>
    );
  }

  // Map cancellations by punchdate ('DD-MM-YYYY')
  const cancellationMap = cancellations.reduce((acc, c) => {
    acc[c.punchdate] = c;
    return acc;
  }, {});

  // Parse dates to extract unique months and build calendar data
  const allDates = [];
  const dateToDays = {};
  Object.entries(schedule).forEach(([day, dates]) => {
    dates.forEach(dateStr => {
      const [dayNum, month, year] = dateStr.split('-').map(Number);
      allDates.push({ day: dayNum, month: month - 1, year }); // JS months 0-indexed
      const key = `${String(dayNum).padStart(2, '0')}-${String(month).padStart(2, '0')}-${year}`;
      if (!dateToDays[key]) dateToDays[key] = [];
      dateToDays[key].push(day);
    });
  });

  const uniqueMonths = [...new Set(allDates.map(d => `${d.year}-${String(d.month + 1).padStart(2, '0')}`))].sort();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const getDaysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year, month) => new Date(year, month, 1).getDay();

  const handleDateClick = (dateStr, daysForDate) => {
    if (!canManageCancellations) return;
    const existing = cancellationMap[dateStr];
    if (existing) {
      setRevertTarget(existing);
    } else {
      setSelectedDateForCancel(dateStr);
      setSelectedDateDays(daysForDate);
      setCancellationScope('INDIVIDUAL');
      setReasonCategory('WEATHER');
      setReasonDetails('');
    }
  };

  const handleConfirmCancellation = async () => {
    if (!selectedDateForCancel) return;
    if (!reasonCategory) {
      toast({ title: 'Please select a reason category', status: 'warning', duration: 2500 });
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = {
        cancellation_scope: cancellationScope,
        sports_course: sportsCourse,
        term: term,
        cancellation_date: selectedDateForCancel,
        time_slot: currentRecord?.time_slot,
        stu_num: stuNum,
        student_name: currentRecord?.student_name,
        coach_name: currentRecord?.coach_name,
        reason_category: reasonCategory,
        reason_details: reasonDetails,
      };

      const result = await sportsStudentUniqueScheduleService.cancelClass(payload);
      toast({
        title: 'Class Cancelled',
        description: result?.message || 'Class cancelled. Attendance builder will skip this date and exclude from counts.',
        status: 'success',
        duration: 4000,
        isClosable: true,
      });
      setSelectedDateForCancel(null);
      await fetchCancellations();
    } catch (error) {
      const msg = error.response?.data?.message || error.message;
      toast({ title: 'Cancellation Failed', description: msg, status: 'error', duration: 4000 });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmRevert = async () => {
    if (!revertTarget) return;
    setIsReverting(true);
    try {
      const payload = {
        cancellation_id: revertTarget.id,
      };
      const result = await sportsStudentUniqueScheduleService.revertCancellation(payload);
      toast({
        title: 'Class Restored',
        description: result?.message || 'Cancellation reverted. Session will be accounted for in attendance.',
        status: 'success',
        duration: 4000,
        isClosable: true,
      });
      setRevertTarget(null);
      await fetchCancellations();
    } catch (error) {
      const msg = error.response?.data?.message || error.message;
      toast({ title: 'Restore Failed', description: msg, status: 'error', duration: 4000 });
    } finally {
      setIsReverting(false);
    }
  };

  const renderMonthCalendar = (year, month) => {
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);
    const monthDates = allDates.filter(d => d.year === year && d.month === month).map(d => d.day);
    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      days.push(day);
    }

    return (
      <Box key={`${year}-${month}`} mb={6} p={3} border="1px solid" borderColor="gray.200" borderRadius="md" bg="gray.50">
        <Heading size="xs" mb={3} textAlign="center" color="gray.700" bg="white" py={1.5} borderRadius="md" border="1px solid" borderColor="gray.100">
          {monthNames[month]} {year}
        </Heading>
        <SimpleGrid columns={7} spacing={1} textAlign="center">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
            <Text key={day} fontWeight="bold" color="gray.600" fontSize="xs">
              {day}
            </Text>
          ))}
          {days.map((day, idx) => {
            if (day === null) {
              return <Box key={idx} h={7} />;
            }
            const dateStr = `${String(day).padStart(2, '0')}-${String(month + 1).padStart(2, '0')}-${year}`;
            const daysForDate = dateToDays[dateStr] || [];
            const isScheduled = daysForDate.length > 0;
            const cancellation = cancellationMap[dateStr];
            const isCancelled = Boolean(cancellation);

            let badgeBg = isScheduled ? 'green.500' : 'gray.200';
            let badgeColor = isScheduled ? 'white' : 'gray.600';
            let badgeText = day;
            let textDecoration = 'none';

            if (isCancelled) {
              badgeBg = '#ED8936';
              badgeColor = 'white';
              badgeText = `${day} 🚫`;
              textDecoration = 'line-through';
            }

            const badge = (
              <Badge
                variant="solid"
                py={1}
                px={2}
                borderRadius="md"
                fontSize="xs"
                bg={badgeBg}
                color={badgeColor}
                textDecoration={textDecoration}
                cursor={isScheduled && canManageCancellations ? 'pointer' : 'default'}
                _hover={isScheduled && canManageCancellations ? { opacity: 0.8, transform: 'scale(1.08)' } : {}}
                transition="all 0.15s"
                onClick={isScheduled ? () => handleDateClick(dateStr, daysForDate) : undefined}
                minW="28px"
                textAlign="center"
              >
                {badgeText}
              </Badge>
            );

            if (!isScheduled) {
              return <Box key={idx} h={7} display="flex" alignItems="center" justifyContent="center">{badge}</Box>;
            }

            let tooltipText = '';
            if (isCancelled) {
              const scopeText = cancellation.cancellation_scope === 'ALL' ? 'ALL students in class' : `Student ${cancellation.stu_num || studentName}`;
              tooltipText = `🚫 Class Cancelled (${scopeText})\nReason: ${REASON_LABELS[cancellation.reason_category] || cancellation.reason_category}${cancellation.reason_details ? `\nDetails: ${cancellation.reason_details}` : ''}\nBy: ${cancellation.cancelled_by_username || 'Staff'}\n(Skipped in Attendance & Excel)\n\nClick to restore / un-cancel class`;
            } else {
              tooltipText = `${dateStr} (${daysForDate.join(', ')})\nTime Slot: ${currentRecord?.time_slot || 'N/A'}${canManageCancellations ? '\n\nClick to cancel class (individual or class-wide)' : ''}`;
            }

            return (
              <Tooltip
                key={idx}
                label={tooltipText}
                hasArrow
                placement="top"
                bg={isCancelled ? 'orange.800' : 'gray.700'}
                color="white"
                fontSize="xs"
                whiteSpace="pre-line"
              >
                <Box h={7} display="flex" alignItems="center" justifyContent="center">
                  {badge}
                </Box>
              </Tooltip>
            );
          })}
        </SimpleGrid>
      </Box>
    );
  };

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} size="3xl" position="fixed" scrollBehavior="inside">
        <ModalOverlay />
        <ModalContent maxW="900px">
          <ModalHeader pb={1}>
            <Flex justify="space-between" align="center" flexWrap="wrap" gap={2}>
              <Box>
                <Text fontSize="lg" fontWeight="bold">{studentName} - Sports Schedule</Text>
                <Text fontSize="xs" color="gray.500" fontWeight="normal">
                  ID: {stuNum || 'N/A'} · Course: {sportsCourse || 'N/A'} · Term {formatTerm(term)} · Slot: {currentRecord?.time_slot || 'N/A'}
                </Text>
              </Box>
            </Flex>
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody p={6}>
            {/* Legend & Instructions */}
            <Box mb={4} p={3} bg="blue.50" borderRadius="md" border="1px solid" borderColor="blue.100">
              <HStack spacing={4} justify="center" flexWrap="wrap" mb={1}>
                <HStack spacing={1}>
                  <Badge bg="green.500" color="white" px={2} py={0.5} borderRadius="sm">15</Badge>
                  <Text fontSize="xs" fontWeight="semibold">Scheduled Class (Active)</Text>
                </HStack>
                <HStack spacing={1}>
                  <Badge bg="#ED8936" color="white" px={2} py={0.5} borderRadius="sm" textDecoration="line-through">15 🚫</Badge>
                  <Text fontSize="xs" fontWeight="semibold">Cancelled Class (Excluded)</Text>
                </HStack>
                <HStack spacing={1}>
                  <Badge bg="gray.200" color="gray.600" px={2} py={0.5} borderRadius="sm">15</Badge>
                  <Text fontSize="xs" fontWeight="semibold">Non-Scheduled Day</Text>
                </HStack>
              </HStack>
              {canManageCancellations && (
                <Text fontSize="xs" color="blue.700" textAlign="center" mt={1}>
                  💡 <strong>Tip:</strong> Click on any green scheduled date to cancel a class for this individual student or for all students. Click any orange 🚫 date to restore the class.
                </Text>
              )}
            </Box>

            <VStack spacing={4} align="stretch">
              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                {uniqueMonths.map(m => {
                  const [year, monthStr] = m.split('-');
                  return renderMonthCalendar(Number(year), Number(monthStr) - 1);
                })}
              </SimpleGrid>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onClick={onClose}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Cancel Class Modal */}
      <Modal isOpen={!!selectedDateForCancel} onClose={() => setSelectedDateForCancel(null)} size="lg" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader bg="orange.50" borderTopRadius="md" borderBottom="1px solid" borderColor="orange.100">
            <Flex align="center" gap={2}>
              <Text fontSize="md" fontWeight="bold" color="orange.800">
                🚫 Cancel Sports Class - {selectedDateForCancel}
              </Text>
            </Flex>
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody py={4}>
            <VStack spacing={4} align="stretch">
              {/* Context info banner */}
              <Box p={3} bg="gray.50" borderRadius="md" border="1px solid" borderColor="gray.200">
                <SimpleGrid columns={2} spacing={2} fontSize="xs">
                  <Text><strong>Student:</strong> {studentName} ({stuNum})</Text>
                  <Text><strong>Course:</strong> {sportsCourse}</Text>
                  <Text><strong>Term:</strong> Term {formatTerm(term)}</Text>
                  <Text><strong>Time Slot:</strong> {currentRecord?.time_slot || 'N/A'}</Text>
                  <Text><strong>Day(s):</strong> {selectedDateDays.join(', ')}</Text>
                  <Text><strong>Coach:</strong> {currentRecord?.coach_name || 'N/A'}</Text>
                </SimpleGrid>
              </Box>

              {/* Cancellation Scope Selection */}
              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="bold">Cancellation Scope</FormLabel>
                <RadioGroup value={cancellationScope} onChange={setCancellationScope}>
                  <VStack align="stretch" spacing={2.5}>
                    <Box p={2.5} border="1px solid" borderColor={cancellationScope === 'INDIVIDUAL' ? 'blue.400' : 'gray.200'} borderRadius="md" bg={cancellationScope === 'INDIVIDUAL' ? 'blue.50' : 'white'}>
                      <Radio value="INDIVIDUAL" colorScheme="blue">
                        <Text fontSize="sm" fontWeight="semibold">Cancel for THIS STUDENT ONLY (Individual)</Text>
                      </Radio>
                      <Text fontSize="xs" color="gray.600" pl={6} mt={0.5}>
                        Only excuses / cancels this date for {studentName}. Other students in this course will still have class. This session will be removed from this student's attendance & total count.
                      </Text>
                    </Box>

                    <Box p={2.5} border="1px solid" borderColor={cancellationScope === 'ALL' ? 'orange.400' : 'gray.200'} borderRadius="md" bg={cancellationScope === 'ALL' ? 'orange.50' : 'white'}>
                      <Radio value="ALL" colorScheme="orange">
                        <Text fontSize="sm" fontWeight="semibold" color="orange.800">Cancel for ALL STUDENTS in this Class (Class-Wide)</Text>
                      </Radio>
                      <Text fontSize="xs" color="gray.600" pl={6} mt={0.5}>
                        Cancels this session for <strong>every student</strong> enrolled in {sportsCourse} (e.g. heavy rain, coach leave, ground maintenance). This date is skipped in attendance build and removed from total class count and Excel reports.
                      </Text>
                    </Box>
                  </VStack>
                </RadioGroup>
              </FormControl>

              <Divider />

              {/* Reason Category Selection */}
              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="bold">Reason Category</FormLabel>
                <Select
                  size="sm"
                  value={reasonCategory}
                  onChange={e => setReasonCategory(e.target.value)}
                >
                  {REASON_CATEGORIES.map(rc => (
                    <option key={rc.code} value={rc.code}>{rc.label}</option>
                  ))}
                </Select>
              </FormControl>

              {/* Reason Details */}
              <FormControl>
                <FormLabel fontSize="sm" fontWeight="bold">Optional Notes / Reason Details</FormLabel>
                <Textarea
                  size="sm"
                  placeholder="Provide specific notes or context (e.g., Heavy rain flooded field, Student representing college in badminton meet, etc.)..."
                  value={reasonDetails}
                  onChange={e => setReasonDetails(e.target.value)}
                  rows={3}
                />
              </FormControl>

              <Alert status="info" fontSize="xs" borderRadius="md">
                <AlertIcon />
                Once cancelled, the attendance builder will skip this date. It will not be marked as Present or Absent and will be completely removed from the total classes denominator and Excel exports.
              </Alert>
            </VStack>
          </ModalBody>
          <ModalFooter bg="gray.50" borderBottomRadius="md">
            <Button variant="ghost" mr={3} onClick={() => setSelectedDateForCancel(null)} isDisabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              colorScheme="orange"
              onClick={handleConfirmCancellation}
              isLoading={isSubmitting}
              loadingText="Cancelling..."
            >
              Confirm Class Cancellation
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Revert / Restore Class Modal */}
      <Modal isOpen={!!revertTarget} onClose={() => setRevertTarget(null)} size="md" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader bg="green.50" borderTopRadius="md">
            <Text fontSize="md" fontWeight="bold" color="green.800">
              ↩️ Restore Cancelled Class - {revertTarget?.punchdate}
            </Text>
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody py={4}>
            <VStack spacing={3} align="stretch">
              <Alert status="warning" fontSize="xs" borderRadius="md">
                <AlertIcon />
                This session was previously cancelled with scope: <strong>{revertTarget?.cancellation_scope === 'ALL' ? 'ALL Students in Class' : 'Individual Student'}</strong>.
              </Alert>
              <Box p={3} bg="gray.50" borderRadius="md" border="1px solid" borderColor="gray.200" fontSize="xs">
                <Text><strong>Course:</strong> {revertTarget?.sports_course}</Text>
                <Text><strong>Reason:</strong> {REASON_LABELS[revertTarget?.reason_category] || revertTarget?.reason_category}</Text>
                {revertTarget?.reason_details && <Text><strong>Notes:</strong> {revertTarget.reason_details}</Text>}
                <Text><strong>Cancelled By:</strong> {revertTarget?.cancelled_by_username || 'Staff'}</Text>
              </Box>
              <Text fontSize="sm" color="gray.700">
                Are you sure you want to restore this class? Attendance will be automatically recalculated and this session will be restored back into the attendance schedule.
              </Text>
            </VStack>
          </ModalBody>
          <ModalFooter bg="gray.50" borderBottomRadius="md">
            <Button variant="ghost" mr={3} onClick={() => setRevertTarget(null)} isDisabled={isReverting}>
              Cancel
            </Button>
            <Button
              colorScheme="green"
              onClick={handleConfirmRevert}
              isLoading={isReverting}
              loadingText="Restoring..."
            >
              Restore Class Session
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
};

function SportsStudentUniqueSchedule() {
  const [scheduleData, setScheduleData] = useState({
    data: [],
    total: 0,
    page: 1,
    pages: 1,
    filters: { terms: [], coaches: [] },
  });
  const [isLoading, setIsLoading] = useState(true);
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const [sportsCourseFilter, setSportsCourseFilter] = useState('');
  const [termFilter, setTermFilter] = useState('');
  const [coachNameFilter, setCoachNameFilter] = useState('');
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [selectedRecord, setSelectedRecord] = useState(null);
  const { isOpen, onOpen, onClose } = useDisclosure();
  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setCurrentPage(1);
  }, [globalFilters, sportsCourseFilter, termFilter, coachNameFilter, sortField, sortDir]);

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const data = await sportsStudentUniqueScheduleService.getAll(
          currentPage,
          50,
          globalFilters.search,
          sportsCourseFilter,
          sortField,
          sortDir,
          termFilter,
          coachNameFilter
        );
        setScheduleData(data);
      } catch (error) {
        toast({
          title: 'Error loading data',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        setIsLoading(false);
        setLoadingFilters({});
      }
    };
    fetchData();
  }, [currentPage, globalFilters, sportsCourseFilter, termFilter, coachNameFilter, sortField, sortDir, toast]);

  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
  const goToNextPage = () => { if (currentPage < scheduleData.pages) setCurrentPage(currentPage + 1); };

  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };

  const handleScheduleClick = (record) => {
    setSelectedRecord(record);
    onOpen();
  };

  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);

    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));
      const timer = setTimeout(async () => {
        try {
          const vals = await sportsStudentUniqueScheduleService.getUniqueSportsCourses(filterText);
          const sorted = vals.sort((a, b) => a.localeCompare(b));
          setFilteredValues(sorted);
        } catch (error) {
          console.error(`Error fetching filtered unique for ${column}:`, error);
        }
      }, 300);
      return () => clearTimeout(timer);
    }, [filterText]);

    const handleSelectAll = () => {
      const loadObj = filteredValues.reduce((acc, val) => ({ ...acc, [val]: true }), {});
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      const fullFiltered = filteredValues;
      if (blanksMatch) fullFiltered.push('');
      setSportsCourseFilter(fullFiltered.join(','));
    };

    const handleClear = () => {
      setLoadingFilters(prev => ({ ...prev, [column]: {} }));
      setSportsCourseFilter('');
    };

    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
        <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
        <Input placeholder="Search" size="sm" value={filterText} onChange={e => setFilterText(e.target.value)} />
        <Flex justify="space-between" align="center">
          <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
          <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
          <Text fontSize="sm">{filteredValues.length + (blanksMatch ? 1 : 0)}</Text>
        </Flex>
        <Box height="150px" overflowY="auto" border="1px solid" borderColor="gray.200" borderRadius="md" p={1}>
          {blanksMatch && (
            <Flex align="center" p={1}>
              <Checkbox isChecked={sportsCourseFilter.includes('')} onChange={e => {
                if (e.target.checked) {
                  setSportsCourseFilter(sportsCourseFilter ? `${sportsCourseFilter},` : '');
                } else {
                  setSportsCourseFilter(sportsCourseFilter.replace(/,*$/, ''));
                }
              }}>
                (Blanks)
              </Checkbox>
              {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
            </Flex>
          )}
          {filteredValues.map(val => (
            <Flex key={val} align="center" p={1}>
              <Checkbox isChecked={sportsCourseFilter.includes(val)} onChange={e => {
                if (e.target.checked) {
                  setSportsCourseFilter(sportsCourseFilter ? `${sportsCourseFilter},${val}` : val);
                } else {
                  setSportsCourseFilter(sportsCourseFilter.replace(new RegExp(`,?${val}`), ''));
                }
              }}>
                {val}
              </Checkbox>
              {loadingFilters[column]?.[val] && <Spinner size="xs" ml="auto" />}
            </Flex>
          ))}
        </Box>
      </VStack>
    );
  };

  const renderFilterPopover = (column) => (
    <Popover placement="bottom-end">
      <PopoverTrigger>
        <IconButton icon={<FunnelIcon className="h-4 w-4" />} variant="ghost" size="sm" aria-label={`Filter ${column}`} />
      </PopoverTrigger>
      <Portal>
        <PopoverContent>
          <PopoverArrow />
          <PopoverBody>
            <FilterPopoverContent column={column} />
          </PopoverBody>
        </PopoverContent>
      </Portal>
    </Popover>
  );

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>

      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          {/* Header */}
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              {isLoading ? (
                <>
                  <Skeleton height="32px" width="280px" mb={2} />
                  <Skeleton height="20px" width="200px" />
                </>
              ) : (
                <>
                  <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                    Students-Sports Schedules
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    View enrolled sports schedules per student
                  </Text>
                </>
              )}
            </Box>
          </Flex>

          {/* Controls */}
          <Flex justify="space-between" align="center" mb={4} gap={3} wrap="wrap">
            <HStack spacing={2} flexWrap="nowrap" flexShrink={0}>
              <InputGroup width="300px" flexShrink={0}>
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                {isLoading ? (
                  <Skeleton height="40px" flex="1" />
                ) : (
                  <Input
                    placeholder="Search by student ID or name..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                )}
                {(!isLoading && searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
              </InputGroup>
              <Select
                aria-label="Filter by term"
                placeholder="All terms"
                value={termFilter}
                onChange={e => setTermFilter(e.target.value)}
                width="140px"
                flexShrink={0}
                isDisabled={isLoading}
              >
                {(scheduleData.filters?.terms || []).map(term => (
                  <option key={term} value={term}>Term {formatTerm(term)}</option>
                ))}
              </Select>
              <Select
                aria-label="Filter by coach name"
                placeholder="All coaches"
                value={coachNameFilter}
                onChange={e => setCoachNameFilter(e.target.value)}
                width="220px"
                flexShrink={0}
                isDisabled={isLoading}
              >
                {(scheduleData.filters?.coaches || []).map(coach => (
                  <option key={coach} value={coach}>{coach}</option>
                ))}
              </Select>
              {sportsCourseFilter && !isLoading && (
                <Tooltip label="Clear sports course filter" hasArrow>
                  <IconButton
                    icon={<XMarkIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={() => setSportsCourseFilter('')}
                    aria-label="Clear filter"
                  />
                </Tooltip>
              )}
            </HStack>
            {isLoading ? (
              <Skeleton height="40px" width="200px" borderRadius="md" />
            ) : (
              <ButtonGroup isAttached>
                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} isDisabled={currentPage === 1} />
                <Button minWidth="100px">Page {currentPage} of {scheduleData.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === scheduleData.pages} />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${scheduleData.data.length} of ${scheduleData.total} records`}
          </Text>
        </Box>

        {/* Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Table>
                  <Thead>
                    <Tr bg={gradientBg}>
                      {[...Array(7)].map((_, i) => (
                        <Th key={i} color="white">
                          <Skeleton height="20px" width="80%" />
                        </Th>
                      ))}
                    </Tr>
                  </Thead>
                  <Tbody>
                    {[...Array(8)].map((_, i) => (
                      <SkeletonRow key={i} />
                    ))}
                  </Tbody>
                </Table>
              ) : (
                <TableVirtuoso
                  data={scheduleData.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Student ID</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Student Name</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Coach Name</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Sports Course</Text>
                          {renderFilterPopover('sports_course')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Term</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Time Slot</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.stu_num || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.student_name || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.coach_name || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.sports_course || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{formatTerm(record.term)}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.time_slot || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor}>
                        <HStack spacing={2}>
                          <Tooltip label="View Schedule">
                            <IconButton
                              icon={<CalendarIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="green"
                              size="sm"
                              onClick={() => handleScheduleClick(record)}
                              aria-label="View Schedule"
                            />
                          </Tooltip>
                        </HStack>
                      </Td>
                    </>
                  )}
                />
              )}
            </Box>
          ) : (
            <Stack spacing={4} px={4} py={2}>
              {isLoading ? (
                [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
              ) : scheduleData.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                scheduleData.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="sm"><strong>Student ID:</strong> {record.stu_num || 'N/A'}</Text>
                      <Text fontSize="sm"><strong>Student Name:</strong> {record.student_name || 'N/A'}</Text>
                      <Text fontSize="sm"><strong>Coach Name:</strong> {record.coach_name || 'N/A'}</Text>
                      <Text fontSize="sm"><strong>Sports Course:</strong> {record.sports_course || 'N/A'}</Text>
                      <Text fontSize="sm"><strong>Term:</strong> {formatTerm(record.term)}</Text>
                      <Text fontSize="sm"><strong>Time Slot:</strong> {record.time_slot || 'N/A'}</Text>
                      <HStack spacing={2}>
                        <Text fontSize="sm"><strong>Schedule:</strong></Text>
                        <Tooltip label="View Schedule">
                          <IconButton
                            icon={<CalendarIcon className="h-4 w-4" />}
                            variant="ghost"
                            colorScheme="green"
                            size="sm"
                            onClick={() => handleScheduleClick(record)}
                            aria-label="View Schedule"
                          />
                        </Tooltip>
                      </HStack>
                    </Stack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>
      </Card>

      {/* Schedule Modal */}
      <ScheduleCalendar
        record={selectedRecord}
        schedule={selectedRecord?.schedule}
        studentName={selectedRecord?.student_name || 'Unknown Student'}
        isOpen={isOpen}
        onClose={() => { onClose(); setSelectedRecord(null); }}
      />
    </Box>
  );
}

export default SportsStudentUniqueSchedule;
