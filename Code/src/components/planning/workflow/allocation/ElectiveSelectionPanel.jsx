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
  CheckboxGroup,
  Stack,
  FormControl,
  FormLabel,
  FormHelperText,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
  Spinner,
  Tag,
  Wrap,
  WrapItem,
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

  // Form fields for Window & Audience
  const [targetMode, setTargetMode] = useState('BATCHES');
  const [selectedBatches, setSelectedBatches] = useState([]);
  const [selectedTerms, setSelectedTerms] = useState([]);
  const [studentIdsInput, setStudentIdsInput] = useState('');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [maxElectives, setMaxElectives] = useState('');
  const [ugMinCredits, setUgMinCredits] = useState(18);
  const [bdesMinCredits, setBdesMinCredits] = useState(18);
  const [pgMinCredits, setPgMinCredits] = useState(18);
  const [mscMinCredits, setMscMinCredits] = useState(18);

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
    if (!selectedBatches || selectedBatches.length === 0) {
      return [];
    }
    const set = new Set();
    selectedBatches.forEach(b => {
      (bTerms[b] || []).forEach(t => set.add(t));
      const norm = (b || '').replace(/\s+/g, '').toUpperCase();
      (bTerms[norm] || []).forEach(t => set.add(t));
    });
    const all = configData?.availableTerms || [];
    return all.filter(t => set.has(t));
  }, [configData, selectedBatches]);

  const handleBatchesChange = (newBatches) => {
    setSelectedBatches(newBatches);
    const bTerms = configData?.batchTerms || {};
    const set = new Set();
    newBatches.forEach(b => {
      (bTerms[b] || []).forEach(t => set.add(t));
      const norm = (b || '').replace(/\s+/g, '').toUpperCase();
      (bTerms[norm] || []).forEach(t => set.add(t));
    });
    const newMatchingTerms = (configData?.availableTerms || []).filter(t => set.has(t));
    setSelectedTerms(newMatchingTerms);
  };

  // ── 1. Fetch Configuration & Preview ──────────────────────────────────────
  const fetchConfig = useCallback(async () => {
    if (!cycleId) return;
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
      const set = new Set();
      loadedBatches.forEach(b => {
        (bTerms[b] || []).forEach(t => set.add(t));
        const norm = (b || '').replace(/\s+/g, '').toUpperCase();
        (bTerms[norm] || []).forEach(t => set.add(t));
      });
      const matchingTerms = (data.availableTerms || []).filter(t => set.has(t));

      const validSavedTerms = (cfg.target_terms && cfg.target_terms.length > 0)
        ? cfg.target_terms.filter(t => matchingTerms.includes(t))
        : [];
      setSelectedTerms(validSavedTerms.length > 0 ? validSavedTerms : (matchingTerms.length > 0 ? matchingTerms : (data.availableTerms || [])));

      if (cfg.updated_at) {
        setLastSavedTime(new Date(cfg.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      }

      setStudentIdsInput((cfg.target_students || []).join(', '));
      setOpensAt(cfg.opens_at ? cfg.opens_at.slice(0, 16) : '');
      setClosesAt(cfg.closes_at ? cfg.closes_at.slice(0, 16) : '');
      setMaxElectives(cfg.maximum_elective_count ?? '');

      const policies = cfg.policy_by_program_level || {};
      setUgMinCredits(policies.UG?.minimum_target_credits ?? 18);
      setBdesMinCredits(policies.BDES?.minimum_target_credits ?? 18);
      setPgMinCredits(policies.PG?.minimum_target_credits ?? 18);
      setMscMinCredits(policies.MSC?.minimum_target_credits ?? 18);
    } catch (e) {
      console.warn('[ElectiveSelectionPanel] fetchConfig:', e.message);
    } finally {
      setIsConfigLoading(false);
    }
  }, [cycleId]);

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
  const handleSaveConfig = async () => {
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
        opens_at: opensAt ? new Date(opensAt).toISOString() : undefined,
        closes_at: closesAt ? new Date(closesAt).toISOString() : undefined,
        maximum_elective_count: maxElectives !== '' ? Number(maxElectives) : null,
        policy_by_program_level: {
          UG: { minimum_target_credits: Number(ugMinCredits) },
          BDES: { minimum_target_credits: Number(bdesMinCredits) },
          PG: { minimum_target_credits: Number(pgMinCredits) },
          MSC: { minimum_target_credits: Number(mscMinCredits) },
        },
      };

      await electivesService.saveSelectionConfig(cycleId, payload);
      setLastSavedTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      toast({
        title: 'Selection configuration saved',
        status: 'success',
        duration: 3000,
      });
      fetchConfig();
      fetchPreview();
      onDataMutated?.();
    } catch (e) {
      notifyPlanningError(toast, e, 'Failed to save configuration');
    } finally {
      setIsSavingConfig(false);
    }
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
                <HStack spacing={1}>
                  {scopeBatches.map((b) => (
                    <Tag key={b} size="sm" colorScheme="blue" variant="subtle">
                      {b}
                    </Tag>
                  ))}
                </HStack>
              </Box>
            </HStack>

            <HStack spacing={2}>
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
                Credit Shortfall{' '}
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

                  {/* Audience & Rule Form */}
                  <SimpleGrid columns={{ base: 1, md: 2 }} spacing={6}>
                    <VStack align="stretch" spacing={4}>
                      <Flex justify="space-between" align="center" wrap="wrap" gap={2}>
                        <Heading size="xs" color="gray.700" textTransform="uppercase">Audience Scope</Heading>
                        {configData?.config?.isSaved ? (
                          <Badge colorScheme="green" fontSize="2xs" px={2} py={0.5} borderRadius="full">
                            ✓ Saved Configuration {configData?.config?.updated_at ? `(${new Date(configData.config.updated_at).toLocaleDateString()} ${new Date(configData.config.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : ''}
                          </Badge>
                        ) : (
                          <Badge colorScheme="yellow" fontSize="2xs" px={2} py={0.5} borderRadius="full">
                            Preloaded from Allocation (Click Save to Persist)
                          </Badge>
                        )}
                      </Flex>

                      <FormControl>
                        <FormLabel fontSize="xs" fontWeight="bold">Targeting Mode</FormLabel>
                        <Select
                          size="sm"
                          value={targetMode}
                          onChange={(e) => setTargetMode(e.target.value)}
                        >
                          <option value="BATCHES">Selected Batches (preloaded from Cycle scope)</option>
                          <option value="STUDENTS">Specific Student IDs</option>
                          <option value="ALL">All Cohort Allocations in Cycle</option>
                        </Select>
                      </FormControl>

                      {targetMode === 'BATCHES' && (
                        <FormControl>
                          <Flex justify="space-between" align="center" mb={1} wrap="wrap" gap={1}>
                            <FormLabel fontSize="xs" fontWeight="bold" mb={0}>
                              Target Batches ({selectedBatches.length} of {scopeBatches.length} selected)
                            </FormLabel>
                            <HStack spacing={2}>
                              <Button
                                size="xs"
                                variant="link"
                                colorScheme="blue"
                                onClick={() => handleBatchesChange(scopeBatches)}
                              >
                                Select All Batches
                              </Button>
                              <Button
                                size="xs"
                                variant="link"
                                colorScheme="gray"
                                onClick={() => handleBatchesChange([])}
                              >
                                Clear Batches
                              </Button>
                            </HStack>
                          </Flex>
                          <CheckboxGroup
                            value={selectedBatches}
                            onChange={handleBatchesChange}
                          >
                            <Stack spacing={2} direction="row" wrap="wrap">
                              {scopeBatches.map((b) => (
                                <HStack
                                  key={b}
                                  spacing={1.5}
                                  bg={selectedBatches.includes(b) ? 'blue.50' : 'gray.50'}
                                  px={2}
                                  py={1}
                                  borderRadius="md"
                                  border="1px solid"
                                  borderColor={selectedBatches.includes(b) ? 'blue.200' : 'gray.200'}
                                >
                                  <Checkbox value={b} size="sm">
                                    <Text fontSize="xs" fontWeight={selectedBatches.includes(b) ? 'semibold' : 'normal'}>
                                      {b}
                                    </Text>
                                  </Checkbox>
                                  <Button
                                    size="2xs"
                                    variant="ghost"
                                    colorScheme="blue"
                                    px={1}
                                    py={0}
                                    h="16px"
                                    fontSize="10px"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleBatchesChange([b]);
                                    }}
                                    title={`Select only ${b} and align its semesters`}
                                  >
                                    only
                                  </Button>
                                </HStack>
                              ))}
                            </Stack>
                          </CheckboxGroup>
                          <FormHelperText fontSize="xs">
                            Tip: Click "only" next to a batch to instantly focus on that cohort and its aligning semesters.
                          </FormHelperText>
                        </FormControl>
                      )}

                      {targetMode === 'STUDENTS' && (
                        <FormControl>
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

                      <FormControl>
                        <Flex justify="space-between" align="center" mb={1} wrap="wrap" gap={1}>
                          <FormLabel fontSize="xs" fontWeight="bold" mb={0}>
                            Target Semesters / Terms ({selectedTerms.length} of {alignedTerms.length} selected)
                          </FormLabel>
                          <HStack spacing={2}>
                            <Button
                              size="xs"
                              variant="link"
                              colorScheme="blue"
                              onClick={() => setSelectedTerms(alignedTerms)}
                              isDisabled={alignedTerms.length === 0}
                            >
                              Select All
                            </Button>
                            <Button
                              size="xs"
                              variant="link"
                              colorScheme="gray"
                              onClick={() => setSelectedTerms([])}
                              isDisabled={alignedTerms.length === 0}
                            >
                              Clear All
                            </Button>
                          </HStack>
                        </Flex>
                        {selectedBatches.length === 0 ? (
                          <Alert status="info" size="sm" py={2} borderRadius="md">
                            <AlertIcon />
                            <Text fontSize="xs">Please select at least one batch above to view and configure aligning semesters.</Text>
                          </Alert>
                        ) : alignedTerms.length === 0 ? (
                          <Alert status="warning" size="sm" py={2} borderRadius="md">
                            <AlertIcon />
                            <Text fontSize="xs">No semesters found in Annexure or Allocation for the selected batches.</Text>
                          </Alert>
                        ) : (
                          <CheckboxGroup
                            value={selectedTerms}
                            onChange={(values) => setSelectedTerms(values)}
                          >
                            <Stack spacing={2} direction="row" wrap="wrap">
                              {alignedTerms.map((t) => {
                                const bTerms = configData?.batchTerms || {};
                                const matchingBatches = selectedBatches.filter(b => {
                                  const terms = bTerms[b] || bTerms[(b || '').replace(/\s+/g, '').toUpperCase()] || [];
                                  return terms.includes(t);
                                });
                                return (
                                  <HStack
                                    key={t}
                                    spacing={1.5}
                                    bg={selectedTerms.includes(t) ? 'teal.50' : 'gray.50'}
                                    px={2}
                                    py={1}
                                    borderRadius="md"
                                    border="1px solid"
                                    borderColor={selectedTerms.includes(t) ? 'teal.200' : 'gray.200'}
                                  >
                                    <Checkbox value={t} size="sm">
                                      <Text fontSize="xs" fontWeight={selectedTerms.includes(t) ? 'semibold' : 'normal'}>
                                        {t}
                                      </Text>
                                    </Checkbox>
                                    {matchingBatches.length > 0 && (
                                      <Badge colorScheme="purple" fontSize="2xs" variant="subtle" px={1}>
                                        {matchingBatches.length <= 2 ? matchingBatches.join(', ') : `${matchingBatches.length} batches`}
                                      </Badge>
                                    )}
                                  </HStack>
                                );
                              })}
                            </Stack>
                          </CheckboxGroup>
                        )}
                        <FormHelperText fontSize="xs">
                          Only semesters aligning with the selected batch(es) from Annexure & Allocation are displayed.
                        </FormHelperText>
                      </FormControl>
                    </VStack>

                    <VStack align="stretch" spacing={4}>
                      <Heading size="xs" color="gray.700" textTransform="uppercase">Window Timestamps & Credit Target</Heading>

                      <HStack spacing={3}>
                        <FormControl>
                          <FormLabel fontSize="xs" fontWeight="bold">Opens At (Asia/Kolkata)</FormLabel>
                          <Input
                            size="sm"
                            type="datetime-local"
                            value={opensAt}
                            onChange={(e) => setOpensAt(e.target.value)}
                          />
                        </FormControl>
                        <FormControl>
                          <FormLabel fontSize="xs" fontWeight="bold">Closes At (Asia/Kolkata)</FormLabel>
                          <Input
                            size="sm"
                            type="datetime-local"
                            value={closesAt}
                            onChange={(e) => setClosesAt(e.target.value)}
                          />
                        </FormControl>
                      </HStack>

                      <FormControl>
                        <FormLabel fontSize="xs" fontWeight="bold">Maximum Electives per Student (optional)</FormLabel>
                        <Input
                          size="sm"
                          type="number"
                          value={maxElectives}
                          onChange={(e) => setMaxElectives(e.target.value)}
                          placeholder="e.g. 2 (leave blank for unconstrained)"
                        />
                      </FormControl>

                      <Box p={3} bg="gray.50" borderRadius="md" border="1px solid" borderColor="gray.200">
                        <Text fontSize="xs" fontWeight="bold" color="gray.700" mb={2}>
                          Minimum Target Credits by Program Level
                        </Text>
                        <SimpleGrid columns={2} spacing={2}>
                          <HStack justify="space-between">
                            <Text fontSize="xs">UG Target:</Text>
                            <Input
                              size="xs"
                              w="70px"
                              type="number"
                              value={ugMinCredits}
                              onChange={(e) => setUgMinCredits(e.target.value)}
                            />
                          </HStack>
                          <HStack justify="space-between">
                            <Text fontSize="xs">BDES Target:</Text>
                            <Input
                              size="xs"
                              w="70px"
                              type="number"
                              value={bdesMinCredits}
                              onChange={(e) => setBdesMinCredits(e.target.value)}
                            />
                          </HStack>
                          <HStack justify="space-between">
                            <Text fontSize="xs">PG Target:</Text>
                            <Input
                              size="xs"
                              w="70px"
                              type="number"
                              value={pgMinCredits}
                              onChange={(e) => setPgMinCredits(e.target.value)}
                            />
                          </HStack>
                          <HStack justify="space-between">
                            <Text fontSize="xs">MSC Target:</Text>
                            <Input
                              size="xs"
                              w="70px"
                              type="number"
                              value={mscMinCredits}
                              onChange={(e) => setMscMinCredits(e.target.value)}
                            />
                          </HStack>
                        </SimpleGrid>
                      </Box>
                    </VStack>
                  </SimpleGrid>

                  <HStack spacing={3} pt={2} align="center">
                    <Button
                      size="sm"
                      colorScheme="blue"
                      onClick={handleSaveConfig}
                      isLoading={isSavingConfig}
                    >
                      Save Selection Configuration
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
                      <AlertTitle>Credit Shortfall Roster</AlertTitle>
                      <AlertDescription>
                        Students whose projected total credits (core + selected electives) are below the target minimum (18 credits).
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
                          <Th isNumeric>Shortfall</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {isShortfallLoading ? (
                          <Tr>
                            <Td colSpan={7} textAlign="center" py={6}>
                              <Spinner size="sm" mr={2} /> Loading credit shortfall...
                            </Td>
                          </Tr>
                        ) : creditShortfall.length === 0 ? (
                          <Tr>
                            <Td colSpan={7} textAlign="center" py={6} color="green.600" fontWeight="medium">
                              ✓ All targeted students meet or exceed the credit threshold.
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
                              <Td fontSize="xs" isNumeric color="red.600" fontWeight="bold">
                                -{s.shortfall || 0}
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
