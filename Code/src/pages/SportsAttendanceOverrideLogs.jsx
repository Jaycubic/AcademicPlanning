// src/pages/SportsAttendanceOverrideLogs.jsx
import React, { useState, useEffect } from 'react';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Spinner,
  HStack,
  VStack,
  Badge,
  Button,
  ButtonGroup,
  Select,
  IconButton,
  Skeleton,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  useDisclosure,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
  PlusIcon,
} from '@heroicons/react/24/outline';
import { sportsAttendanceService } from '../services/sportsAttendanceService';
import { authService } from '../services/authService';

// Hardcoded reasons matching backend
const OVERRIDE_REASONS = {
  MEDICAL: 'Medical exemption',
  FINGERPRINT: 'Fingerprint did not work',
  DEVICE_ERROR: 'Biometric device error',
  LATE_ARRIVAL: 'Student arrived late',
  OTHER: 'Other',
};

const OVERRIDE_REASON_OPTIONS = [
  { code: 'MEDICAL', label: 'Medical exemption' },
  { code: 'FINGERPRINT', label: 'Fingerprint did not work' },
  { code: 'DEVICE_ERROR', label: 'Biometric device error' },
  { code: 'LATE_ARRIVAL', label: 'Student arrived late' },
  { code: 'OTHER', label: 'Other' },
];

const ALLOWED_OVERRIDE_ROLES = ['admin', 'SportsFaculty', 'SportsVisitingFaculty'];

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

const SkeletonRow = ({ colCount = 10 }) => (
  <Tr>
    {[...Array(colCount)].map((_, i) => (
      <Td key={i} borderColor="gray.200">
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="20px" />
          <Shimmer />
        </Box>
      </Td>
    ))}
  </Tr>
);

function SportsAttendanceOverrideLogs() {
  const [tabIndex, setTabIndex] = useState(0);

  // ── Tab 1: Attendance Overrides State ──────────────────────────────────────
  const [attLogs, setAttLogs] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isAttLoading, setIsAttLoading] = useState(true);
  const [attCurrentPage, setAttCurrentPage] = useState(1);
  const [attSearchInput, setAttSearchInput] = useState('');
  const [attSearch, setAttSearch] = useState('');
  const [attStatusFilter, setAttStatusFilter] = useState('');

  // ── Tab 2: Grade Overrides State ───────────────────────────────────────────
  const [gradeLogs, setGradeLogs] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isGradeLoading, setIsGradeLoading] = useState(true);
  const [gradeCurrentPage, setGradeCurrentPage] = useState(1);
  const [gradeSearchInput, setGradeSearchInput] = useState('');
  const [gradeSearch, setGradeSearch] = useState('');
  const [gradeStatusFilter, setGradeStatusFilter] = useState('');
  const [revertingGradeId, setRevertingGradeId] = useState(null);

  // New Grade Override Modal State
  const {
    isOpen: isGradeModalOpen,
    onOpen: openGradeModal,
    onClose: closeGradeModal,
  } = useDisclosure();
  const [formStuNum, setFormStuNum] = useState('');
  const [formCourse, setFormCourse] = useState('');
  const [formTerm, setFormTerm] = useState('1');
  const [formGrade, setFormGrade] = useState('S');
  const [formReason, setFormReason] = useState('MEDICAL');
  const [formCustomReason, setFormCustomReason] = useState('');
  const [formSubmitting, setFormSubmitting] = useState(false);

  const toast = useToast();
  const currentUser = authService.getCurrentUser();
  const canEdit = currentUser && ALLOWED_OVERRIDE_ROLES.includes(currentUser.role);

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  // Debounced Search for Attendance Overrides
  useEffect(() => {
    const timer = setTimeout(() => {
      setAttSearch(attSearchInput);
      setAttCurrentPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [attSearchInput]);

  // Debounced Search for Grade Overrides
  useEffect(() => {
    const timer = setTimeout(() => {
      setGradeSearch(gradeSearchInput);
      setGradeCurrentPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [gradeSearchInput]);

  // Fetch Attendance Override Logs
  const fetchAttLogs = async () => {
    setIsAttLoading(true);
    try {
      const filters = {};
      if (attSearch) filters.search = attSearch;
      if (attStatusFilter) filters.status = attStatusFilter;
      const result = await sportsAttendanceService.getOverrideLogs(attCurrentPage, 50, filters);
      setAttLogs(result || { data: [], total: 0, page: 1, pages: 1 });
    } catch (error) {
      toast({
        title: 'Error loading attendance override logs',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsAttLoading(false);
    }
  };

  useEffect(() => {
    if (tabIndex === 0) {
      fetchAttLogs();
    }
  }, [attCurrentPage, attSearch, attStatusFilter, tabIndex]);

  // Fetch Grade Override Logs
  const fetchGradeLogs = async () => {
    setIsGradeLoading(true);
    try {
      const filters = {};
      if (gradeSearch) filters.search = gradeSearch;
      if (gradeStatusFilter) filters.status = gradeStatusFilter;
      const result = await sportsAttendanceService.getGradeOverrideLogs(gradeCurrentPage, 50, filters);
      setGradeLogs(result || { data: [], total: 0, page: 1, pages: 1 });
    } catch (error) {
      toast({
        title: 'Error loading grade override logs',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsGradeLoading(false);
    }
  };

  useEffect(() => {
    if (tabIndex === 1) {
      fetchGradeLogs();
    }
  }, [gradeCurrentPage, gradeSearch, gradeStatusFilter, tabIndex]);

  const parseSportName = (courseStr) => {
    if (!courseStr) return '';
    const parts = courseStr.split('-');
    return parts[3] || courseStr;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return String(dateStr);
    }
  };

  // Revert Grade Override directly from Log Table
  const handleRevertGrade = async (log) => {
    setRevertingGradeId(log.id);
    try {
      await sportsAttendanceService.overrideGrade({
        stu_num: log.stu_num,
        sports_course: log.sports_course,
        term: log.term,
        action: 'revert',
      });
      toast({
        title: 'Grade Override Reverted',
        description: `Reverted grade override for ${log.student_name} (${log.sports_course})`,
        status: 'success',
        duration: 3000,
      });
      fetchGradeLogs();
    } catch (err) {
      toast({
        title: 'Failed to revert grade override',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setRevertingGradeId(null);
    }
  };

  // Create Grade Override from Modal
  const handleCreateGradeOverride = async () => {
    if (!formStuNum || !formCourse) {
      toast({ title: 'Student Number and Sports Course are required', status: 'warning', duration: 2000 });
      return;
    }
    setFormSubmitting(true);
    try {
      await sportsAttendanceService.overrideGrade({
        stu_num: formStuNum.trim(),
        sports_course: formCourse.trim(),
        term: formTerm,
        new_grade: formGrade,
        reason: formReason,
        custom_reason: formCustomReason,
        action: 'override',
      });
      toast({
        title: 'Grade Override Saved',
        description: `Successfully applied grade ${formGrade} for ${formStuNum}`,
        status: 'success',
        duration: 3000,
      });
      closeGradeModal();
      setFormStuNum('');
      setFormCourse('');
      setFormCustomReason('');
      fetchGradeLogs();
    } catch (err) {
      toast({
        title: 'Grade Override Failed',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setFormSubmitting(false);
    }
  };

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
          <Flex justify="space-between" align="center" mb={2}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                Sports Override Audit Logs
              </Text>
              <Text color={textColor} fontSize="sm">
                Comprehensive audit trail of manual attendance and grade overrides
              </Text>
            </Box>
          </Flex>

          {/* Tabs */}
          <Tabs index={tabIndex} onChange={setTabIndex} colorScheme="blue" variant="enclosed" mt={3}>
            <TabList>
              <Tab fontWeight="bold">📋 Attendance Overrides</Tab>
              <Tab fontWeight="bold">🎓 Grade Overrides</Tab>
            </TabList>

            <TabPanels>
              {/* ────────────────── Tab 1: Attendance Overrides ────────────────── */}
              <TabPanel px={0} pt={4}>
                {/* Controls */}
                <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={3}>
                  <HStack spacing={2} flexWrap="wrap">
                    <InputGroup maxW="320px">
                      <InputLeftElement pointerEvents="none">
                        <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                      </InputLeftElement>
                      <Input
                        placeholder="Search student, number, editor, notes..."
                        value={attSearchInput}
                        onChange={(e) => setAttSearchInput(e.target.value)}
                      />
                      {(!isAttLoading && attSearchInput !== attSearch) && (
                        <InputRightElement>
                          <Spinner size="sm" />
                        </InputRightElement>
                      )}
                    </InputGroup>

                    <Select
                      placeholder="All Statuses"
                      maxW="180px"
                      value={attStatusFilter}
                      onChange={(e) => {
                        setAttStatusFilter(e.target.value);
                        setAttCurrentPage(1);
                      }}
                    >
                      <option value="active">Active (Present)</option>
                      <option value="reverted">Reverted (Absent)</option>
                    </Select>

                    {(attSearch || attStatusFilter) && (
                      <Button
                        leftIcon={<XMarkIcon className="h-4 w-4" />}
                        variant="ghost"
                        colorScheme="red"
                        onClick={() => {
                          setAttSearchInput('');
                          setAttSearch('');
                          setAttStatusFilter('');
                          setAttCurrentPage(1);
                        }}
                        size="sm"
                      >
                        Clear
                      </Button>
                    )}
                  </HStack>

                  {isAttLoading ? (
                    <Skeleton height="40px" width="200px" borderRadius="md" />
                  ) : (
                    <ButtonGroup isAttached>
                      <IconButton
                        icon={<ChevronLeftIcon className="h-5 w-5" />}
                        onClick={() => setAttCurrentPage(prev => Math.max(1, prev - 1))}
                        isDisabled={attCurrentPage <= 1}
                        aria-label="Previous Page"
                      />
                      <Button minWidth="100px">
                        Page {attCurrentPage} of {attLogs.pages || 1}
                      </Button>
                      <IconButton
                        icon={<ChevronRightIcon className="h-5 w-5" />}
                        onClick={() => setAttCurrentPage(prev => Math.min(attLogs.pages || 1, prev + 1))}
                        isDisabled={attCurrentPage >= (attLogs.pages || 1)}
                        aria-label="Next Page"
                      />
                    </ButtonGroup>
                  )}
                </Flex>

                <Text color={textColor} fontSize="sm" mb={4}>
                  {isAttLoading ? (
                    <Skeleton height="20px" width="180px" />
                  ) : (
                    `Showing ${attLogs.data?.length || 0} of ${attLogs.total || 0} attendance override records`
                  )}
                </Text>

                {/* Table */}
                <Box overflowX="auto">
                  <Table variant="simple" size="sm">
                    <Thead>
                      <Tr bg={gradientBg}>
                        <Th color="white" borderRight="1px solid white">Student</Th>
                        <Th color="white" borderRight="1px solid white">Sport</Th>
                        <Th color="white" borderRight="1px solid white">Date</Th>
                        <Th color="white" borderRight="1px solid white">Status</Th>
                        <Th color="white" borderRight="1px solid white">Reason</Th>
                        <Th color="white" borderRight="1px solid white">Remarks / Notes</Th>
                        <Th color="white" borderRight="1px solid white">Overridden By</Th>
                        <Th color="white" borderRight="1px solid white">Override Time</Th>
                        <Th color="white" borderRight="1px solid white">Reverted By</Th>
                        <Th color="white">Revert Time</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {isAttLoading ? (
                        [...Array(6)].map((_, i) => <SkeletonRow key={i} colCount={10} />)
                      ) : !attLogs.data || attLogs.data.length === 0 ? (
                        <Tr>
                          <Td colSpan={10} textAlign="center" py={8} borderColor={borderColor}>
                            No attendance override records found
                          </Td>
                        </Tr>
                      ) : (
                        attLogs.data.map((log) => {
                          const overrideTimeStr = log.created_at || log.createdAt || log.updated_at || log.updatedAt;
                          return (
                            <Tr key={log.id} _hover={{ bg: hoverBg }} transition="background 0.15s">
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <VStack align="start" spacing={0}>
                                  <Text fontSize="xs" fontWeight="medium" color={textColor}>
                                    {log.student_name}
                                  </Text>
                                  <Text fontSize="2xs" color="gray.500">
                                    {log.stu_num}
                                  </Text>
                                </VStack>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor} fontWeight="medium" title={log.sports_course}>
                                  {parseSportName(log.sports_course)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {log.punchdate}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                {log.is_active ? (
                                  <Badge colorScheme="green" px={2} py={0.5} borderRadius="md" fontSize="2xs">
                                    Active ✅
                                  </Badge>
                                ) : (
                                  <Badge colorScheme="orange" px={2} py={0.5} borderRadius="md" fontSize="2xs">
                                    Reverted ↩️
                                  </Badge>
                                )}
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {log.override_reason_text || OVERRIDE_REASONS[log.override_reason] || log.override_reason}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} maxW="200px">
                                <Text fontSize="xs" color={log.custom_reason ? 'gray.700' : 'gray.400'} isTruncated title={log.custom_reason || ''}>
                                  {log.custom_reason || '—'}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <VStack align="start" spacing={0}>
                                  <Text fontSize="xs" fontWeight="bold" color={textColor}>
                                    {log.overridden_by_username}
                                  </Text>
                                  <Text fontSize="2xs" color="gray.500">
                                    {log.overridden_by_role}
                                  </Text>
                                </VStack>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {formatDate(overrideTimeStr)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                {log.reverted_by_username ? (
                                  <Text fontSize="xs" fontWeight="bold" color={textColor}>
                                    {log.reverted_by_username}
                                  </Text>
                                ) : (
                                  <Text fontSize="xs" color="gray.400">—</Text>
                                )}
                              </Td>
                              <Td borderColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {formatDate(log.reverted_at)}
                                </Text>
                              </Td>
                            </Tr>
                          );
                        })
                      )}
                    </Tbody>
                  </Table>
                </Box>
              </TabPanel>

              {/* ────────────────── Tab 2: Grade Overrides ────────────────── */}
              <TabPanel px={0} pt={4}>
                {/* Controls */}
                <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={3}>
                  <HStack spacing={2} flexWrap="wrap">
                    <InputGroup maxW="320px">
                      <InputLeftElement pointerEvents="none">
                        <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                      </InputLeftElement>
                      <Input
                        placeholder="Search student, editor, notes..."
                        value={gradeSearchInput}
                        onChange={(e) => setGradeSearchInput(e.target.value)}
                      />
                      {(!isGradeLoading && gradeSearchInput !== gradeSearch) && (
                        <InputRightElement>
                          <Spinner size="sm" />
                        </InputRightElement>
                      )}
                    </InputGroup>

                    <Select
                      placeholder="All Statuses"
                      maxW="180px"
                      value={gradeStatusFilter}
                      onChange={(e) => {
                        setGradeStatusFilter(e.target.value);
                        setGradeCurrentPage(1);
                      }}
                    >
                      <option value="active">Active (Overridden)</option>
                      <option value="reverted">Reverted (Calculated)</option>
                    </Select>

                    {(gradeSearch || gradeStatusFilter) && (
                      <Button
                        leftIcon={<XMarkIcon className="h-4 w-4" />}
                        variant="ghost"
                        colorScheme="red"
                        onClick={() => {
                          setGradeSearchInput('');
                          setGradeSearch('');
                          setGradeStatusFilter('');
                          setGradeCurrentPage(1);
                        }}
                        size="sm"
                      >
                        Clear
                      </Button>
                    )}

                    {canEdit && (
                      <Button
                        leftIcon={<PlusIcon className="h-4 w-4" />}
                        colorScheme="purple"
                        size="sm"
                        onClick={openGradeModal}
                      >
                        New Grade Override
                      </Button>
                    )}
                  </HStack>

                  {isGradeLoading ? (
                    <Skeleton height="40px" width="200px" borderRadius="md" />
                  ) : (
                    <ButtonGroup isAttached>
                      <IconButton
                        icon={<ChevronLeftIcon className="h-5 w-5" />}
                        onClick={() => setGradeCurrentPage(prev => Math.max(1, prev - 1))}
                        isDisabled={gradeCurrentPage <= 1}
                        aria-label="Previous Page"
                      />
                      <Button minWidth="100px">
                        Page {gradeCurrentPage} of {gradeLogs.pages || 1}
                      </Button>
                      <IconButton
                        icon={<ChevronRightIcon className="h-5 w-5" />}
                        onClick={() => setGradeCurrentPage(prev => Math.min(gradeLogs.pages || 1, prev + 1))}
                        isDisabled={gradeCurrentPage >= (gradeLogs.pages || 1)}
                        aria-label="Next Page"
                      />
                    </ButtonGroup>
                  )}
                </Flex>

                <Text color={textColor} fontSize="sm" mb={4}>
                  {isGradeLoading ? (
                    <Skeleton height="20px" width="180px" />
                  ) : (
                    `Showing ${gradeLogs.data?.length || 0} of ${gradeLogs.total || 0} grade override records`
                  )}
                </Text>

                {/* Table */}
                <Box overflowX="auto">
                  <Table variant="simple" size="sm">
                    <Thead>
                      <Tr bg={gradientBg}>
                        <Th color="white" borderRight="1px solid white">Student</Th>
                        <Th color="white" borderRight="1px solid white">Sport</Th>
                        <Th color="white" borderRight="1px solid white">Term</Th>
                        <Th color="white" borderRight="1px solid white">Original Grade</Th>
                        <Th color="white" borderRight="1px solid white">New Grade</Th>
                        <Th color="white" borderRight="1px solid white">Status</Th>
                        <Th color="white" borderRight="1px solid white">Reason</Th>
                        <Th color="white" borderRight="1px solid white">Remarks / Notes</Th>
                        <Th color="white" borderRight="1px solid white">Overridden By</Th>
                        <Th color="white" borderRight="1px solid white">Override Time</Th>
                        <Th color="white" borderRight="1px solid white">Reverted By</Th>
                        <Th color="white" borderRight="1px solid white">Revert Time</Th>
                        <Th color="white">Action</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {isGradeLoading ? (
                        [...Array(6)].map((_, i) => <SkeletonRow key={i} colCount={13} />)
                      ) : !gradeLogs.data || gradeLogs.data.length === 0 ? (
                        <Tr>
                          <Td colSpan={13} textAlign="center" py={8} borderColor={borderColor}>
                            No grade override records found
                          </Td>
                        </Tr>
                      ) : (
                        gradeLogs.data.map((log) => {
                          const overrideTimeStr = log.created_at || log.createdAt || log.updated_at || log.updatedAt;
                          return (
                            <Tr key={log.id} _hover={{ bg: hoverBg }} transition="background 0.15s">
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <VStack align="start" spacing={0}>
                                  <Text fontSize="xs" fontWeight="medium" color={textColor}>
                                    {log.student_name}
                                  </Text>
                                  <Text fontSize="2xs" color="gray.500">
                                    {log.stu_num}
                                  </Text>
                                </VStack>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor} fontWeight="medium" title={log.sports_course}>
                                  {parseSportName(log.sports_course)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {log.term}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} textAlign="center">
                                <Badge colorScheme={log.original_grade === 'S' ? 'green' : 'gray'} px={2} py={0.5} borderRadius="md" fontSize="2xs">
                                  {log.original_grade || 'U'}
                                </Badge>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} textAlign="center">
                                <Badge colorScheme={log.new_grade === 'S' ? 'green' : 'red'} px={2} py={0.5} borderRadius="md" fontSize="2xs" fontWeight="bold">
                                  {log.new_grade}
                                </Badge>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                {log.is_active ? (
                                  <Badge colorScheme="purple" px={2} py={0.5} borderRadius="md" fontSize="2xs">
                                    Active ✏️
                                  </Badge>
                                ) : (
                                  <Badge colorScheme="orange" px={2} py={0.5} borderRadius="md" fontSize="2xs">
                                    Reverted ↩️
                                  </Badge>
                                )}
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {log.override_reason_text || OVERRIDE_REASONS[log.override_reason] || log.override_reason}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} maxW="200px">
                                <Text fontSize="xs" color={log.custom_reason ? 'gray.700' : 'gray.400'} isTruncated title={log.custom_reason || ''}>
                                  {log.custom_reason || '—'}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <VStack align="start" spacing={0}>
                                  <Text fontSize="xs" fontWeight="bold" color={textColor}>
                                    {log.overridden_by_username}
                                  </Text>
                                  <Text fontSize="2xs" color="gray.500">
                                    {log.overridden_by_role}
                                  </Text>
                                </VStack>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {formatDate(overrideTimeStr)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                {log.reverted_by_username ? (
                                  <Text fontSize="xs" fontWeight="bold" color={textColor}>
                                    {log.reverted_by_username}
                                  </Text>
                                ) : (
                                  <Text fontSize="xs" color="gray.400">—</Text>
                                )}
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {formatDate(log.reverted_at)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor}>
                                {canEdit && log.is_active ? (
                                  <Button
                                    size="xs"
                                    colorScheme="orange"
                                    variant="outline"
                                    onClick={() => handleRevertGrade(log)}
                                    isLoading={revertingGradeId === log.id}
                                  >
                                    ↩️ Revert
                                  </Button>
                                ) : (
                                  <Text fontSize="xs" color="gray.400">—</Text>
                                )}
                              </Td>
                            </Tr>
                          );
                        })
                      )}
                    </Tbody>
                  </Table>
                </Box>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </Box>
      </Card>

      {/* Manual Grade Override Modal */}
      <Modal isOpen={isGradeModalOpen} onClose={closeGradeModal} size="md" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader fontSize="md">✏️ New Grade Override</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={3} align="stretch">
              <Box>
                <Text fontSize="xs" fontWeight="bold" mb={1}>Student ID *</Text>
                <Input
                  size="sm"
                  placeholder="e.g. 230101001"
                  value={formStuNum}
                  onChange={(e) => setFormStuNum(e.target.value)}
                />
              </Box>
              <Box>
                <Text fontSize="xs" fontWeight="bold" mb={1}>Sports Course *</Text>
                <Input
                  size="sm"
                  placeholder="e.g. SOC-B1-2024-Football"
                  value={formCourse}
                  onChange={(e) => setFormCourse(e.target.value)}
                />
              </Box>
              <Box>
                <Text fontSize="xs" fontWeight="bold" mb={1}>Term</Text>
                <Input
                  size="sm"
                  placeholder="e.g. 1"
                  value={formTerm}
                  onChange={(e) => setFormTerm(e.target.value)}
                />
              </Box>
              <Box>
                <Text fontSize="xs" fontWeight="bold" mb={1}>Target Grade *</Text>
                <Select
                  size="sm"
                  value={formGrade}
                  onChange={(e) => setFormGrade(e.target.value)}
                >
                  <option value="S">S (Satisfactory / 75%+)</option>
                  <option value="U">U (Unsatisfactory / &lt;75%)</option>
                </Select>
              </Box>
              <Box>
                <Text fontSize="xs" fontWeight="bold" mb={1}>Reason *</Text>
                <Select
                  size="sm"
                  value={formReason}
                  onChange={(e) => setFormReason(e.target.value)}
                >
                  {OVERRIDE_REASON_OPTIONS.map(r => (
                    <option key={r.code} value={r.code}>{r.label}</option>
                  ))}
                </Select>
              </Box>
              <Box>
                <Text fontSize="xs" fontWeight="bold" mb={1}>Remarks / Notes (Optional)</Text>
                <Input
                  size="sm"
                  placeholder="Explanation or justification..."
                  value={formCustomReason}
                  onChange={(e) => setFormCustomReason(e.target.value)}
                />
              </Box>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} size="sm" onClick={closeGradeModal}>Cancel</Button>
            <Button
              colorScheme="purple"
              size="sm"
              onClick={handleCreateGradeOverride}
              isLoading={formSubmitting}
            >
              Apply Grade Override
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default SportsAttendanceOverrideLogs;
