// src/pages/SportsSpecialExemptionDashboard.jsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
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
  InputRightElement,
  Select,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Checkbox,
  Spinner,
  Skeleton,
  HStack,
  VStack,
  SimpleGrid,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  Textarea,
  Tooltip,
  Progress,
  useToast,
  useColorModeValue,
  useDisclosure,
  Alert,
  AlertIcon,
  Tag,
  TagLabel,
  Divider,
  ButtonGroup,
  Avatar,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CalendarIcon,
  SparklesIcon,
  CheckCircleIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  ClockIcon,
  DocumentTextIcon,
  ArrowUturnLeftIcon,
  ArrowDownTrayIcon,
  AcademicCapIcon,
  UserIcon,
} from '@heroicons/react/24/outline';
import { sportsAttendanceService } from '../services/sportsAttendanceService';
import { authService } from '../services/authService';
import { AttendanceCalendar } from './SportsAttendanceDashboard';

// Allowed roles for Sports Director Special Exemptions
const ALLOWED_EXEMPTION_ROLES = ['admin', 'SportsSuperAdmin'];

// Suggested reason chips for rapid comment entry
const SUGGESTED_COMMENTS = [
  'Represented university at national tournament',
  'Approved athletic council special waiver',
  'Medical recovery conditioning authorized by Sports Director',
  'Inter-university championship participation credit',
  'Special sports training camp attendance waiver',
  'Varsity team selection pre-season preparation',
];

export default function SportsSpecialExemptionDashboard() {
  const navigate = useNavigate();
  const toast = useToast();
  const currentUser = authService.getCurrentUser();
  const isAuthorized = currentUser && ALLOWED_EXEMPTION_ROLES.includes(currentUser.role);

  // Theme colors
  const cardBg = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const hoverRowBg = useColorModeValue('purple.50', 'gray.700');
  const tableHeaderBg = useColorModeValue('gray.50', 'gray.900');
  const textMuted = useColorModeValue('gray.600', 'gray.400');
  const gradientHeader = 'linear-gradient(135deg, #1e1b4b 0%, #312e81 45%, #4338ca 100%)';

  // Data State
  const [students, setStudents] = useState([]);
  const [stats, setStats] = useState({ total_u_grade: 0, exemptions_applied: 0, pending_u_grade: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [limit, setLimit] = useState(25);

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [termFilter, setTermFilter] = useState('');
  const [sportFilter, setSportFilter] = useState('');
  const [coachFilter, setCoachFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'pending', 'exempted'

  // Dynamic filter options
  const [availableSports, setAvailableSports] = useState([]);
  const [availableCoaches, setAvailableCoaches] = useState([]);

  // Multi-Selection State
  const [selectedKeys, setSelectedKeys] = useState(new Set()); // key: `${stu_num}_${sports_course}_${term}`

  // Exemption Modal State
  const {
    isOpen: isExemptionOpen,
    onOpen: openExemptionModal,
    onClose: closeExemptionModal,
  } = useDisclosure();
  const [targetStudents, setTargetStudents] = useState([]); // array of students for exemption
  const [exemptionPercentage, setExemptionPercentage] = useState(30);
  const [directorComment, setDirectorComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Revert Modal State
  const {
    isOpen: isRevertOpen,
    onOpen: openRevertModal,
    onClose: closeRevertModal,
  } = useDisclosure();
  const [revertTarget, setRevertTarget] = useState(null);
  const [revertReason, setRevertReason] = useState('');
  const [isReverting, setIsReverting] = useState(false);

  // Calendar Modal State
  const {
    isOpen: isCalendarOpen,
    onOpen: openCalendarModal,
    onClose: closeCalendarModal,
  } = useDisclosure();
  const [calendarStudent, setCalendarStudent] = useState(null);
  const [calendarLoading, setCalendarLoading] = useState(false);

  // Export state
  const [isExporting, setIsExporting] = useState(false);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch unique sports & coaches for filters on mount
  useEffect(() => {
    const fetchFilterOptions = async () => {
      try {
        const [sportsRes, coachesRes] = await Promise.all([
          sportsAttendanceService.getUnique('sports_courses'),
          sportsAttendanceService.getUnique('coach_name'),
        ]);
        if (Array.isArray(sportsRes)) setAvailableSports(sportsRes.filter(Boolean));
        if (Array.isArray(coachesRes)) setAvailableCoaches(coachesRes.filter(Boolean));
      } catch (err) {
        console.error('Error fetching filter options:', err);
      }
    };
    fetchFilterOptions();
  }, []);

  // Fetch U-Grade Students
  const fetchStudents = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = {
        page: currentPage,
        limit,
        search: debouncedSearch,
        term: termFilter || undefined,
        sports_course: sportFilter || undefined,
        coach_name: coachFilter || undefined,
        exemption_status: statusFilter,
      };

      const res = await sportsAttendanceService.getUGradeStudents(params);
      if (res) {
        setStudents(res.data || []);
        setTotalPages(res.pages || 1);
        setTotalRecords(res.total || 0);
        if (res.stats) {
          setStats(res.stats);
        }
      }
    } catch (err) {
      console.error('Error fetching U-grade students:', err);
      toast({
        title: 'Error loading students',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsLoading(false);
    }
  }, [currentPage, limit, debouncedSearch, termFilter, sportFilter, coachFilter, statusFilter, toast]);

  useEffect(() => {
    fetchStudents();
  }, [fetchStudents]);

  // Generate unique item key
  const getItemKey = (item) => `${item.stu_num}_${item.sports_course}_${item.term}`;

  // Multi-Selection Handlers
  const handleSelectAll = (e) => {
    if (e.target.checked) {
      const newKeys = new Set(selectedKeys);
      students.forEach(s => newKeys.add(getItemKey(s)));
      setSelectedKeys(newKeys);
    } else {
      const newKeys = new Set(selectedKeys);
      students.forEach(s => newKeys.delete(getItemKey(s)));
      setSelectedKeys(newKeys);
    }
  };

  const handleToggleSelect = (item) => {
    const key = getItemKey(item);
    const newKeys = new Set(selectedKeys);
    if (newKeys.has(key)) {
      newKeys.delete(key);
    } else {
      newKeys.add(key);
    }
    setSelectedKeys(newKeys);
  };

  const isAllSelected = useMemo(() => {
    if (students.length === 0) return false;
    return students.every(s => selectedKeys.has(getItemKey(s)));
  }, [students, selectedKeys]);

  const selectedStudentsList = useMemo(() => {
    return students.filter(s => selectedKeys.has(getItemKey(s)));
  }, [students, selectedKeys]);

  // Open Single Exemption Modal
  const handleOpenSingleExemption = (student) => {
    setTargetStudents([student]);
    // Pre-fill exemption to reach 75% if possible, or 30% default
    const needed = Math.max(5, 75 - (student.base_percentage + (student.mc_boost_percentage || 0)));
    const currentEx = student.special_exemption?.exemption_percentage;
    setExemptionPercentage(currentEx ? parseFloat(currentEx) : needed);
    setDirectorComment(student.special_exemption?.comment || '');
    openExemptionModal();
  };

  // Open Batch Exemption Modal
  const handleOpenBatchExemption = () => {
    if (selectedStudentsList.length === 0) return;
    setTargetStudents(selectedStudentsList);
    setExemptionPercentage(30);
    setDirectorComment('');
    openExemptionModal();
  };

  // Apply Special Exemption (Single or Batch)
  const handleApplyExemption = async () => {
    const numPct = parseFloat(exemptionPercentage);
    if (isNaN(numPct) || numPct <= 0 || numPct > 100) {
      toast({
        title: 'Invalid Percentage',
        description: 'Please enter a valid exemption percentage between 1 and 100.',
        status: 'warning',
        duration: 3000,
      });
      return;
    }

    if (!directorComment.trim()) {
      toast({
        title: 'Comment Required',
        description: 'Sports Director justification comment is required for special exemptions.',
        status: 'warning',
        duration: 3000,
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        students: targetStudents.map(s => ({
          stu_num: s.stu_num,
          sports_course: s.sports_course,
          term: s.term,
          student_name: s.student_name,
          coach_name: s.coach_name,
        })),
        exemption_percentage: numPct,
        comment: directorComment.trim(),
      };

      const res = await sportsAttendanceService.applySpecialExemption(payload);

      toast({
        title: 'Exemption Granted Successfully',
        description: res.message || `Special exemption (+${numPct}%) applied to ${targetStudents.length} student(s).`,
        status: 'success',
        duration: 4000,
        isClosable: true,
      });

      closeExemptionModal();
      setSelectedKeys(new Set());
      fetchStudents();
    } catch (err) {
      console.error('Error applying exemption:', err);
      toast({
        title: 'Exemption Failed',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Open Revert Modal
  const handleOpenRevert = (student) => {
    setRevertTarget(student);
    setRevertReason('');
    openRevertModal();
  };

  // Confirm Revert Exemption
  const handleConfirmRevert = async () => {
    if (!revertTarget) return;
    setIsReverting(true);
    try {
      const res = await sportsAttendanceService.revertSpecialExemption({
        stu_num: revertTarget.stu_num,
        sports_course: revertTarget.sports_course,
        term: revertTarget.term,
        reason: revertReason.trim() || 'Reverted by Sports Director',
      });

      toast({
        title: 'Exemption Reverted',
        description: res.message || `Special exemption reverted for ${revertTarget.student_name}.`,
        status: 'info',
        duration: 4000,
        isClosable: true,
      });

      closeRevertModal();
      fetchStudents();
    } catch (err) {
      console.error('Error reverting exemption:', err);
      toast({
        title: 'Revert Failed',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsReverting(false);
    }
  };

  // Open Calendar Detail View
  const handleViewCalendar = async (stuNum) => {
    setCalendarLoading(true);
    try {
      const data = await sportsAttendanceService.getStudentDetails(stuNum);
      if (data) {
        setCalendarStudent(data);
        openCalendarModal();
      }
    } catch (err) {
      console.error('Error loading student calendar:', err);
      toast({
        title: 'Failed to load attendance calendar',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setCalendarLoading(false);
    }
  };

  // Export Consolidated Data
  const handleExportData = async () => {
    setIsExporting(true);
    try {
      await sportsAttendanceService.exportData({
        term: termFilter || undefined,
        sports_course: sportFilter || undefined,
        coach_name: coachFilter || undefined,
      });
      toast({
        title: 'Export Started',
        description: 'Excel download with Sports Director Percentage & Comment columns is generating.',
        status: 'success',
        duration: 3000,
      });
    } catch (err) {
      console.error('Export error:', err);
      toast({
        title: 'Export Failed',
        description: err.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsExporting(false);
    }
  };

  // Live calculation preview in modal
  const modalPreview = useMemo(() => {
    if (targetStudents.length === 0) return null;
    const numPct = parseFloat(exemptionPercentage) || 0;

    if (targetStudents.length === 1) {
      const s = targetStudents[0];
      const basePct = s.base_percentage || 0;
      const mcBoost = s.mc_boost_percentage || 0;
      const naturalTotal = basePct + mcBoost;
      const projectedTotal = Math.min(100, Math.round(naturalTotal + numPct));
      const projectedGrade = projectedTotal >= 75 ? 'S' : 'U';
      const neededForPass = Math.max(0, 75 - naturalTotal);

      return {
        isSingle: true,
        basePct,
        mcBoost,
        naturalTotal,
        projectedTotal,
        projectedGrade,
        neededForPass,
      };
    } else {
      const willPassCount = targetStudents.filter(s => {
        const nat = (s.base_percentage || 0) + (s.mc_boost_percentage || 0);
        return (nat + numPct) >= 75;
      }).length;

      return {
        isSingle: false,
        totalSelected: targetStudents.length,
        willPassCount,
        addedPct: numPct,
      };
    }
  }, [targetStudents, exemptionPercentage]);

  return (
    <Box minH="100vh" p={{ base: 4, md: 6 }} bg={useColorModeValue('gray.50', 'gray.900')}>
      {/* ─── Hero Header ────────────────────────────────────────────────────────── */}
      <Box
        borderRadius="2xl"
        p={{ base: 6, md: 8 }}
        mb={6}
        color="white"
        background={gradientHeader}
        boxShadow="0 10px 25px -5px rgba(30, 27, 75, 0.4), 0 8px 10px -6px rgba(30, 27, 75, 0.3)"
        position="relative"
        overflow="hidden"
      >
        {/* Subtle decorative glow circles */}
        <Box
          position="absolute"
          top="-40px"
          right="-40px"
          w="220px"
          h="220px"
          borderRadius="full"
          bg="purple.500"
          opacity="0.2"
          filter="blur(50px)"
          pointerEvents="none"
        />
        <Box
          position="absolute"
          bottom="-60px"
          left="20%"
          w="260px"
          h="260px"
          borderRadius="full"
          bg="blue.400"
          opacity="0.15"
          filter="blur(60px)"
          pointerEvents="none"
        />

        <Flex
          direction={{ base: 'column', md: 'row' }}
          justify="space-between"
          align={{ base: 'start', md: 'center' }}
          gap={4}
          position="relative"
          zIndex={1}
        >
          <VStack align="start" spacing={2} maxW="720px">
            <HStack spacing={2} flexWrap="wrap">
              <Badge
                colorScheme="yellow"
                variant="solid"
                px={3}
                py={1}
                borderRadius="full"
                fontSize="xs"
                textTransform="uppercase"
                letterSpacing="wider"
                fontWeight="bold"
              >
                ⭐ Sports Director Exclusive
              </Badge>
              <Badge
                bg="whiteAlpha.300"
                color="white"
                px={3}
                py={1}
                borderRadius="full"
                fontSize="xs"
              >
                Special Attendance Exemptions
              </Badge>
              <Badge
                colorScheme="red"
                variant="subtle"
                px={2.5}
                py={1}
                borderRadius="full"
                fontSize="xs"
              >
                U-Grade Focus (&lt;75%)
              </Badge>
            </HStack>

            <Heading size={{ base: 'lg', md: 'xl' }} fontWeight="extrabold" letterSpacing="tight">
              Special Attendance Exemption Dashboard
            </Heading>

            <Text fontSize={{ base: 'sm', md: 'md' }} color="purple.100" lineHeight="tall">
              Directly review at-risk students with &ldquo;U&rdquo; grades (&lt;75% attendance). Sports Director can grant
              arbitrary exemption percentages individually or in batch with open justifications. Attendance recalculates in real-time,
              promoting eligible students to &ldquo;S&rdquo; grade.
            </Text>
          </VStack>

          <HStack spacing={3} flexWrap="wrap">
            <Button
              leftIcon={<DocumentTextIcon className="w-5 h-5" />}
              size="sm"
              variant="outline"
              color="white"
              borderColor="whiteAlpha.400"
              _hover={{ bg: 'whiteAlpha.200', borderColor: 'white' }}
              onClick={() => navigate('/sports-attendance-override-logs')}
            >
              Exemption Logs
            </Button>
            <Button
              leftIcon={<ArrowDownTrayIcon className="w-5 h-5" />}
              size="sm"
              colorScheme="yellow"
              isLoading={isExporting}
              loadingText="Exporting"
              onClick={handleExportData}
            >
              Export with Director Columns
            </Button>
            <IconButton
              icon={<ArrowPathIcon className="w-5 h-5" />}
              size="sm"
              variant="outline"
              color="white"
              borderColor="whiteAlpha.400"
              _hover={{ bg: 'whiteAlpha.200' }}
              aria-label="Refresh data"
              isLoading={isLoading}
              onClick={fetchStudents}
            />
          </HStack>
        </Flex>
      </Box>

      {/* ─── Role Warning if not authorized ────────────────────────────────────────── */}
      {!isAuthorized && (
        <Alert status="warning" borderRadius="xl" mb={6}>
          <AlertIcon />
          <Box>
            <Text fontWeight="bold">Read-Only Mode</Text>
            <Text fontSize="sm">
              You are viewing this dashboard as &apos;{currentUser?.role || 'Guest'}&apos;. Only Sports Director
              (&apos;SportsSuperAdmin&apos;) and Admin can grant or modify special attendance exemptions.
            </Text>
          </Box>
        </Alert>
      )}

      {/* ─── Metric / Summary Cards ────────────────────────────────────────────── */}
      <SimpleGrid columns={{ base: 1, sm: 2, lg: 4 }} spacing={4} mb={6}>
        <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm">
          <CardBody p={5}>
            <Flex justify="space-between" align="center">
              <Box>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                  Students with &ldquo;U&rdquo; Grade
                </Text>
                <Heading size="lg" color="red.500" mt={1}>
                  {stats.total_u_grade}
                </Heading>
                <Text fontSize="xs" color={textMuted} mt={1}>
                  Total below 75% attendance threshold
                </Text>
              </Box>
              <Box p={3} borderRadius="xl" bg="red.50" color="red.600">
                <ExclamationTriangleIcon style={{ width: '28px', height: '28px' }} />
              </Box>
            </Flex>
          </CardBody>
        </Card>

        <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm">
          <CardBody p={5}>
            <Flex justify="space-between" align="center">
              <Box>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                  Exemptions Granted
                </Text>
                <Heading size="lg" color="purple.600" mt={1}>
                  {stats.exemptions_applied}
                </Heading>
                <Text fontSize="xs" color="purple.600" fontWeight="medium" mt={1}>
                  ⭐ Promoted by Sports Director
                </Text>
              </Box>
              <Box p={3} borderRadius="xl" bg="purple.50" color="purple.600">
                <SparklesIcon style={{ width: '28px', height: '28px' }} />
              </Box>
            </Flex>
          </CardBody>
        </Card>

        <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm">
          <CardBody p={5}>
            <Flex justify="space-between" align="center">
              <Box>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                  Pending Director Action
                </Text>
                <Heading size="lg" color="orange.500" mt={1}>
                  {stats.pending_u_grade}
                </Heading>
                <Text fontSize="xs" color="orange.600" fontWeight="medium" mt={1}>
                  Awaiting review or justification
                </Text>
              </Box>
              <Box p={3} borderRadius="xl" bg="orange.50" color="orange.600">
                <ClockIcon style={{ width: '28px', height: '28px' }} />
              </Box>
            </Flex>
          </CardBody>
        </Card>

        <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm">
          <CardBody p={5}>
            <Flex justify="space-between" align="center">
              <Box>
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                  Director Action Rate
                </Text>
                <Heading size="lg" color="teal.600" mt={1}>
                  {stats.total_u_grade > 0
                    ? `${Math.round((stats.exemptions_applied / stats.total_u_grade) * 100)}%`
                    : '100%'}
                </Heading>
                <Text fontSize="xs" color={textMuted} mt={1}>
                  {stats.exemptions_applied} of {stats.total_u_grade} addressed
                </Text>
              </Box>
              <Box p={3} borderRadius="xl" bg="teal.50" color="teal.600">
                <CheckCircleIcon style={{ width: '28px', height: '28px' }} />
              </Box>
            </Flex>
          </CardBody>
        </Card>
      </SimpleGrid>

      {/* ─── Filter & Search Bar ──────────────────────────────────────────────── */}
      <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm" mb={6}>
        <CardBody p={4}>
          <Flex direction={{ base: 'column', md: 'row' }} gap={3} align={{ base: 'stretch', md: 'center' }}>
            {/* Search Input */}
            <InputGroup maxW={{ base: '100%', md: '320px' }}>
              <InputLeftElement pointerEvents="none">
                <MagnifyingGlassIcon style={{ width: '18px', height: '18px', color: '#9CA3AF' }} />
              </InputLeftElement>
              <Input
                placeholder="Search student or ID..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                borderRadius="lg"
                fontSize="sm"
              />
              {searchInput && (
                <InputRightElement>
                  <IconButton
                    icon={<XMarkIcon style={{ width: '14px', height: '14px' }} />}
                    size="xs"
                    variant="ghost"
                    aria-label="Clear search"
                    onClick={() => setSearchInput('')}
                  />
                </InputRightElement>
              )}
            </InputGroup>

            {/* Status Tabs / Segmented Filter */}
            <HStack spacing={1} bg={useColorModeValue('gray.100', 'gray.700')} p={1} borderRadius="lg">
              <Button
                size="sm"
                variant={statusFilter === 'all' ? 'solid' : 'ghost'}
                colorScheme={statusFilter === 'all' ? 'purple' : 'gray'}
                borderRadius="md"
                fontSize="xs"
                onClick={() => { setStatusFilter('all'); setCurrentPage(1); }}
              >
                All U-Grade ({stats.total_u_grade})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === 'pending' ? 'solid' : 'ghost'}
                colorScheme={statusFilter === 'pending' ? 'red' : 'gray'}
                borderRadius="md"
                fontSize="xs"
                onClick={() => { setStatusFilter('pending'); setCurrentPage(1); }}
              >
                Pending Review ({stats.pending_u_grade})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === 'exempted' ? 'solid' : 'ghost'}
                colorScheme={statusFilter === 'exempted' ? 'green' : 'gray'}
                borderRadius="md"
                fontSize="xs"
                onClick={() => { setStatusFilter('exempted'); setCurrentPage(1); }}
              >
                Exempted ({stats.exemptions_applied})
              </Button>
            </HStack>

            {/* Sports Course Filter */}
            <Select
              placeholder="All Sports Courses"
              value={sportFilter}
              onChange={(e) => { setSportFilter(e.target.value); setCurrentPage(1); }}
              maxW={{ base: '100%', md: '200px' }}
              borderRadius="lg"
              fontSize="sm"
            >
              {availableSports.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>

            {/* Coach Filter */}
            <Select
              placeholder="All Coaches"
              value={coachFilter}
              onChange={(e) => { setCoachFilter(e.target.value); setCurrentPage(1); }}
              maxW={{ base: '100%', md: '180px' }}
              borderRadius="lg"
              fontSize="sm"
            >
              {availableCoaches.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>

            {/* Term Filter */}
            <Select
              placeholder="All Terms"
              value={termFilter}
              onChange={(e) => { setTermFilter(e.target.value); setCurrentPage(1); }}
              maxW={{ base: '100%', md: '140px' }}
              borderRadius="lg"
              fontSize="sm"
            >
              <option value="1">Term 1</option>
              <option value="2">Term 2</option>
              <option value="3">Term 3</option>
              <option value="4">Term 4</option>
            </Select>

            {(debouncedSearch || sportFilter || coachFilter || termFilter || statusFilter !== 'all') && (
              <Button
                size="sm"
                variant="ghost"
                colorScheme="red"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                  setSportFilter('');
                  setCoachFilter('');
                  setTermFilter('');
                  setStatusFilter('all');
                  setCurrentPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </Flex>
        </CardBody>
      </Card>

      {/* ─── Batch Actions Floating Toolbar ────────────────────────────────────── */}
      {selectedKeys.size > 0 && (
        <Card
          bg="purple.900"
          color="white"
          borderRadius="xl"
          p={3}
          mb={4}
          boxShadow="xl"
          borderWidth="1px"
          borderColor="purple.700"
        >
          <Flex justify="space-between" align="center" flexWrap="wrap" gap={3}>
            <HStack spacing={3}>
              <Badge colorScheme="yellow" fontSize="sm" px={3} py={1} borderRadius="full">
                {selectedKeys.size} Selected
              </Badge>
              <Text fontSize="sm" fontWeight="medium">
                Students ready for batch Sports Director Special Exemption
              </Text>
            </HStack>

            <HStack spacing={3}>
              <Button
                size="sm"
                variant="ghost"
                color="whiteAlpha.800"
                _hover={{ bg: 'whiteAlpha.200' }}
                onClick={() => setSelectedKeys(new Set())}
              >
                Deselect All
              </Button>
              <Button
                leftIcon={<SparklesIcon style={{ width: '18px', height: '18px' }} />}
                size="sm"
                colorScheme="yellow"
                isDisabled={!isAuthorized}
                onClick={handleOpenBatchExemption}
                boxShadow="md"
              >
                Apply Batch Exemption (+%)
              </Button>
            </HStack>
          </Flex>
        </Card>
      )}

      {/* ─── Students Table ───────────────────────────────────────────────────── */}
      <Card bg={cardBg} borderRadius="xl" borderWidth="1px" borderColor={borderColor} shadow="sm" overflow="hidden">
        <Box overflowX="auto">
          <Table variant="simple" size="sm">
            <Thead bg={tableHeaderBg}>
              <Tr>
                <Th w="40px" textAlign="center">
                  <Checkbox
                    isChecked={isAllSelected}
                    isIndeterminate={selectedKeys.size > 0 && !isAllSelected}
                    onChange={handleSelectAll}
                    colorScheme="purple"
                  />
                </Th>
                <Th>Student</Th>
                <Th>Sports Course</Th>
                <Th>Coach</Th>
                <Th>Sessions</Th>
                <Th>Base % / MC Boost</Th>
                <Th>⭐ Special Exemption</Th>
                <Th>Final Attendance %</Th>
                <Th>Grade</Th>
                <Th textAlign="center">Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {isLoading ? (
                [...Array(6)].map((_, i) => (
                  <Tr key={i}>
                    <Td colSpan={10} py={4}>
                      <Skeleton height="28px" borderRadius="md" />
                    </Td>
                  </Tr>
                ))
              ) : students.length === 0 ? (
                <Tr>
                  <Td colSpan={10} textAlign="center" py={12}>
                    <VStack spacing={3}>
                      <Box p={3} borderRadius="full" bg="gray.100" color="gray.500">
                        <AcademicCapIcon style={{ width: '36px', height: '36px' }} />
                      </Box>
                      <Text fontWeight="bold" fontSize="md">
                        No students found matching this criteria
                      </Text>
                      <Text fontSize="sm" color={textMuted}>
                        Try adjusting your search or clear filters to see all U-grade students.
                      </Text>
                    </VStack>
                  </Td>
                </Tr>
              ) : (
                students.map((student) => {
                  const key = getItemKey(student);
                  const isSelected = selectedKeys.has(key);
                  const hasEx = student.has_exemption;
                  const isPassing = student.final_percentage >= 75;

                  return (
                    <Tr
                      key={key}
                      bg={isSelected ? hoverRowBg : undefined}
                      _hover={{ bg: hoverRowBg }}
                      transition="background-color 0.15s ease"
                    >
                      {/* Checkbox */}
                      <Td textAlign="center">
                        <Checkbox
                          isChecked={isSelected}
                          onChange={() => handleToggleSelect(student)}
                          colorScheme="purple"
                        />
                      </Td>

                      {/* Student Info */}
                      <Td py={3}>
                        <HStack spacing={3}>
                          <Avatar
                            size="sm"
                            name={student.student_name}
                            bg={isPassing ? 'teal.500' : 'red.500'}
                            color="white"
                          />
                          <Box>
                            <Text fontWeight="bold" fontSize="sm" color={useColorModeValue('gray.800', 'white')}>
                              {student.student_name}
                            </Text>
                            <HStack spacing={1}>
                              <Badge variant="outline" fontSize="xs" colorScheme="gray">
                                {student.stu_num}
                              </Badge>
                              {student.term && (
                                <Badge colorScheme="purple" fontSize="2xs">
                                  T{student.term}
                                </Badge>
                              )}
                            </HStack>
                          </Box>
                        </HStack>
                      </Td>

                      {/* Sports Course */}
                      <Td>
                        <Badge
                          colorScheme="blue"
                          variant="subtle"
                          fontSize="xs"
                          px={2}
                          py={0.5}
                          borderRadius="md"
                        >
                          {student.sports_course}
                        </Badge>
                      </Td>

                      {/* Coach Name */}
                      <Td>
                        <HStack spacing={1.5} color={textMuted}>
                          <UserIcon style={{ width: '14px', height: '14px' }} />
                          <Text fontSize="xs">{student.coach_name || 'N/A'}</Text>
                        </HStack>
                      </Td>

                      {/* Sessions */}
                      <Td>
                        <VStack align="start" spacing={0.5}>
                          <Text fontSize="xs" fontWeight="semibold">
                            {student.present_sessions} / {student.total_sessions}
                          </Text>
                          <Text fontSize="2xs" color={textMuted}>
                            {student.absent_sessions} Absent
                          </Text>
                        </VStack>
                      </Td>

                      {/* Base Biometric + MC Boost */}
                      <Td>
                        <VStack align="start" spacing={0.5}>
                          <Text fontSize="xs" fontWeight="bold">
                            {student.base_percentage}%
                          </Text>
                          {student.mc_boost_percentage > 0 && (
                            <Badge colorScheme="green" fontSize="2xs" variant="solid" borderRadius="full">
                              ⭐ +{student.mc_boost_percentage}% MC
                            </Badge>
                          )}
                        </VStack>
                      </Td>

                      {/* Special Exemption Column */}
                      <Td>
                        {hasEx ? (
                          <Tooltip
                            label={`Exempted: +${student.exemption_percentage}%\nBy: ${student.special_exemption?.exempted_by_name || 'Sports Director'}\nComment: ${student.special_exemption?.comment || 'N/A'}\nDate: ${student.special_exemption?.createdAt ? new Date(student.special_exemption.createdAt).toLocaleDateString() : 'N/A'}`}
                            hasArrow
                            whiteSpace="pre-line"
                            placement="top"
                          >
                            <Badge
                              colorScheme="purple"
                              variant="solid"
                              px={2.5}
                              py={1}
                              borderRadius="md"
                              cursor="pointer"
                            >
                              ⭐ +{student.exemption_percentage}% Director
                            </Badge>
                          </Tooltip>
                        ) : (
                          <Text fontSize="xs" color="gray.400">
                            —
                          </Text>
                        )}
                      </Td>

                      {/* Final Attendance % */}
                      <Td minW="130px">
                        <VStack align="start" spacing={1}>
                          <HStack justify="space-between" w="100%">
                            <Text
                              fontSize="sm"
                              fontWeight="extrabold"
                              color={isPassing ? 'green.600' : 'red.600'}
                            >
                              {student.final_percentage}%
                            </Text>
                            {hasEx && (
                              <Text fontSize="2xs" color="purple.600" fontWeight="bold">
                                ({student.base_percentage + (student.mc_boost_percentage || 0)}% + {student.exemption_percentage}%)
                              </Text>
                            )}
                          </HStack>
                          <Progress
                            value={student.final_percentage}
                            size="xs"
                            w="100%"
                            borderRadius="full"
                            colorScheme={isPassing ? 'green' : 'red'}
                          />
                        </VStack>
                      </Td>

                      {/* Grade Badge */}
                      <Td>
                        <Badge
                          fontSize="xs"
                          px={2.5}
                          py={1}
                          borderRadius="md"
                          colorScheme={student.grade === 'S' ? 'green' : 'red'}
                          variant="solid"
                        >
                          Grade {student.grade}
                        </Badge>
                      </Td>

                      {/* Actions */}
                      <Td textAlign="center">
                        <HStack spacing={1} justify="center">
                          {/* Daily Flow Calendar Modal */}
                          <Tooltip label="Inspect Student Attendance Flow" hasArrow placement="top">
                            <IconButton
                              icon={<CalendarIcon style={{ width: '16px', height: '16px' }} />}
                              size="xs"
                              variant="outline"
                              colorScheme="blue"
                              aria-label="View Calendar"
                              isLoading={calendarLoading}
                              onClick={() => handleViewCalendar(student.stu_num)}
                            />
                          </Tooltip>

                          {/* Grant / Modify Exemption */}
                          {isAuthorized && (
                            <Tooltip
                              label={hasEx ? 'Modify Special Exemption' : 'Grant Special Exemption (+%)'}
                              hasArrow
                              placement="top"
                            >
                              <Button
                                size="xs"
                                colorScheme="purple"
                                variant={hasEx ? 'outline' : 'solid'}
                                leftIcon={<SparklesIcon style={{ width: '13px', height: '13px' }} />}
                                onClick={() => handleOpenSingleExemption(student)}
                              >
                                {hasEx ? 'Edit' : 'Exempt'}
                              </Button>
                            </Tooltip>
                          )}

                          {/* Revert Exemption */}
                          {isAuthorized && hasEx && (
                            <Tooltip label="Revert Special Exemption" hasArrow placement="top">
                              <IconButton
                                icon={<ArrowUturnLeftIcon style={{ width: '14px', height: '14px' }} />}
                                size="xs"
                                colorScheme="red"
                                variant="ghost"
                                aria-label="Revert Exemption"
                                onClick={() => handleOpenRevert(student)}
                              />
                            </Tooltip>
                          )}
                        </HStack>
                      </Td>
                    </Tr>
                  );
                })
              )}
            </Tbody>
          </Table>
        </Box>

        {/* ─── Pagination Footer ───────────────────────────────────────────────── */}
        <Flex
          justify="space-between"
          align="center"
          p={4}
          borderTop="1px solid"
          borderColor={borderColor}
          flexWrap="wrap"
          gap={3}
        >
          <HStack spacing={2}>
            <Text fontSize="xs" color={textMuted}>
              Showing{' '}
              <Text as="span" fontWeight="bold">
                {students.length > 0 ? (currentPage - 1) * limit + 1 : 0}
              </Text>{' '}
              to{' '}
              <Text as="span" fontWeight="bold">
                {Math.min(currentPage * limit, totalRecords)}
              </Text>{' '}
              of <Text as="span" fontWeight="bold">{totalRecords}</Text> at-risk students
            </Text>

            <Select
              size="xs"
              w="80px"
              borderRadius="md"
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setCurrentPage(1); }}
            >
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
            </Select>
          </HStack>

          <HStack spacing={2}>
            <Button
              size="sm"
              leftIcon={<ChevronLeftIcon style={{ width: '16px', height: '16px' }} />}
              isDisabled={currentPage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              variant="outline"
            >
              Previous
            </Button>
            <Text fontSize="sm" fontWeight="medium">
              Page {currentPage} of {totalPages}
            </Text>
            <Button
              size="sm"
              rightIcon={<ChevronRightIcon style={{ width: '16px', height: '16px' }} />}
              isDisabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              variant="outline"
            >
              Next
            </Button>
          </HStack>
        </Flex>
      </Card>

      {/* ─── Interactive Special Exemption Modal ───────────────────────────────── */}
      <Modal isOpen={isExemptionOpen} onClose={closeExemptionModal} size="xl" isCentered>
        <ModalOverlay backdropFilter="blur(4px)" />
        <ModalContent borderRadius="2xl" overflow="hidden">
          {/* Modal Gradient Header */}
          <Box bg={gradientHeader} color="white" px={6} py={5}>
            <Flex justify="space-between" align="center">
              <HStack spacing={2}>
                <Box p={2} borderRadius="lg" bg="whiteAlpha.200">
                  <SparklesIcon style={{ width: '22px', height: '22px', color: '#FBBF24' }} />
                </Box>
                <Box>
                  <Heading size="md">Sports Director Special Exemption</Heading>
                  <Text fontSize="xs" color="purple.200">
                    {targetStudents.length === 1
                      ? `Applying exemption for ${targetStudents[0].student_name} (${targetStudents[0].stu_num})`
                      : `Batch exemption for ${targetStudents.length} selected students`}
                  </Text>
                </Box>
              </HStack>
              <ModalCloseButton color="white" position="static" />
            </Flex>
          </Box>

          <ModalBody p={6}>
            <VStack spacing={5} align="stretch">
              {/* Target Students Summary */}
              {targetStudents.length > 1 && (
                <Box
                  p={3}
                  bg="purple.50"
                  borderRadius="xl"
                  borderWidth="1px"
                  borderColor="purple.200"
                >
                  <Text fontSize="xs" fontWeight="bold" color="purple.800" mb={1}>
                    Selected Students ({targetStudents.length}):
                  </Text>
                  <Flex wrap="wrap" gap={1.5} maxH="80px" overflowY="auto">
                    {targetStudents.map(s => (
                      <Tag key={s.stu_num} size="sm" colorScheme="purple" borderRadius="full">
                        <TagLabel>{s.student_name} ({s.stu_num})</TagLabel>
                      </Tag>
                    ))}
                  </Flex>
                </Box>
              )}

              {/* Real-time Calculation Preview Card */}
              {modalPreview && (
                <Card bg={modalPreview.isSingle ? (modalPreview.projectedGrade === 'S' ? 'green.50' : 'orange.50') : 'purple.50'} borderRadius="xl" borderWidth="1px" borderColor={modalPreview.isSingle ? (modalPreview.projectedGrade === 'S' ? 'green.300' : 'orange.300') : 'purple.300'}>
                  <CardBody p={4}>
                    {modalPreview.isSingle ? (
                      <VStack spacing={2} align="stretch">
                        <Flex justify="space-between" align="center">
                          <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color={textMuted}>
                            Dynamic Rule Flow Preview
                          </Text>
                          <Badge
                            colorScheme={modalPreview.projectedGrade === 'S' ? 'green' : 'red'}
                            variant="solid"
                            fontSize="sm"
                            px={3}
                            py={0.5}
                            borderRadius="md"
                          >
                            Projected Grade: {modalPreview.projectedGrade}
                          </Badge>
                        </Flex>

                        <HStack spacing={3} justify="space-around" py={2}>
                          <Box textAlign="center">
                            <Text fontSize="xs" color={textMuted}>Current</Text>
                            <Text fontSize="lg" fontWeight="bold">
                              {modalPreview.naturalTotal}%
                            </Text>
                          </Box>
                          <Text fontSize="xl" fontWeight="bold" color="purple.500">+</Text>
                          <Box textAlign="center">
                            <Text fontSize="xs" color="purple.600" fontWeight="bold">Exemption</Text>
                            <Text fontSize="lg" fontWeight="bold" color="purple.600">
                              +{parseFloat(exemptionPercentage) || 0}%
                            </Text>
                          </Box>
                          <Text fontSize="xl" fontWeight="bold" color="gray.400">=</Text>
                          <Box textAlign="center">
                            <Text fontSize="xs" color={textMuted}>Final Attendance</Text>
                            <Text
                              fontSize="xl"
                              fontWeight="extrabold"
                              color={modalPreview.projectedGrade === 'S' ? 'green.600' : 'red.600'}
                            >
                              {modalPreview.projectedTotal}%
                            </Text>
                          </Box>
                        </HStack>

                        {modalPreview.neededForPass > 0 && (
                          <Text fontSize="2xs" color="blue.600" textAlign="center">
                            💡 Student needs at least <b>+{modalPreview.neededForPass}%</b> to achieve passing Grade &ldquo;S&rdquo; (75%).
                          </Text>
                        )}
                      </VStack>
                    ) : (
                      <HStack justify="space-between" align="center">
                        <Box>
                          <Text fontSize="xs" fontWeight="bold" color="purple.800">
                            Batch Rule Flow Projection
                          </Text>
                          <Text fontSize="sm" color="purple.900" mt={0.5}>
                            Adding <b>+{modalPreview.addedPct}%</b> will promote <b>{modalPreview.willPassCount}</b> of <b>{modalPreview.totalSelected}</b> students to Grade &ldquo;S&rdquo;.
                          </Text>
                        </Box>
                        <Badge colorScheme="green" fontSize="sm" px={3} py={1} borderRadius="full">
                          {modalPreview.willPassCount} Promoted
                        </Badge>
                      </HStack>
                    )}
                  </CardBody>
                </Card>
              )}

              {/* Exemption Percentage Selector */}
              <Box>
                <Flex justify="space-between" align="center" mb={2}>
                  <Text fontSize="sm" fontWeight="bold">
                    Special Exemption Percentage (+%) *
                  </Text>
                  <Text fontSize="xs" color="purple.600" fontWeight="medium">
                    Added directly to final attendance
                  </Text>
                </Flex>

                {/* Preset Buttons */}
                <ButtonGroup size="sm" isAttached variant="outline" mb={3} w="100%">
                  {[10, 15, 20, 25, 30, 35, 40].map(val => (
                    <Button
                      key={val}
                      flex="1"
                      colorScheme={parseFloat(exemptionPercentage) === val ? 'purple' : 'gray'}
                      variant={parseFloat(exemptionPercentage) === val ? 'solid' : 'outline'}
                      onClick={() => setExemptionPercentage(val)}
                    >
                      +{val}%
                    </Button>
                  ))}
                </ButtonGroup>

                {/* Custom Number Input */}
                <NumberInput
                  value={exemptionPercentage}
                  onChange={(valStr, valNum) => setExemptionPercentage(valNum)}
                  min={1}
                  max={100}
                  step={1}
                >
                  <NumberInputField borderRadius="lg" placeholder="Enter custom percentage (e.g. 30)" />
                  <NumberInputStepper>
                    <NumberIncrementStepper />
                    <NumberDecrementStepper />
                  </NumberInputStepper>
                </NumberInput>
              </Box>

              {/* Mandatory Open Justification Comment */}
              <Box>
                <Flex justify="space-between" align="center" mb={1}>
                  <Text fontSize="sm" fontWeight="bold">
                    Sports Director Justification / Comment *
                  </Text>
                  <Badge colorScheme="red" fontSize="2xs">
                    Mandatory Audit Log
                  </Badge>
                </Flex>
                <Text fontSize="xs" color={textMuted} mb={2}>
                  This justification will be logged with timestamp and user ID, and will be included as the dedicated &ldquo;Sports Director Comment&rdquo; in consolidated reports.
                </Text>

                <Textarea
                  value={directorComment}
                  onChange={(e) => setDirectorComment(e.target.value)}
                  placeholder="Enter detailed open reason for granting this special exemption..."
                  borderRadius="lg"
                  rows={3}
                  fontSize="sm"
                  mb={2}
                />

                {/* Quick Suggestion Chips */}
                <Box>
                  <Text fontSize="2xs" fontWeight="bold" textTransform="uppercase" color={textMuted} mb={1}>
                    Quick Reason Templates:
                  </Text>
                  <Flex wrap="wrap" gap={1.5}>
                    {SUGGESTED_COMMENTS.map((chip, i) => (
                      <Tag
                        key={i}
                        size="sm"
                        variant="subtle"
                        colorScheme="gray"
                        borderRadius="md"
                        cursor="pointer"
                        _hover={{ bg: 'purple.100', color: 'purple.800' }}
                        onClick={() => setDirectorComment(chip)}
                      >
                        <TagLabel fontSize="2xs">{chip}</TagLabel>
                      </Tag>
                    ))}
                  </Flex>
                </Box>
              </Box>
            </VStack>
          </ModalBody>

          <ModalFooter bg={useColorModeValue('gray.50', 'gray.900')} borderTop="1px solid" borderColor={borderColor}>
            <Button variant="ghost" mr={3} onClick={closeExemptionModal}>
              Cancel
            </Button>
            <Button
              colorScheme="purple"
              leftIcon={<SparklesIcon style={{ width: '18px', height: '18px' }} />}
              isLoading={isSubmitting}
              loadingText="Applying Exemption..."
              onClick={handleApplyExemption}
            >
              Confirm & Grant Exemption (+{parseFloat(exemptionPercentage) || 0}%)
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* ─── Revert Confirmation Modal ────────────────────────────────────────── */}
      <Modal isOpen={isRevertOpen} onClose={closeRevertModal} size="md" isCentered>
        <ModalOverlay backdropFilter="blur(2px)" />
        <ModalContent borderRadius="xl">
          <ModalHeader fontSize="md">
            ↩️ Revert Sports Director Special Exemption
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {revertTarget && (
              <VStack spacing={4} align="stretch">
                <Text fontSize="sm">
                  Are you sure you want to revert the special exemption of{' '}
                  <b>+{revertTarget.exemption_percentage}%</b> for{' '}
                  <b>{revertTarget.student_name}</b> ({revertTarget.stu_num}) in{' '}
                  <b>{revertTarget.sports_course}</b>?
                </Text>

                <Alert status="warning" borderRadius="md" fontSize="xs">
                  <AlertIcon />
                  The student&apos;s attendance will return to the original calculated biometric + MC boost percentage,
                  and their grade will automatically recalculate.
                </Alert>

                <Box>
                  <Text fontSize="xs" fontWeight="bold" mb={1}>
                    Reversion Reason / Audit Note:
                  </Text>
                  <Input
                    placeholder="Reason for reverting exemption (e.g. Granted in error)..."
                    value={revertReason}
                    onChange={(e) => setRevertReason(e.target.value)}
                    size="sm"
                    borderRadius="md"
                  />
                </Box>
              </VStack>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={closeRevertModal} size="sm">
              Cancel
            </Button>
            <Button
              colorScheme="red"
              isLoading={isReverting}
              loadingText="Reverting..."
              onClick={handleConfirmRevert}
              size="sm"
            >
              Revert Exemption
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* ─── Student Daily Flow Calendar Modal ─────────────────────────────────── */}
      {calendarStudent && (
        <AttendanceCalendar
          studentDetails={calendarStudent}
          isOpen={isCalendarOpen}
          onClose={() => {
            closeCalendarModal();
            setCalendarStudent(null);
          }}
          onDataRefresh={() => {
            fetchStudents();
          }}
        />
      )}
    </Box>
  );
}
