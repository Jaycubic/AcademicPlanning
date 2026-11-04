// Code/src/components/planning/workflow/allocation/ElectiveSelectionPanel.jsx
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
  AlertTitle,
  AlertDescription,
  Divider,
  SimpleGrid,
  Checkbox,
  FormControl,
  FormLabel,
  FormHelperText,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
  Spinner,
  Wrap,
  WrapItem,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
} from '@chakra-ui/react';
import {
  ArrowDownTrayIcon,
  FunnelIcon,
  XMarkIcon,
  PlusIcon,
  InformationCircleIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  PlayIcon,
  PauseIcon,
  StopIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';

import { electivesService } from '../../../../services/planning/electivesService';
import { reviewService } from '../../../../services/planning/reviewService';
import { workflowStageService } from '../../../../services/planning/workflowStageService';
import { ForceAllocateDrawer } from '../electives/ForceAllocateDrawer';
import { ReasonDialog } from '../ReasonDialog';
import { StatusChip } from '../../StatusChip';
import { notifyPlanningError } from '../../../../utils/planningToast';

const PAGE_SIZE = 50;
const DEFAULT_CREDIT_RANGE = { minimum_credits: 18, maximum_credits: 21 };

function normalizeCreditRangePolicies(policies) {
  const value = policies && typeof policies === 'object' ? policies : {};
  return {
    default: { ...DEFAULT_CREDIT_RANGE, ...(value.default || {}) },
    batches: value.batches && typeof value.batches === 'object' ? value.batches : {},
    major_minor: Array.isArray(value.major_minor) ? value.major_minor : [],
    students: value.students && typeof value.students === 'object' ? value.students : {},
  };
}

function formatKolkataDateTime(value) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value)).reduce((result, part) => {
    result[part.type] = part.value;
    return result;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function kolkataDateTimeToIso(value) {
  if (!value) return undefined;
  const [datePart, timePart] = value.split('T');
  if (!datePart || !timePart) return undefined;
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);
  const wallTime = Date.UTC(year, month - 1, day, hour, minute);
  const localParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(wallTime)).reduce((result, part) => {
    result[part.type] = part.value;
    return result;
  }, {});
  const representedWallTime = Date.UTC(
    Number(localParts.year),
    Number(localParts.month) - 1,
    Number(localParts.day),
    Number(localParts.hour),
    Number(localParts.minute)
  );
  return new Date(wallTime - (representedWallTime - wallTime)).toISOString();
}

const REASON_CODES = [
  { value: 'FACULTY_DISCUSSION', label: 'Faculty Discussion' },
  { value: 'LOW_ENROLMENT', label: 'Low Enrolment' },
  { value: 'CURRICULUM', label: 'Curriculum Change' },
  { value: 'NO_FACULTY', label: 'No Faculty Available' },
  { value: 'OTHER', label: 'Other' },
];

export function ElectiveSelectionPanel({ cycle, stage, onDataMutated }) {
  const toast = useToast();
  const cycleId = cycle?.id;

  // ── Tab state ────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState(0);

  // ── Config & Preflight state ─────────────────────────────────────────────
  const [configData, setConfigData] = useState(null);
  const [isConfigLoading, setIsConfigLoading] = useState(true);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState(null);
  const [preview, setPreview] = useState(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isWindowActionBusy, setIsWindowActionBusy] = useState(false);
  const timeSettingsDisclosure = useDisclosure();
  const creditRangesDisclosure = useDisclosure();

  // Form fields for Window & Audience
  const [targetMode, setTargetMode] = useState('BATCHES');
  const [selectedBatches, setSelectedBatches] = useState([]);
  const [selectedTerms, setSelectedTerms] = useState([]);
  const [studentIdsInput, setStudentIdsInput] = useState('');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [maxElectives, setMaxElectives] = useState('');
  const [creditRangePolicies, setCreditRangePolicies] = useState(normalizeCreditRangePolicies());
  const [majorMinorScopes, setMajorMinorScopes] = useState([]);
  const [studentScopeSearch, setStudentScopeSearch] = useState('');
  const [studentScopeResults, setStudentScopeResults] = useState([]);
  const [selectedCreditStudent, setSelectedCreditStudent] = useState('');
  const [isCreditScopeLoading, setIsCreditScopeLoading] = useState(false);
  const [creditRangeMinInput, setCreditRangeMinInput] = useState('18');
  const [creditRangeMaxInput, setCreditRangeMaxInput] = useState('21');
  const [selectedMajorMinor, setSelectedMajorMinor] = useState('');
  const [creditRuleSaveTime, setCreditRuleSaveTime] = useState(null);

  // ── Courses tab data ─────────────────────────────────────────────────────
  const [coursesData, setCoursesData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isCoursesLoading, setIsCoursesLoading] = useState(true);
  const [coursesPage, setCoursesPage] = useState(1);
  const [batchFilter, setBatchFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('');
  const [minEnrolment, setMinEnrolment] = useState(10);

  // ── Drop / Reactivate course modal ───────────────────────────────────────
  const dropDialog = useDisclosure();
  const [pendingCourseAction, setPendingCourseAction] = useState(null); // { row, action: 'DROP' | 'REACTIVATE' }
  const [pendingReasonCode, setPendingReasonCode] = useState('FACULTY_DISCUSSION');
  const [isActionLoading, setIsActionLoading] = useState(false);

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

  // ── Force allocate drawer ───────────────────────────────────────────────
  const forceDrawer = useDisclosure();
  const [isForcing, setIsForcing] = useState(false);

  const scopeBatches = useMemo(() => {
    return cycle?.config?.allocation?.batches || [];
  }, [cycle]);

  const alignedTerms = useMemo(() => {
    const bTerms = configData?.batchTerms || {};
    const all = configData?.availableTerms || [];
    if (!selectedBatches || selectedBatches.length === 0) {
      return all;
    }
    const set = new Set();
    selectedBatches.forEach(b => {
      (bTerms[b] || []).forEach(t => set.add(t));
      const norm = (b || '').replace(/\s+/g, '').toUpperCase();
      (bTerms[norm] || []).forEach(t => set.add(t));
    });
    const filtered = all.filter(t => set.has(t));
    return filtered.length > 0 ? filtered : all;
  }, [configData, selectedBatches]);

  const handleBatchesChange = (newBatches) => {
    setSelectedBatches(newBatches);
    const bTerms = configData?.batchTerms || {};
    const allTerms = configData?.availableTerms || [];
    if (!newBatches || newBatches.length === 0) {
      setSelectedTerms(allTerms);
      return;
    }
    const set = new Set();
    newBatches.forEach(b => {
      (bTerms[b] || []).forEach(t => set.add(t));
      const norm = (b || '').replace(/\s+/g, '').toUpperCase();
      (bTerms[norm] || []).forEach(t => set.add(t));
    });
    const newMatchingTerms = allTerms.filter(t => set.has(t));
    setSelectedTerms(newMatchingTerms.length > 0 ? newMatchingTerms : allTerms);
  };

  // ── 1. Fetch Configuration & Preview ──────────────────────────────────────
  const fetchConfig = useCallback(async () => {
    if (!cycleId) return false;
    setIsConfigLoading(true);
    try {
      const res = await electivesService.getSelectionConfig(cycleId);
      const data = res.data || {};
      setConfigData(data);

      const cfg = data.config || {};
      setTargetMode(cfg.target_mode || 'BATCHES');
      const loadedBatches = (cfg.target_batches && cfg.target_batches.length > 0)
        ? cfg.target_batches
        : (data.availableBatches || []);
      setSelectedBatches(loadedBatches);

      const bTerms = data.batchTerms || {};
      const allTerms = data.availableTerms || [];
      const set = new Set();
      loadedBatches.forEach(b => {
        (bTerms[b] || []).forEach(t => set.add(t));
        const norm = (b || '').replace(/\s+/g, '').toUpperCase();
        (bTerms[norm] || []).forEach(t => set.add(t));
      });
      const matchingTerms = allTerms.filter(t => set.has(t));
      const effectiveTerms = matchingTerms.length > 0 ? matchingTerms : allTerms;

      const validSavedTerms = (cfg.target_terms && cfg.target_terms.length > 0)
        ? cfg.target_terms.filter(t => effectiveTerms.includes(t))
        : [];
      setSelectedTerms(validSavedTerms.length > 0 ? validSavedTerms : effectiveTerms);

      if (cfg.updated_at) {
        setLastSavedTime(new Date(cfg.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      }

      setStudentIdsInput((cfg.target_students || []).join(', '));
      setOpensAt(formatKolkataDateTime(cfg.opens_at));
      setClosesAt(formatKolkataDateTime(cfg.closes_at));
      setMaxElectives(cfg.maximum_elective_count ?? '');
      setCreditRangePolicies(normalizeCreditRangePolicies(cfg.credit_range_policies));
      return true;
    } catch (e) {
      notifyPlanningError(toast, e, 'Failed to load selection configuration');
      return false;
    } finally {
      setIsConfigLoading(false);
    }
  }, [cycleId, toast]);

  const fetchPreview = useCallback(async () => {
    if (!cycleId) return;
    setIsPreviewLoading(true);
    try {
      const res = await electivesService.getSelectionPreview(cycleId);
      setPreview(res.data || null);
    } catch (e) {
      console.warn('[ElectiveSelectionPanel] fetchPreview:', e.message);
    } finally {
      setIsPreviewLoading(false);
    }
  }, [cycleId]);

  useEffect(() => {
    fetchConfig();
    fetchPreview();
  }, [fetchConfig, fetchPreview]);

  // ── Save Configuration ──────────────────────────────────────────────────
  const handleSaveConfig = async (closeSettings = null) => {
    if (!cycleId) return;
    setIsSavingConfig(true);
    try {
      const studentList = studentIdsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        target_mode: targetMode,
        target_batches: selectedBatches,
        target_terms: selectedTerms,
        target_students: studentList,
        opens_at: kolkataDateTimeToIso(opensAt),
        closes_at: kolkataDateTimeToIso(closesAt),
        maximum_elective_count: maxElectives !== '' ? Number(maxElectives) : null,
        credit_range_policies: creditRangePolicies,
      };

      await electivesService.saveSelectionConfig(cycleId, payload);
      await fetchConfig();
      await fetchPreview();
      setLastSavedTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setCreditRuleSaveTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      if (closeSettings === 'TIME') timeSettingsDisclosure.onClose();
      if (closeSettings === 'CREDIT') creditRangesDisclosure.onClose();
      toast({
        title: 'Selection configuration saved',
        status: 'success',
        duration: 3000,
      });
      onDataMutated?.();
    } catch (e) {
      notifyPlanningError(toast, e, 'Failed to save configuration');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const openTimeSettings = async () => {
    if (!(await fetchConfig())) return;
    timeSettingsDisclosure.onOpen();
  };

  const openCreditRanges = async () => {
    if (!(await fetchConfig())) return;
    setIsCreditScopeLoading(true);
    try {
      const response = await electivesService.getCreditScopes(cycleId, { kind: 'MAJOR_MINOR' });
      setMajorMinorScopes(response.data || []);
    } catch (error) {
      notifyPlanningError(toast, error, 'Could not load interdisciplinary credit scopes');
    } finally {
      setIsCreditScopeLoading(false);
      creditRangesDisclosure.onOpen();
    }
  };

  const searchCreditStudents = async () => {
    if (!cycleId || studentScopeSearch.trim().length < 2) {
      setStudentScopeResults([]);
      return;
    }
    setIsCreditScopeLoading(true);
    try {
      const response = await electivesService.getCreditScopes(cycleId, {
        kind: 'STUDENT',
        search: studentScopeSearch.trim(),
      });
      setStudentScopeResults(response.data || []);
    } catch (error) {
      notifyPlanningError(toast, error, 'Could not search students for a credit override');
    } finally {
      setIsCreditScopeLoading(false);
    }
  };

  const applyStudentCreditRange = () => {
    if (!selectedCreditStudent) return;
    setCreditRangePolicies(previous => ({
      ...previous,
      students: {
        ...previous.students,
        [selectedCreditStudent]: {
          minimum_credits: Number(creditRangeMinInput),
          maximum_credits: Number(creditRangeMaxInput),
        },
      },
    }));
  };

  const applyMajorMinorCreditRange = () => {
    if (!selectedMajorMinor) return;
    const [major, minor] = selectedMajorMinor.split('\u0000');
    setCreditRangePolicies(previous => {
      const updated = previous.major_minor.filter(rule =>
        !(rule.major === major && rule.minor === minor)
      );
      updated.push({
        major,
        minor,
        minimum_credits: Number(creditRangeMinInput),
        maximum_credits: Number(creditRangeMaxInput),
      });
      return { ...previous, major_minor: updated };
    });
  };

  // ── Publish / Pause / Resume / Close ────────────────────────────────────
  const handleWindowAction = async (action) => {
    if (!cycleId) return;
    setIsWindowActionBusy(true);
    try {
      if (action === 'publish') await electivesService.publishSelectionWindow(cycleId);
      else if (action === 'pause') await electivesService.pauseSelectionWindow(cycleId);
      else if (action === 'resume') await electivesService.resumeSelectionWindow(cycleId);
      else if (action === 'close') await electivesService.closeSelectionWindow(cycleId);

      toast({
        title: `Selection window ${action}ed successfully`,
        status: 'success',
        duration: 3000,
      });
      fetchConfig();
      fetchPreview();
      onDataMutated?.();
    } catch (e) {
      notifyPlanningError(toast, e, `Failed to ${action} selection window`);
    } finally {
      setIsWindowActionBusy(false);
    }
  };

  // ── 2. Fetch Courses ────────────────────────────────────────────────────
  const coursesQueryParams = useMemo(
    () => ({
      page: coursesPage,
      limit: PAGE_SIZE,
      batch: batchFilter,
      department: departmentFilter,
      decision: decisionFilter,
      minEnrolment,
    }),
    [coursesPage, batchFilter, departmentFilter, decisionFilter, minEnrolment]
  );

  const fetchCourses = useCallback(async () => {
    if (!cycleId) return;
    setIsCoursesLoading(true);
    try {
      const res = await electivesService.getCourses(cycleId, coursesQueryParams);
      setCoursesData(res.data || { data: [], total: 0, page: 1, pages: 1 });
    } catch (e) {
      console.warn('[ElectiveSelectionPanel] fetchCourses:', e.message);
    } finally {
      setIsCoursesLoading(false);
    }
  }, [cycleId, coursesQueryParams]);

  // ── 3. Fetch Needs Reselect ─────────────────────────────────────────────
  const fetchNeedsReselect = useCallback(async () => {
    if (!cycleId) return;
    setIsReselectLoading(true);
    try {
      const res = await electivesService.getNeedsReselect(cycleId);
      setNeedsReselect(res.data || []);
    } catch (e) {
      console.warn('[ElectiveSelectionPanel] fetchNeedsReselect:', e.message);
    } finally {
      setIsReselectLoading(false);
    }
  }, [cycleId]);

  // ── 4. Fetch Credit Shortfall ───────────────────────────────────────────
  const fetchCreditShortfall = useCallback(async () => {
    if (!cycleId) return;
    setIsShortfallLoading(true);
    try {
      const res = await electivesService.getCreditShortfall(cycleId, {});
      setCreditShortfall(res.data || []);
    } catch (e) {
      console.warn('[ElectiveSelectionPanel] fetchCreditShortfall:', e.message);
    } finally {
      setIsShortfallLoading(false);
    }
  }, [cycleId]);

  useEffect(() => {
    fetchCourses();
    fetchNeedsReselect();
    fetchCreditShortfall();
  }, [fetchCourses, fetchNeedsReselect, fetchCreditShortfall]);

  // ── Course Drop / Reactivate Actions ─────────────────────────────────────
  const promptDropOrReactivate = (row, action) => {
    setPendingCourseAction({ row, action });
    setPendingReasonCode('FACULTY_DISCUSSION');
    dropDialog.onOpen();
  };

  const confirmCourseDecision = async (reason) => {
    if (!cycleId || !pendingCourseAction) return;
    const { row, action } = pendingCourseAction;
    setIsActionLoading(true);
    try {
      await reviewService.setDecisions(cycleId, {
        rows: [
          {
            batch: row.batch,
            semester_norm: row.semester_norm,
            course_code: row.course_code,
          },
        ],
        decision: action === 'DROP' ? 'DROPPED' : 'ACTIVE',
        reason_code: pendingReasonCode,
        reason: reason || 'Updated from Student Elective Selection',
      });

      toast({
        title: `Course ${row.course_code} marked ${action === 'DROP' ? 'DROPPED' : 'ACTIVE'}`,
        description: action === 'DROP' ? 'Affected student selections have been invalidated and moved to re-selection queue.' : undefined,
        status: 'success',
        duration: 4000,
      });

      dropDialog.onClose();
      setPendingCourseAction(null);
      fetchCourses();
      fetchNeedsReselect();
      fetchPreview();
      onDataMutated?.();
    } catch (e) {
      notifyPlanningError(toast, e, `Failed to update decision for ${row.course_code}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // ── Student lookup ───────────────────────────────────────────────────────
  const handleStudentSearch = async () => {
    if (!cycleId || !studentSearch.trim()) return;
    setIsStudentLoading(true);
    try {
      const res = await electivesService.getStudentElectives(cycleId, studentSearch.trim());
      setStudentData(res.data || null);
    } catch (e) {
      notifyPlanningError(toast, e, 'Student lookup failed');
    } finally {
      setIsStudentLoading(false);
    }
  };

  // ── Force Allocate Handler ───────────────────────────────────────────────
  const handleForceAllocate = async (payload) => {
    setIsForcing(true);
    try {
      const res = await electivesService.forceAllocate(cycleId, payload);
      toast({
        title: 'Force allocation completed',
        description: `${res.data.forced} student(s) forced`,
        status: 'success',
        duration: 4000,
      });
      forceDrawer.onClose();
      fetchCourses();
      fetchNeedsReselect();
      fetchPreview();
      onDataMutated?.();
    } catch (e) {
      notifyPlanningError(toast, e, 'Force allocation failed');
    } finally {
      setIsForcing(false);
    }
  };

  // Status badge colors
  const windowStatus = configData?.config?.status || 'DRAFT';
  const statusColorMap = {
    DRAFT: 'gray',
    PUBLISHED: 'blue',
    OPEN: 'green',
    PAUSED: 'yellow',
    CLOSED: 'red',
  };

  return (
    <Box p={0}>
      <VStack align="stretch" spacing={4}>
        {/* Read-Only Context Header */}
        <Box bg="white" p={4} border="1px solid" borderColor="gray.200" borderRadius="md" shadow="xs">
          <Flex justify="space-between" align="center" wrap="wrap" gap={3}>
            <HStack spacing={4} wrap="wrap">
              <Box>
                <Text fontSize="xs" color="gray.500" fontWeight="bold">PLANNING CYCLE</Text>
                <Text fontSize="sm" fontWeight="semibold" color="gray.800">
                  {cycle?.academic_year || 'Current Cycle'} (ID: {cycleId})
                </Text>
              </Box>
              <Divider orientation="vertical" h="30px" />
              <Box>
                <Text fontSize="xs" color="gray.500" fontWeight="bold">CYCLE STATUS</Text>
                <Badge colorScheme="purple">{cycle?.status || 'DRAFT'}</Badge>
              </Box>
              <Divider orientation="vertical" h="30px" />
              <Box>
                <Text fontSize="xs" color="gray.500" fontWeight="bold">SELECTION WINDOW</Text>
                <Badge colorScheme={statusColorMap[windowStatus] || 'gray'} fontSize="0.8rem">
                  {windowStatus}
                </Badge>
              </Box>
              <Divider orientation="vertical" h="30px" />
              <Box>
                <Text fontSize="xs" color="gray.500" fontWeight="bold">CONFIGURED BATCHES</Text>
                <Text fontSize="sm" fontWeight="semibold" color="gray.800">
                  {scopeBatches.length} batch{scopeBatches.length === 1 ? '' : 'es'} in scope
                </Text>
              </Box>
            </HStack>

            <HStack spacing={2}>
              <Button size="sm" variant="outline" onClick={openTimeSettings}>
                Time Settings
              </Button>
              <Button size="sm" variant="outline" onClick={openCreditRanges}>
                Credit Ranges
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<ArrowPathIcon className="h-4 w-4" />}
                onClick={() => {
                  fetchConfig();
                  fetchPreview();
                  fetchCourses();
                  fetchNeedsReselect();
                  fetchCreditShortfall();
                }}
              >
                Refresh
              </Button>
              <Button
                size="sm"
                colorScheme="blue"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                onClick={forceDrawer.onOpen}
              >
                Force Allocate
              </Button>
            </HStack>
          </Flex>
        </Box>

        {/* Subpanel Secondary Tabs */}
        <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="md" shadow="xs">
          <Tabs index={activeTab} onChange={setActiveTab} colorScheme="blue" isLazy>
            <TabList px={4} pt={2} borderBottomWidth="1px">
              <Tab fontWeight="medium" fontSize="sm">Window & Audience</Tab>
              <Tab fontWeight="medium" fontSize="sm">
                Courses / Tags{' '}
                {coursesData.total > 0 && (
                  <Badge ml={1.5} colorScheme="gray" borderRadius="full">
                    {coursesData.total}
                  </Badge>
                )}
              </Tab>
              <Tab fontWeight="medium" fontSize="sm">Student Status</Tab>
              <Tab fontWeight="medium" fontSize="sm">
                Needs Re-selection{' '}
                {needsReselect.length > 0 && (
                  <Badge ml={1.5} colorScheme="red" borderRadius="full">
                    {needsReselect.length}
                  </Badge>
                )}
              </Tab>
              <Tab fontWeight="medium" fontSize="sm">
                Credit Range Exceptions{' '}
                {creditShortfall.length > 0 && (
                  <Badge ml={1.5} colorScheme="orange" borderRadius="full">
                    {creditShortfall.length}
                  </Badge>
                )}
              </Tab>
            </TabList>

            <TabPanels p={4}>
              {/* ── TAB 1: Window & Audience ──────────────────────────────── */}
              <TabPanel p={0}>
                <VStack align="stretch" spacing={5}>
                  {/* Preflight Summary Cards */}
                  <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4}>
                    <Box p={3} bg="gray.50" borderRadius="md" border="1px solid" borderColor="gray.200">
                      <Text fontSize="xs" color="gray.500" fontWeight="bold">TARGETED STUDENTS</Text>
                      <Text fontSize="xl" fontWeight="bold" color="blue.700">
                        {preview?.totalStudentsTargeted ?? '—'}
                      </Text>
                      <Text fontSize="xs" color="gray.500">
                        {preview?.studentsWithEligibleOptions ?? 0} with options
                      </Text>
                    </Box>
                    <Box p={3} bg="gray.50" borderRadius="md" border="1px solid" borderColor="gray.200">
                      <Text fontSize="xs" color="gray.500" fontWeight="bold">SELECTIONS COMMITTED</Text>
                      <Text fontSize="xl" fontWeight="bold" color="green.700">
                        {preview?.studentsSelected ?? '—'}
                      </Text>
                      <Text fontSize="xs" color="gray.500">
                        Students holding choices
                      </Text>
                    </Box>
                    <Box p={3} bg="gray.50" borderRadius="md" border="1px solid" borderColor="gray.200">
                      <Text fontSize="xs" color="gray.500" fontWeight="bold">ACTIVE COURSES</Text>
                      <Text fontSize="xl" fontWeight="bold" color="purple.700">
                        {preview?.activeCourses ?? '—'}
                      </Text>
                      <Text fontSize="xs" color="gray.500">
                        {preview?.droppedCourses ?? 0} dropped
                      </Text>
                    </Box>
                    <Box p={3} bg="gray.50" borderRadius="md" border="1px solid" borderColor="gray.200">
                      <Text fontSize="xs" color="gray.500" fontWeight="bold">TOTAL ELECTIVES</Text>
                      <Text fontSize="xl" fontWeight="bold" color="gray.700">
                        {preview?.totalElectiveCourses ?? '—'}
                      </Text>
                      <Text fontSize="xs" color={preview?.droppedCourses > 0 ? 'red.600' : 'gray.500'}>
                        {preview?.droppedCourses || 0} dropped
                      </Text>
                    </Box>
                  </SimpleGrid>

                  {/* Window Action Controls */}
                  <Box p={4} bg="blue.50" borderRadius="md" border="1px solid" borderColor="blue.200">
                    <Flex justify="space-between" align="center" wrap="wrap" gap={3}>
                      <Box>
                        <Heading size="xs" color="blue.900">SELECTION WINDOW CONTROLS</Heading>
                        <Text fontSize="xs" color="blue.700">
                          Current status: <strong>{windowStatus}</strong>. Publishing makes electives available on the student portal (/electives).
                        </Text>
                      </Box>
                      <HStack spacing={2}>
                        {(windowStatus === 'DRAFT' || windowStatus === 'CLOSED') && (
                          <Button
                            size="sm"
                            colorScheme="green"
                            leftIcon={<CheckCircleIcon className="h-4 w-4" />}
                            onClick={() => handleWindowAction('publish')}
                            isDisabled={!preview?.readyToPublish || isWindowActionBusy}
                            isLoading={isWindowActionBusy}
                          >
                            {windowStatus === 'CLOSED' ? 'Re-Publish Window' : 'Publish Window'}
                          </Button>
                        )}
                        {(windowStatus === 'PUBLISHED' || windowStatus === 'OPEN') && (
                          <Button
                            size="sm"
                            colorScheme="yellow"
                            leftIcon={<PauseIcon className="h-4 w-4" />}
                            onClick={() => handleWindowAction('pause')}
                            isLoading={isWindowActionBusy}
                          >
                            Pause Window
                          </Button>
                        )}
                        {windowStatus === 'PAUSED' && (
                          <Button
                            size="sm"
                            colorScheme="green"
                            leftIcon={<PlayIcon className="h-4 w-4" />}
                            onClick={() => handleWindowAction('resume')}
                            isLoading={isWindowActionBusy}
                          >
                            Resume Window
                          </Button>
                        )}
                        {windowStatus !== 'CLOSED' && windowStatus !== 'DRAFT' && (
                          <Button
                            size="sm"
                            colorScheme="red"
                            variant="outline"
                            leftIcon={<StopIcon className="h-4 w-4" />}
                            onClick={() => handleWindowAction('close')}
                            isLoading={isWindowActionBusy}
                          >
                            Close Window
                          </Button>
                        )}
                      </HStack>
                    </Flex>
                  </Box>

                  <VStack align="stretch" spacing={4}>
                    <Flex justify="space-between" align="center" wrap="wrap" gap={2}>
                      <Heading size="xs" color="gray.700" textTransform="uppercase">Audience Scope</Heading>
                      {configData?.config?.isSaved ? (
                        <Badge colorScheme="green" fontSize="2xs" px={2} py={0.5} borderRadius="full">
                          ✓ Saved {configData?.config?.updated_at ? `(${new Date(configData.config.updated_at).toLocaleDateString()} ${new Date(configData.config.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : ''}
                        </Badge>
                      ) : (
                        <Badge colorScheme="yellow" fontSize="2xs" px={2} py={0.5} borderRadius="full">
                          Preloaded from Allocation (save to persist)
                        </Badge>
                      )}
                    </Flex>

                    <FormControl maxW="520px">
                      <FormLabel fontSize="xs" fontWeight="bold">Targeting Mode</FormLabel>
                      <Select size="sm" value={targetMode} onChange={(e) => setTargetMode(e.target.value)}>
                        <option value="BATCHES">Selected Batches (preloaded from Cycle scope)</option>
                        <option value="STUDENTS">Specific Student IDs</option>
                        <option value="ALL">All Batch Allocations in Cycle</option>
                      </Select>
                    </FormControl>

                    {targetMode === 'BATCHES' && (
                      <FormControl>
                        <Flex justify="space-between" align="center" mb={2} wrap="wrap" gap={2}>
                          <FormLabel fontSize="xs" fontWeight="bold" mb={0}>
                            Batches and their semesters ({selectedBatches.length} of {scopeBatches.length} selected)
                          </FormLabel>
                          <HStack spacing={3}>
                            <Button size="xs" variant="link" colorScheme="blue" onClick={() => handleBatchesChange(scopeBatches)}>
                              Select all batches
                            </Button>
                            <Button size="xs" variant="link" colorScheme="gray" onClick={() => handleBatchesChange([])}>
                              Clear batches
                            </Button>
                            <Button size="xs" variant="link" colorScheme="blue" onClick={() => setSelectedTerms(alignedTerms)}>
                              Select all terms
                            </Button>
                            <Button size="xs" variant="link" colorScheme="gray" onClick={() => setSelectedTerms([])}>
                              Clear terms
                            </Button>
                          </HStack>
                        </Flex>
                        {scopeBatches.length === 0 ? (
                          <Alert status="info" size="sm" py={2} borderRadius="md">
                            <AlertIcon />
                            <Text fontSize="xs">No batches are configured for this planning cycle.</Text>
                          </Alert>
                        ) : (
                          <Box border="1px solid" borderColor="gray.200" borderRadius="md" overflowX="auto">
                            <Table size="sm" variant="simple">
                              <Thead bg="gray.50">
                                <Tr>
                                  <Th w="260px">Batch</Th>
                                  <Th>Semesters / Terms</Th>
                                </Tr>
                              </Thead>
                              <Tbody>
                                {scopeBatches.map(batch => {
                                  const batchTerms = configData?.batchTerms || {};
                                  const normalizedBatch = (batch || '').replace(/\s+/g, '').toUpperCase();
                                  const terms = batchTerms[batch]
                                    || batchTerms[normalizedBatch]
                                    || [];
                                  const isBatchSelected = selectedBatches.includes(batch);
                                  return (
                                    <Tr key={batch} bg={isBatchSelected ? 'white' : 'gray.50'}>
                                      <Td>
                                        <HStack justify="space-between">
                                          <Checkbox
                                            isChecked={isBatchSelected}
                                            onChange={event => {
                                              const next = event.target.checked
                                                ? [...selectedBatches, batch]
                                                : selectedBatches.filter(value => value !== batch);
                                              handleBatchesChange(next);
                                            }}
                                          >
                                            <Text fontSize="sm" fontWeight="semibold">{batch}</Text>
                                          </Checkbox>
                                          <Button
                                            size="xs"
                                            variant="ghost"
                                            onClick={() => handleBatchesChange([batch])}
                                            title={`Select only ${batch}`}
                                          >
                                            Only
                                          </Button>
                                        </HStack>
                                      </Td>
                                      <Td>
                                        {terms.length === 0 ? (
                                          <Text fontSize="xs" color="gray.500">No allocated semesters</Text>
                                        ) : (
                                          <Wrap spacing={2}>
                                            {terms.map(term => (
                                              <WrapItem key={`${batch}-${term}`}>
                                                <Checkbox
                                                  size="sm"
                                                  isChecked={selectedTerms.includes(term)}
                                                  isDisabled={!isBatchSelected}
                                                  onChange={event => {
                                                    setSelectedTerms(previous => event.target.checked
                                                      ? [...new Set([...previous, term])]
                                                      : previous.filter(value => value !== term));
                                                  }}
                                                >
                                                  <Text fontSize="xs">{term}</Text>
                                                </Checkbox>
                                              </WrapItem>
                                            ))}
                                          </Wrap>
                                        )}
                                      </Td>
                                    </Tr>
                                  );
                                })}
                              </Tbody>
                            </Table>
                          </Box>
                        )}
                        <FormHelperText fontSize="xs">
                          Terms with the same label across batches share one selection. Only checked batches and terms are included.
                        </FormHelperText>
                      </FormControl>
                    )}

                    {targetMode === 'STUDENTS' && (
                      <FormControl maxW="700px">
                        <FormLabel fontSize="xs" fontWeight="bold">Specific Student IDs (comma-separated)</FormLabel>
                        <Input
                          size="sm"
                          value={studentIdsInput}
                          onChange={(e) => setStudentIdsInput(e.target.value)}
                          placeholder="e.g. 10001, 10002, 10003"
                        />
                        <FormHelperText fontSize="xs">
                          Enter canonical student IDs belonging to this planning cycle.
                        </FormHelperText>
                      </FormControl>
                    )}

                    <FormControl maxW="360px">
                      <FormLabel fontSize="xs" fontWeight="bold">Maximum Electives per Student (optional)</FormLabel>
                      <Input
                        size="sm"
                        type="number"
                        value={maxElectives}
                        onChange={(e) => setMaxElectives(e.target.value)}
                        placeholder="Leave blank for unconstrained"
                      />
                    </FormControl>
                  </VStack>

                  <HStack spacing={3} pt={2} align="center">
                    <Button
                      size="sm"
                      colorScheme="blue"
                      onClick={handleSaveConfig}
                      isLoading={isSavingConfig}
                    >
                      Save Audience Settings
                    </Button>
                    {lastSavedTime && (
                      <Text fontSize="xs" color="green.600" fontWeight="semibold">
                        ✓ Saved at {lastSavedTime}
                      </Text>
                    )}
                  </HStack>
                </VStack>
              </TabPanel>

              {/* ── TAB 2: Courses / Tags ─────────────────────────────────── */}
              <TabPanel p={0}>
                <VStack align="stretch" spacing={3}>
                  {/* Filters */}
                  <Flex justify="space-between" align="center" wrap="wrap" gap={2}>
                    <HStack spacing={2} wrap="wrap">
                      <Select
                        size="xs"
                        w="130px"
                        placeholder="All Batches"
                        value={batchFilter}
                        onChange={(e) => { setBatchFilter(e.target.value); setCoursesPage(1); }}
                      >
                        {scopeBatches.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </Select>
                      <Select
                        size="xs"
                        w="130px"
                        placeholder="All Decisions"
                        value={decisionFilter}
                        onChange={(e) => { setDecisionFilter(e.target.value); setCoursesPage(1); }}
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="DROPPED">Dropped</option>
                      </Select>
                    </HStack>
                    <Text fontSize="xs" color="gray.500">
                      Showing {coursesData.data?.length || 0} of {coursesData.total || 0} elective courses
                    </Text>
                  </Flex>

                  {/* Course Table */}
                  <Box border="1px solid" borderColor="gray.200" borderRadius="md" overflowX="auto">
                    <Table size="sm" variant="simple">
                      <Thead bg="gray.50">
                        <Tr>
                          <Th>Batch / Term</Th>
                          <Th>Code</Th>
                          <Th>Title</Th>
                          <Th>Credits</Th>
                          <Th>Department</Th>
                          <Th isNumeric>Headcount</Th>
                          <Th isNumeric>Eligible</Th>
                          <Th isNumeric>Selected</Th>
                          <Th isNumeric>Forced</Th>
                          <Th>Decision</Th>
                          <Th>Action</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {isCoursesLoading ? (
                          <Tr>
                            <Td colSpan={11} textAlign="center" py={6}>
                              <Spinner size="sm" mr={2} /> Loading courses...
                            </Td>
                          </Tr>
                        ) : coursesData.data?.length === 0 ? (
                          <Tr>
                            <Td colSpan={11} textAlign="center" py={6} color="gray.500">
                              No elective courses found for current filters.
                            </Td>
                          </Tr>
                        ) : (
                          coursesData.data.map((c, i) => (
                            <Tr key={`${c.batch}_${c.semester_norm}_${c.course_code}_${i}`}>
                              <Td fontSize="xs">{c.batch} / {c.semester_norm}</Td>
                              <Td fontSize="xs" fontWeight="bold">{c.course_code}</Td>
                              <Td fontSize="xs">{c.course_title}</Td>
                              <Td fontSize="xs">{c.credits}</Td>
                              <Td fontSize="xs">{c.department || c.area || '—'}</Td>
                              <Td fontSize="xs" isNumeric>{c.headcount || 0}</Td>
                              <Td fontSize="xs" isNumeric>{c.eligible || 0}</Td>
                              <Td fontSize="xs" isNumeric fontWeight="semibold" color="green.600">{c.selected || 0}</Td>
                              <Td fontSize="xs" isNumeric color="blue.600">{c.forced || 0}</Td>
                              <Td fontSize="xs">
                                <Badge colorScheme={c.decision === 'DROPPED' ? 'red' : 'green'}>
                                  {c.decision || 'ACTIVE'}
                                </Badge>
                              </Td>
                              <Td fontSize="xs">
                                {c.decision === 'DROPPED' ? (
                                  <Button
                                    size="xs"
                                    colorScheme="green"
                                    variant="outline"
                                    onClick={() => promptDropOrReactivate(c, 'REACTIVATE')}
                                  >
                                    Reactivate
                                  </Button>
                                ) : (
                                  <Button
                                    size="xs"
                                    colorScheme="red"
                                    variant="outline"
                                    onClick={() => promptDropOrReactivate(c, 'DROP')}
                                  >
                                    Drop
                                  </Button>
                                )}
                              </Td>
                            </Tr>
                          ))
                        )}
                      </Tbody>
                    </Table>
                  </Box>
                </VStack>
              </TabPanel>

              {/* ── TAB 3: Student Status ─────────────────────────────────── */}
              <TabPanel p={0}>
                <VStack align="stretch" spacing={3}>
                  <HStack spacing={2} maxW="400px">
                    <Input
                      size="sm"
                      placeholder="Enter Student ID (e.g. 100123)"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleStudentSearch()}
                    />
                    <Button
                      size="sm"
                      colorScheme="blue"
                      onClick={handleStudentSearch}
                      isLoading={isStudentLoading}
                    >
                      Search
                    </Button>
                  </HStack>

                  {studentData ? (
                    <Box p={4} border="1px solid" borderColor="gray.200" borderRadius="md">
                      <Heading size="xs" color="gray.700" mb={3}>
                        Allocations for {studentData.student?.name || studentSearch} (ID: {studentSearch})
                      </Heading>
                      <Table size="sm" variant="simple">
                        <Thead bg="gray.50">
                          <Tr>
                            <Th>Code</Th>
                            <Th>Title</Th>
                            <Th>Credits</Th>
                            <Th>Class</Th>
                            <Th>Status</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {(studentData.electives || []).map((el, idx) => (
                            <Tr key={idx}>
                              <Td fontSize="xs" fontWeight="bold">{el.course_code}</Td>
                              <Td fontSize="xs">{el.course_title}</Td>
                              <Td fontSize="xs">{el.credits}</Td>
                              <Td fontSize="xs"><Badge>{el.alloc_class}</Badge></Td>
                              <Td fontSize="xs"><StatusChip status={el.status} size="sm" /></Td>
                            </Tr>
                          ))}
                        </Tbody>
                      </Table>
                    </Box>
                  ) : (
                    <Text fontSize="xs" color="gray.500" py={4}>
                      Search by Student ID to inspect their verified profile, core courses, and elective choices.
                    </Text>
                  )}
                </VStack>
              </TabPanel>

              {/* ── TAB 4: Needs Re-selection ─────────────────────────────── */}
              <TabPanel p={0}>
                <VStack align="stretch" spacing={3}>
                  <Alert status="info" size="sm" borderRadius="md">
                    <AlertIcon />
                    <Box fontSize="xs">
                      <AlertTitle>Students with Selections in Dropped Courses</AlertTitle>
                      <AlertDescription>
                        When an elective course is dropped, affected student selections are automatically invalidated and placed in this queue.
                      </AlertDescription>
                    </Box>
                  </Alert>

                  <Box border="1px solid" borderColor="gray.200" borderRadius="md" overflowX="auto">
                    <Table size="sm" variant="simple">
                      <Thead bg="gray.50">
                        <Tr>
                          <Th>Student ID</Th>
                          <Th>Name</Th>
                          <Th>Batch</Th>
                          <Th>Dropped Course</Th>
                          <Th>Course Title</Th>
                          <Th>Action</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {isReselectLoading ? (
                          <Tr>
                            <Td colSpan={6} textAlign="center" py={6}>
                              <Spinner size="sm" mr={2} /> Loading re-selection queue...
                            </Td>
                          </Tr>
                        ) : needsReselect.length === 0 ? (
                          <Tr>
                            <Td colSpan={6} textAlign="center" py={6} color="green.600" fontWeight="medium">
                              ✓ No students currently require re-selection.
                            </Td>
                          </Tr>
                        ) : (
                          needsReselect.map((r, idx) => (
                            <Tr key={idx}>
                              <Td fontSize="xs" fontWeight="bold">{r.student_id}</Td>
                              <Td fontSize="xs">{r.student_name || '—'}</Td>
                              <Td fontSize="xs">{r.batch}</Td>
                              <Td fontSize="xs" color="red.600" fontWeight="bold">{r.course_code}</Td>
                              <Td fontSize="xs">{r.course_title}</Td>
                              <Td fontSize="xs">
                                <Button
                                  size="xs"
                                  colorScheme="blue"
                                  variant="outline"
                                  onClick={() => {
                                    setStudentSearch(r.student_id);
                                    setActiveTab(2); // Jump to Student Status tab
                                    handleStudentSearch();
                                  }}
                                >
                                  Inspect
                                </Button>
                              </Td>
                            </Tr>
                          ))
                        )}
                      </Tbody>
                    </Table>
                  </Box>
                </VStack>
              </TabPanel>

              {/* ── TAB 5: Credit Shortfall ───────────────────────────────── */}
              <TabPanel p={0}>
                <VStack align="stretch" spacing={3}>
                  <Alert status="warning" size="sm" borderRadius="md">
                    <AlertIcon />
                    <Box fontSize="xs">
                      <AlertTitle>Credit Range Exceptions</AlertTitle>
                      <AlertDescription>
                        Students whose per-semester projected total (core + selected electives) is below the minimum or above the maximum configured range.
                      </AlertDescription>
                    </Box>
                  </Alert>

                  <Box border="1px solid" borderColor="gray.200" borderRadius="md" overflowX="auto">
                    <Table size="sm" variant="simple">
                      <Thead bg="gray.50">
                        <Tr>
                          <Th>Student ID</Th>
                          <Th>Name</Th>
                          <Th>Batch</Th>
                          <Th isNumeric>Core Credits</Th>
                          <Th isNumeric>Elective Credits</Th>
                          <Th isNumeric>Total</Th>
                          <Th isNumeric>Range</Th>
                          <Th isNumeric>Outside By</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {isShortfallLoading ? (
                          <Tr>
                            <Td colSpan={8} textAlign="center" py={6}>
                              <Spinner size="sm" mr={2} /> Loading credit shortfall...
                            </Td>
                          </Tr>
                        ) : creditShortfall.length === 0 ? (
                          <Tr>
                            <Td colSpan={8} textAlign="center" py={6} color="green.600" fontWeight="medium">
                              ✓ All students are within their configured per-semester credit range.
                            </Td>
                          </Tr>
                        ) : (
                          creditShortfall.map((s, idx) => (
                            <Tr key={idx}>
                              <Td fontSize="xs" fontWeight="bold">{s.student_id}</Td>
                              <Td fontSize="xs">{s.student_name || '—'}</Td>
                              <Td fontSize="xs">{s.batch}</Td>
                              <Td fontSize="xs" isNumeric>{s.core_credits || 0}</Td>
                              <Td fontSize="xs" isNumeric>{s.elective_credits || 0}</Td>
                              <Td fontSize="xs" isNumeric fontWeight="bold">{s.total_credits || 0}</Td>
                              <Td fontSize="xs" isNumeric>{s.minimum_target_credits}–{s.maximum_target_credits}</Td>
                              <Td
                                fontSize="xs"
                                isNumeric
                                color={s.overage > 0 ? 'red.600' : 'orange.600'}
                                fontWeight="bold"
                              >
                                {s.overage > 0 ? `+${s.overage}` : `-${s.shortfall}`}
                              </Td>
                            </Tr>
                          ))
                        )}
                      </Tbody>
                    </Table>
                  </Box>
                </VStack>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </Box>
      </VStack>

      {/* Force Allocate Drawer */}
      <ForceAllocateDrawer
        isOpen={forceDrawer.isOpen}
        onClose={forceDrawer.onClose}
        onConfirm={handleForceAllocate}
        cycleId={cycleId}
        scopeBatches={scopeBatches}
        isLoading={isForcing}
      />

      <Modal isOpen={timeSettingsDisclosure.isOpen} onClose={timeSettingsDisclosure.onClose} size="md">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Selection Window Time</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack align="stretch" spacing={4}>
              <Text fontSize="sm" color="gray.600">
                Edit the saved opening and closing times for this selection window.
              </Text>
              <FormControl>
                <FormLabel fontSize="sm">Opens At (Asia/Kolkata)</FormLabel>
                <Input
                  type="datetime-local"
                  value={opensAt}
                  onChange={event => setOpensAt(event.target.value)}
                />
              </FormControl>
              <FormControl>
                <FormLabel fontSize="sm">Closes At (Asia/Kolkata)</FormLabel>
                <Input
                  type="datetime-local"
                  value={closesAt}
                  onChange={event => setClosesAt(event.target.value)}
                />
              </FormControl>
              {configData?.config?.updated_at && (
                <Text fontSize="xs" color="gray.500">
                  Last saved {new Date(configData.config.updated_at).toLocaleString()}
                </Text>
              )}
            </VStack>
          </ModalBody>
          <ModalFooter gap={2}>
            <Button variant="ghost" onClick={timeSettingsDisclosure.onClose}>Cancel</Button>
            <Button colorScheme="blue" onClick={() => handleSaveConfig('TIME')} isLoading={isSavingConfig}>
              Save Time Settings
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <Modal
        isOpen={creditRangesDisclosure.isOpen}
        onClose={creditRangesDisclosure.onClose}
        size="5xl"
        scrollBehavior="inside"
      >
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Semester Credit Ranges</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack align="stretch" spacing={4}>
              <Alert status="info" borderRadius="md">
                <AlertIcon />
                <Text fontSize="sm">
                  Each semester’s range applies to core credits plus selected elective credits. Overrides resolve in this order:
                  student, exact Major + Minor combination, batch, then the default range of 18–21.
                </Text>
              </Alert>
              <Tabs colorScheme="blue" isLazy>
                <TabList>
                  <Tab>Batch ranges</Tab>
                  <Tab>Interdisciplinary combinations</Tab>
                  <Tab>Student overrides</Tab>
                </TabList>
                <TabPanels>
                  <TabPanel px={0}>
                    <Text fontSize="sm" color="gray.600" mb={3}>
                      Set a minimum and maximum total for every batch. The values apply independently to each semester.
                    </Text>
                    <Box border="1px solid" borderColor="gray.200" borderRadius="md" overflowX="auto">
                      <Table size="sm">
                        <Thead bg="gray.50">
                          <Tr>
                            <Th>Batch</Th>
                            <Th isNumeric>Minimum total credits</Th>
                            <Th isNumeric>Maximum total credits</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {scopeBatches.map(batch => {
                            const range = creditRangePolicies.batches[batch] || creditRangePolicies.default;
                            return (
                              <Tr key={batch}>
                                <Td fontWeight="semibold">{batch}</Td>
                                {['minimum_credits', 'maximum_credits'].map(field => (
                                  <Td key={field} isNumeric>
                                    <Input
                                      size="sm"
                                      type="number"
                                      min="0"
                                      max="999"
                                      step="0.5"
                                      w="110px"
                                      value={range[field]}
                                      aria-label={`${batch} ${field}`}
                                      onChange={event => {
                                        const number = Number(event.target.value);
                                        setCreditRangePolicies(previous => ({
                                          ...previous,
                                          batches: {
                                            ...previous.batches,
                                            [batch]: {
                                              ...(previous.batches[batch] || previous.default),
                                              [field]: Number.isFinite(number) ? number : 0,
                                            },
                                          },
                                        }));
                                      }}
                                    />
                                  </Td>
                                ))}
                              </Tr>
                            );
                          })}
                        </Tbody>
                      </Table>
                    </Box>
                  </TabPanel>

                  <TabPanel px={0}>
                    <Text fontSize="sm" color="gray.600" mb={3}>
                      Configure a range for an exact primary Major + Minor pair. Students without a declared minor continue to use their batch range.
                    </Text>
                    <SimpleGrid columns={{ base: 1, md: 4 }} spacing={3} alignItems="end" mb={4}>
                      <FormControl gridColumn={{ md: 'span 2' }}>
                        <FormLabel fontSize="sm">Major + Minor</FormLabel>
                        <Select
                          value={selectedMajorMinor}
                          onChange={event => {
                            const value = event.target.value;
                            setSelectedMajorMinor(value);
                            const scope = majorMinorScopes[Number(value)];
                            const rule = creditRangePolicies.major_minor.find(item =>
                              item.major === scope?.major && item.minor === scope?.minor
                            );
                            setCreditRangeMinInput(String(rule?.minimum_credits ?? creditRangePolicies.default.minimum_credits));
                            setCreditRangeMaxInput(String(rule?.maximum_credits ?? creditRangePolicies.default.maximum_credits));
                          }}
                          placeholder={isCreditScopeLoading ? 'Loading combinations...' : 'Select a combination'}
                        >
                          {majorMinorScopes.map((scope, index) => (
                            <option key={`${scope.major}||${scope.minor}`} value={String(index)}>
                              {scope.major} + {scope.minor} ({scope.student_count} students)
                            </option>
                          ))}
                        </Select>
                      </FormControl>
                      <FormControl>
                        <FormLabel fontSize="sm">Minimum</FormLabel>
                        <Input type="number" min="0" max="999" step="0.5" value={creditRangeMinInput} onChange={event => setCreditRangeMinInput(event.target.value)} />
                      </FormControl>
                      <FormControl>
                        <FormLabel fontSize="sm">Maximum</FormLabel>
                        <Input type="number" min="0" max="999" step="0.5" value={creditRangeMaxInput} onChange={event => setCreditRangeMaxInput(event.target.value)} />
                      </FormControl>
                    </SimpleGrid>
                    <Button
                      size="sm"
                      colorScheme="blue"
                      mb={4}
                      onClick={applyMajorMinorCreditRange}
                      isDisabled={!selectedMajorMinor}
                    >
                      Add / Update Combination
                    </Button>
                    <Table size="sm">
                      <Thead bg="gray.50">
                        <Tr>
                          <Th>Major + Minor</Th>
                          <Th isNumeric>Minimum</Th>
                          <Th isNumeric>Maximum</Th>
                          <Th />
                        </Tr>
                      </Thead>
                      <Tbody>
                        {creditRangePolicies.major_minor.map(rule => (
                          <Tr key={`${rule.major}||${rule.minor}`}>
                            <Td>{rule.major} + {rule.minor}</Td>
                            <Td isNumeric>{rule.minimum_credits}</Td>
                            <Td isNumeric>{rule.maximum_credits}</Td>
                            <Td isNumeric>
                              <Button
                                size="xs"
                                colorScheme="red"
                                variant="ghost"
                                onClick={() => setCreditRangePolicies(previous => ({
                                  ...previous,
                                  major_minor: previous.major_minor.filter(item =>
                                    !(item.major === rule.major && item.minor === rule.minor)
                                  ),
                                }))}
                              >
                                Remove
                              </Button>
                            </Td>
                          </Tr>
                        ))}
                      </Tbody>
                    </Table>
                  </TabPanel>

                  <TabPanel px={0}>
                    <Text fontSize="sm" color="gray.600" mb={3}>
                      Search a student by ID or name, then assign a range that overrides their batch and Major + Minor settings.
                    </Text>
                    <HStack align="end" spacing={3} mb={4} wrap="wrap">
                      <FormControl maxW="360px">
                        <FormLabel fontSize="sm">Find Student</FormLabel>
                        <Input
                          value={studentScopeSearch}
                          onChange={event => setStudentScopeSearch(event.target.value)}
                          onKeyDown={event => event.key === 'Enter' && searchCreditStudents()}
                          placeholder="Enter at least 2 characters"
                        />
                      </FormControl>
                      <Button onClick={searchCreditStudents} isLoading={isCreditScopeLoading}>
                        Search
                      </Button>
                      <FormControl maxW="360px">
                        <FormLabel fontSize="sm">Student</FormLabel>
                        <Select
                          value={selectedCreditStudent}
                          onChange={event => {
                            const studentId = event.target.value;
                            setSelectedCreditStudent(studentId);
                            const range = creditRangePolicies.students[studentId] || creditRangePolicies.default;
                            setCreditRangeMinInput(String(range.minimum_credits));
                            setCreditRangeMaxInput(String(range.maximum_credits));
                          }}
                          placeholder="Select a student"
                        >
                          {studentScopeResults.map(student => (
                            <option key={student.student_id} value={student.student_id}>
                              {student.student_name} — {student.student_id}
                            </option>
                          ))}
                        </Select>
                      </FormControl>
                    </HStack>
                    <HStack align="end" spacing={3} mb={4}>
                      <FormControl maxW="160px">
                        <FormLabel fontSize="sm">Minimum</FormLabel>
                        <Input type="number" min="0" max="999" step="0.5" value={creditRangeMinInput} onChange={event => setCreditRangeMinInput(event.target.value)} />
                      </FormControl>
                      <FormControl maxW="160px">
                        <FormLabel fontSize="sm">Maximum</FormLabel>
                        <Input type="number" min="0" max="999" step="0.5" value={creditRangeMaxInput} onChange={event => setCreditRangeMaxInput(event.target.value)} />
                      </FormControl>
                      <Button colorScheme="blue" onClick={applyStudentCreditRange} isDisabled={!selectedCreditStudent}>
                        Add / Update Student
                      </Button>
                    </HStack>
                    <Table size="sm">
                      <Thead bg="gray.50">
                        <Tr>
                          <Th>Student ID</Th>
                          <Th isNumeric>Minimum</Th>
                          <Th isNumeric>Maximum</Th>
                          <Th />
                        </Tr>
                      </Thead>
                      <Tbody>
                        {Object.entries(creditRangePolicies.students).map(([studentId, range]) => (
                          <Tr key={studentId}>
                            <Td>{studentId}</Td>
                            <Td isNumeric>{range.minimum_credits}</Td>
                            <Td isNumeric>{range.maximum_credits}</Td>
                            <Td isNumeric>
                              <Button
                                size="xs"
                                colorScheme="red"
                                variant="ghost"
                                onClick={() => setCreditRangePolicies(previous => {
                                  const students = { ...previous.students };
                                  delete students[studentId];
                                  return { ...previous, students };
                                })}
                              >
                                Remove
                              </Button>
                            </Td>
                          </Tr>
                        ))}
                      </Tbody>
                    </Table>
                  </TabPanel>
                </TabPanels>
              </Tabs>
            </VStack>
          </ModalBody>
          <ModalFooter gap={2}>
            {creditRuleSaveTime && (
              <Text fontSize="xs" color="green.600" mr="auto">Saved at {creditRuleSaveTime}</Text>
            )}
            <Button variant="ghost" onClick={creditRangesDisclosure.onClose}>Cancel</Button>
            <Button colorScheme="blue" onClick={() => handleSaveConfig('CREDIT')} isLoading={isSavingConfig}>
              Save Credit Ranges
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Reason Dialog for Course Drop/Reactivation */}
      <ReasonDialog
        isOpen={dropDialog.isOpen}
        onClose={dropDialog.onClose}
        onConfirm={confirmCourseDecision}
        title={pendingCourseAction?.action === 'DROP' ? 'Drop Elective Course' : 'Reactivate Elective Course'}
        description={
          pendingCourseAction?.action === 'DROP'
            ? `Dropping ${pendingCourseAction.row.course_code} (${pendingCourseAction.row.course_title}) will immediately make it unavailable on the student portal and move any students holding it into the Re-selection queue.`
            : `Reactivating ${pendingCourseAction?.row.course_code} (${pendingCourseAction?.row.course_title}) will restore it to ACTIVE status.`
        }
        confirmLabel={pendingCourseAction?.action === 'DROP' ? 'Confirm Drop' : 'Reactivate'}
        confirmColorScheme={pendingCourseAction?.action === 'DROP' ? 'red' : 'green'}
        isLoading={isActionLoading}
      >
        <FormControl mt={2}>
          <FormLabel fontSize="xs" fontWeight="bold">Reason Code</FormLabel>
          <Select
            size="sm"
            value={pendingReasonCode}
            onChange={(e) => setPendingReasonCode(e.target.value)}
          >
            {REASON_CODES.map((rc) => (
              <option key={rc.value} value={rc.value}>{rc.label}</option>
            ))}
          </Select>
        </FormControl>
      </ReasonDialog>
    </Box>
  );
}
export default ElectiveSelectionPanel;
