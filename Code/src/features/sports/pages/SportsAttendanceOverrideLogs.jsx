// src/pages/SportsAttendanceOverrideLogs.jsx
import { useState, useEffect } from 'react';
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
import { authService } from '../../../services/authService';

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

const MC_REASON_LABELS = {
  BIOMETRIC_DEVICE_ERROR: 'Biometric device error / offline',
  FINGERPRINT_NOT_RECOGNIZED: 'Fingerprint did not work / not recognized',
  TECHNICAL_NETWORK_ISSUE: 'Technical / Network sync issue at venue',
  COACH_VERIFIED: 'Coach / Event coordinator verified on-site',
  LATE_PUNCH_OUTSIDE_WINDOW: 'Attended event but punched outside time window',
  OTHER: 'Other',
};

const ALLOWED_OVERRIDE_ROLES = ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'];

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

  // ── Tab 3: Special Exemptions (Sports Director) State ──────────────────────
  const [exemptionLogs, setExemptionLogs] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isExemptionLoading, setIsExemptionLoading] = useState(true);
  const [exemptionCurrentPage, setExemptionCurrentPage] = useState(1);
  const [exemptionSearchInput, setExemptionSearchInput] = useState('');
  const [exemptionSearch, setExemptionSearch] = useState('');
  const [exemptionStatusFilter, setExemptionStatusFilter] = useState('');
  const [exemptionTermFilter, setExemptionTermFilter] = useState('');
  const [exemptionTerms, setExemptionTerms] = useState([]);
  const [revertingExemptionId, setRevertingExemptionId] = useState(null);

  // ── Tab 4: MasterClass Attendance Overrides State ───────────────────────────
  const [mcLogs, setMcLogs] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isMcLoading, setIsMcLoading] = useState(true);
  const [mcCurrentPage, setMcCurrentPage] = useState(1);
  const [mcSearchInput, setMcSearchInput] = useState('');
  const [mcSearch, setMcSearch] = useState('');
  const [mcStatusFilter, setMcStatusFilter] = useState('');
  const [revertingMcId, setRevertingMcId] = useState(null);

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

  // Debounced Search for Special Exemptions
  useEffect(() => {
    const timer = setTimeout(() => {
      setExemptionSearch(exemptionSearchInput);
      setExemptionCurrentPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [exemptionSearchInput]);

  // Debounced Search for MasterClass Overrides
  useEffect(() => {
    const timer = setTimeout(() => {
      setMcSearch(mcSearchInput);
      setMcCurrentPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [mcSearchInput]);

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

  // Fetch Special Exemption Logs
  const fetchExemptionLogs = async () => {
    setIsExemptionLoading(true);
    try {
      const filters = {};
      if (exemptionSearch) filters.search = exemptionSearch;
      if (exemptionStatusFilter) filters.status = exemptionStatusFilter;
      if (exemptionTermFilter) filters.term = exemptionTermFilter;
      const result = await sportsAttendanceService.getSpecialExemptionLogs(exemptionCurrentPage, 50, filters);
      setExemptionLogs(result || { data: [], total: 0, page: 1, pages: 1 });
      setExemptionTerms(result?.available_terms || []);
    } catch (error) {
      toast({
        title: 'Error loading special exemption logs',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsExemptionLoading(false);
    }
  };

  useEffect(() => {
    if (tabIndex === 2) {
      fetchExemptionLogs();
    }
  }, [exemptionCurrentPage, exemptionSearch, exemptionStatusFilter, exemptionTermFilter, tabIndex]);

  // Fetch MasterClass Override Logs
  const fetchMcLogs = async () => {
    setIsMcLoading(true);
    try {
      const filters = {};
      if (mcSearch) filters.search = mcSearch;
      if (mcStatusFilter) filters.status = mcStatusFilter;
      const result = await sportsAttendanceService.getMasterClassAttendanceOverrides(mcCurrentPage, 50, filters);
      setMcLogs(result || { data: [], total: 0, page: 1, pages: 1 });
    } catch (error) {
      toast({
        title: 'Error loading MasterClass attendance override logs',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsMcLoading(false);
    }
  };

  useEffect(() => {
    if (tabIndex === 3) {
      fetchMcLogs();
    }
  }, [mcCurrentPage, mcSearch, mcStatusFilter, tabIndex]);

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

  // Revert Special Exemption directly from Log Table
  const handleRevertExemption = async (log) => {
    setRevertingExemptionId(log.id);
    try {
      await sportsAttendanceService.revertSpecialExemption({ id: log.id });
      toast({
        title: 'Special Exemption Reverted',
        description: `Reverted special exemption for ${log.student_name} (${log.sports_course})`,
        status: 'success',
        duration: 3000,
      });
      fetchExemptionLogs();
    } catch (err) {
      toast({
        title: 'Failed to revert special exemption',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setRevertingExemptionId(null);
    }
  };

  // Revert MasterClass Override directly from Log Table
  const handleRevertMc = async (log) => {
    if (!window.confirm(`Are you sure you want to revert manual MasterClass attendance boost (+10%) for ${log.student_name}?`)) {
      return;
    }
    setRevertingMcId(log.id);
    try {
      await sportsAttendanceService.revertMasterClassManualAttendance(log.registration_id, 'Reverted from Override Audit Log');
      toast({
        title: 'MasterClass attendance override reverted',
        description: `Reverted attendance boost for ${log.student_name}. Attendance and grades have been recomputed.`,
        status: 'success',
        duration: 3000,
      });
      fetchMcLogs();
    } catch (error) {
      toast({
        title: 'Failed to revert MasterClass attendance override',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setRevertingMcId(null);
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
              <Tab fontWeight="bold">⭐ Sports Director Special Exemptions</Tab>
              <Tab fontWeight="bold">🎯 MasterClass Attendance Overrides</Tab>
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

              {/* ────────────────── Tab 3: Special Exemptions (Sports Director) ────────────────── */}
              <TabPanel px={0} pt={4}>
                {/* Controls */}
                <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={3}>
                  <HStack spacing={2} flexWrap="wrap">
                    <InputGroup maxW="320px">
                      <InputLeftElement pointerEvents="none">
                        <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                      </InputLeftElement>
                      <Input
                        placeholder="Search student, course, comment, director..."
                        value={exemptionSearchInput}
                        onChange={(e) => setExemptionSearchInput(e.target.value)}
                        size="sm"
                        borderRadius="md"
                      />
                    </InputGroup>

                    <Select
                      maxW="160px"
                      size="sm"
                      borderRadius="md"
                      value={exemptionStatusFilter}
                      onChange={(e) => {
                        setExemptionStatusFilter(e.target.value);
                        setExemptionCurrentPage(1);
                      }}
                    >
                      <option value="">All Statuses</option>
                      <option value="active">Active ⭐</option>
                      <option value="reverted">Reverted ↩️</option>
                    </Select>

                    <Select
                      maxW="140px"
                      size="sm"
                      borderRadius="md"
                      value={exemptionTermFilter}
                      aria-label="Filter special exemption logs by term"
                      onChange={(e) => {
                        setExemptionTermFilter(e.target.value);
                        setExemptionCurrentPage(1);
                      }}
                    >
                      <option value="">All Terms</option>
                      {exemptionTerms.map(term => (
                        <option key={term} value={term}>Term {term}</option>
                      ))}
                    </Select>

                    {(exemptionSearchInput || exemptionStatusFilter || exemptionTermFilter) && (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setExemptionSearchInput('');
                          setExemptionSearch('');
                          setExemptionStatusFilter('');
                          setExemptionTermFilter('');
                          setExemptionCurrentPage(1);
                        }}
                        size="sm"
                      >
                        Clear
                      </Button>
                    )}
                  </HStack>

                  {isExemptionLoading ? (
                    <Skeleton height="40px" width="200px" borderRadius="md" />
                  ) : (
                    <ButtonGroup isAttached>
                      <IconButton
                        icon={<ChevronLeftIcon className="h-5 w-5" />}
                        onClick={() => setExemptionCurrentPage(prev => Math.max(1, prev - 1))}
                        isDisabled={exemptionCurrentPage <= 1}
                        aria-label="Previous Page"
                      />
                      <Button minWidth="100px">
                        Page {exemptionCurrentPage} of {exemptionLogs.pages || 1}
                      </Button>
                      <IconButton
                        icon={<ChevronRightIcon className="h-5 w-5" />}
                        onClick={() => setExemptionCurrentPage(prev => Math.min(exemptionLogs.pages || 1, prev + 1))}
                        isDisabled={exemptionCurrentPage >= (exemptionLogs.pages || 1)}
                        aria-label="Next Page"
                      />
                    </ButtonGroup>
                  )}
                </Flex>

                <Text color={textColor} fontSize="sm" mb={4}>
                  {isExemptionLoading ? (
                    <Skeleton height="20px" width="180px" />
                  ) : (
                    `Showing ${exemptionLogs.data?.length || 0} of ${exemptionLogs.total || 0} special exemption records`
                  )}
                </Text>

                {/* Table */}
                <Box overflowX="auto">
                  <Table variant="simple" size="sm">
                    <Thead>
                      <Tr bg={gradientBg}>
                        <Th color="white" borderRight="1px solid white">Student</Th>
                        <Th color="white" borderRight="1px solid white">Sport Course</Th>
                        <Th color="white" borderRight="1px solid white">Coach</Th>
                        <Th color="white" borderRight="1px solid white">Term</Th>
                        <Th color="white" borderRight="1px solid white">Added %</Th>
                        <Th color="white" borderRight="1px solid white">Base %</Th>
                        <Th color="white" borderRight="1px solid white">Final %</Th>
                        <Th color="white" borderRight="1px solid white">Grade</Th>
                        <Th color="white" borderRight="1px solid white">Status</Th>
                        <Th color="white" borderRight="1px solid white">Sports Director Comment</Th>
                        <Th color="white" borderRight="1px solid white">Granted By</Th>
                        <Th color="white" borderRight="1px solid white">Granted At</Th>
                        <Th color="white" borderRight="1px solid white">Reverted By</Th>
                        <Th color="white" borderRight="1px solid white">Reverted At</Th>
                        <Th color="white">Action</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {isExemptionLoading ? (
                        [...Array(6)].map((_, i) => <SkeletonRow key={i} colCount={15} />)
                      ) : !exemptionLogs.data || exemptionLogs.data.length === 0 ? (
                        <Tr>
                          <Td colSpan={15} textAlign="center" py={8} borderColor={borderColor}>
                            No special exemption records found
                          </Td>
                        </Tr>
                      ) : (
                        exemptionLogs.data.map((log) => {
                          const createdAtStr = log.created_at || log.createdAt;
                          const revertedAtStr = log.reverted_at;
                          return (
                            <Tr key={log.id} _hover={{ bg: hoverBg }}>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <VStack align="start" spacing={0}>
                                  <Text fontWeight="bold" fontSize="xs" color={textColor}>
                                    {log.student_name}
                                  </Text>
                                  <Badge colorScheme="blue" variant="subtle" fontSize="2xs">
                                    {log.stu_num}
                                  </Badge>
                                </VStack>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" fontWeight="medium" color={textColor} maxW="180px" isTruncated title={log.sports_course}>
                                  {parseSportName(log.sports_course)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {log.coach_name || '—'}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} textAlign="center">
                                <Badge colorScheme="gray" fontSize="2xs">{log.term || 1}</Badge>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} textAlign="center">
                                <Badge colorScheme="purple" fontSize="xs" fontWeight="bold">
                                  +{parseFloat(log.exemption_percentage || 0)}%
                                </Badge>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} textAlign="center">
                                <Text fontSize="xs" color={textColor}>
                                  {parseFloat(log.original_percentage || 0)}%
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} textAlign="center">
                                <Text fontSize="xs" fontWeight="bold" color={parseFloat(log.final_percentage) >= 75 ? 'green.500' : 'red.500'}>
                                  {parseFloat(log.final_percentage || 0)}%
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} textAlign="center">
                                <Badge colorScheme={log.new_grade === 'S' ? 'green' : 'red'} px={2} py={0.5} borderRadius="md" fontSize="xs" fontWeight="bold">
                                  {log.new_grade || 'S'}
                                </Badge>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                {log.is_active ? (
                                  <Badge colorScheme="green" px={2} py={0.5} borderRadius="md" fontSize="2xs">
                                    Active ⭐
                                  </Badge>
                                ) : (
                                  <Badge colorScheme="orange" px={2} py={0.5} borderRadius="md" fontSize="2xs">
                                    Reverted ↩️
                                  </Badge>
                                )}
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} maxW="220px">
                                <Text fontSize="xs" color="gray.700" isTruncated title={log.comment || ''}>
                                  {log.comment || '—'}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <VStack align="start" spacing={0}>
                                  <Text fontSize="xs" fontWeight="bold" color={textColor}>
                                    {log.exempted_by_username}
                                  </Text>
                                  <Text fontSize="2xs" color="gray.500">
                                    {log.exempted_by_role}
                                  </Text>
                                </VStack>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {formatDate(createdAtStr)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {log.reverted_by_username || '—'}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {formatDate(revertedAtStr)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} textAlign="center">
                                {log.is_active && canEdit ? (
                                  <Button
                                    size="xs"
                                    colorScheme="orange"
                                    variant="outline"
                                    onClick={() => handleRevertExemption(log)}
                                    isLoading={revertingExemptionId === log.id}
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

              {/* ────────────────── Tab 4: MasterClass Attendance Overrides ────────────────── */}
              <TabPanel px={0} pt={4}>
                {/* Controls */}
                <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={3}>
                  <HStack spacing={2} flexWrap="wrap">
                    <InputGroup maxW="320px">
                      <InputLeftElement pointerEvents="none">
                        <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                      </InputLeftElement>
                      <Input
                        placeholder="Search student, event, course, remarks..."
                        value={mcSearchInput}
                        onChange={(e) => setMcSearchInput(e.target.value)}
                        size="sm"
                        borderRadius="md"
                      />
                    </InputGroup>

                    <Select
                      maxW="160px"
                      size="sm"
                      borderRadius="md"
                      value={mcStatusFilter}
                      onChange={(e) => {
                        setMcStatusFilter(e.target.value);
                        setMcCurrentPage(1);
                      }}
                    >
                      <option value="">All Statuses</option>
                      <option value="active">Active ⭐</option>
                      <option value="reverted">Reverted ↩️</option>
                    </Select>

                    {(mcSearchInput || mcStatusFilter) && (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setMcSearchInput('');
                          setMcSearch('');
                          setMcStatusFilter('');
                          setMcCurrentPage(1);
                        }}
                        size="sm"
                      >
                        Clear
                      </Button>
                    )}
                  </HStack>

                  {isMcLoading ? (
                    <Skeleton height="40px" width="200px" borderRadius="md" />
                  ) : (
                    <ButtonGroup isAttached>
                      <IconButton
                        icon={<ChevronLeftIcon className="h-5 w-5" />}
                        onClick={() => setMcCurrentPage(prev => Math.max(1, prev - 1))}
                        isDisabled={mcCurrentPage <= 1}
                        aria-label="Previous Page"
                      />
                      <Button minWidth="100px">
                        Page {mcCurrentPage} of {mcLogs.pages || 1}
                      </Button>
                      <IconButton
                        icon={<ChevronRightIcon className="h-5 w-5" />}
                        onClick={() => setMcCurrentPage(prev => Math.min(mcLogs.pages || 1, prev + 1))}
                        isDisabled={mcCurrentPage >= (mcLogs.pages || 1)}
                        aria-label="Next Page"
                      />
                    </ButtonGroup>
                  )}
                </Flex>

                <Text color={textColor} fontSize="sm" mb={4}>
                  {isMcLoading ? (
                    <Skeleton height="20px" width="180px" />
                  ) : (
                    `Showing ${mcLogs.data?.length || 0} of ${mcLogs.total || 0} MasterClass override records`
                  )}
                </Text>

                {/* Table */}
                <Box overflowX="auto">
                  <Table variant="simple" size="sm">
                    <Thead>
                      <Tr bg={gradientBg}>
                        <Th color="white" borderRight="1px solid white">Student</Th>
                        <Th color="white" borderRight="1px solid white">Event</Th>
                        <Th color="white" borderRight="1px solid white">Boosted Sport Course</Th>
                        <Th color="white" borderRight="1px solid white">Term</Th>
                        <Th color="white" borderRight="1px solid white">Boost %</Th>
                        <Th color="white" borderRight="1px solid white">Status</Th>
                        <Th color="white" borderRight="1px solid white">Reason</Th>
                        <Th color="white" borderRight="1px solid white">Remarks</Th>
                        <Th color="white" borderRight="1px solid white">Marked By</Th>
                        <Th color="white" borderRight="1px solid white">Marked At</Th>
                        <Th color="white" borderRight="1px solid white">Reverted By</Th>
                        <Th color="white" borderRight="1px solid white">Reverted At</Th>
                        <Th color="white">Action</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {isMcLoading ? (
                        [...Array(6)].map((_, i) => <SkeletonRow key={i} colCount={13} />)
                      ) : !mcLogs.data || mcLogs.data.length === 0 ? (
                        <Tr>
                          <Td colSpan={13} textAlign="center" py={8} borderColor={borderColor}>
                            No MasterClass override records found
                          </Td>
                        </Tr>
                      ) : (
                        mcLogs.data.map((log) => {
                          const createdAtStr = log.created_at || log.createdAt;
                          const revertedAtStr = log.reverted_at;
                          return (
                            <Tr key={log.id} _hover={{ bg: hoverBg }}>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <VStack align="start" spacing={0}>
                                  <Text fontWeight="semibold" fontSize="xs" color={titleColor}>
                                    {log.student_name}
                                  </Text>
                                  <Text fontSize="2xs" color="gray.500" fontFamily="mono">
                                    {log.stu_num}
                                  </Text>
                                </VStack>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" fontWeight="medium" color={titleColor}>
                                  {log.event_name}
                                </Text>
                                <Text fontSize="2xs" color="gray.500">
                                  {log.event_uid}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {log.boosted_sport_course}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Badge size="sm" variant="subtle" colorScheme="blue">
                                  {log.term}
                                </Badge>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Badge colorScheme="purple" fontSize="xs">
                                  +{parseFloat(log.boost_percentage || 10).toFixed(2)}%
                                </Badge>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Badge
                                  colorScheme={log.is_active ? 'green' : 'gray'}
                                  fontSize="2xs"
                                  borderRadius="full"
                                  px={2}
                                >
                                  {log.is_active ? 'Active ⭐' : 'Reverted ↩️'}
                                </Badge>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" fontWeight="medium" color={titleColor}>
                                  {MC_REASON_LABELS[log.override_reason] || log.override_reason}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} maxW="200px">
                                <Text fontSize="xs" color={textColor} noOfLines={2} title={log.remarks}>
                                  {log.remarks || '—'}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" fontWeight="semibold" color={textColor}>
                                  {log.overridden_by_username}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {formatDate(createdAtStr)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" fontWeight="semibold" color={textColor}>
                                  {log.reverted_by_username || '—'}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                <Text fontSize="xs" color={textColor}>
                                  {formatDate(revertedAtStr)}
                                </Text>
                              </Td>
                              <Td borderColor={borderColor}>
                                {canEdit && log.is_active ? (
                                  <Button
                                    size="xs"
                                    colorScheme="orange"
                                    variant="outline"
                                    onClick={() => handleRevertMc(log)}
                                    isLoading={revertingMcId === log.id}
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
