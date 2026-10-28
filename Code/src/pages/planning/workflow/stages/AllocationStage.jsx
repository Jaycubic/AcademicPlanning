// Code/src/pages/planning/workflow/stages/AllocationStage.jsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ElectiveSelectionPanel } from '../../../../components/planning/workflow/allocation/ElectiveSelectionPanel';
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
  Link,
  Tag,
  TagLabel,
  TagCloseButton,
  Wrap,
  WrapItem,
} from '@chakra-ui/react';
import {
  PlayIcon,
  ArrowDownTrayIcon,
  FunnelIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  CheckCircleIcon,
  EyeIcon,
} from '@heroicons/react/24/outline';

import { allocationService } from '../../../../services/planning/allocationService';
import { workflowStageService } from '../../../../services/planning/workflowStageService';
import { usePlanningJob } from '../../../../hooks/planning/usePlanningJob';
import { DataTable } from '../../../../components/planning/DataTable';
import { StatusChip } from '../../../../components/planning/StatusChip';
import { SourceBadge } from '../../../../components/planning/SourceBadge';
import { JobProgress } from '../../../../components/planning/JobProgress';
import { ConflictsDrawer } from '../../../../components/planning/workflow/allocation/ConflictsDrawer';
import { AllocationStudentDetailModal } from '../../../../components/planning/workflow/allocation/AllocationStudentDetailModal';
import { notifyPlanningError } from '../../../../utils/planningToast';

const PAGE_SIZE = 50;

export default function AllocationStage({ cycle, stage, onDataMutated, initialTab }) {
  const toast = useToast();
  const cycleId = cycle?.id;
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get('tab');
  const [topTab, setTopTab] = useState(initialTab || (urlTab === 'electives' ? 'electives' : 'grid'));

  useEffect(() => {
    if (initialTab) {
      setTopTab(initialTab);
    }
  }, [initialTab]);

  // ── Grid data & pagination ──────────────────────────────────────────────
  const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);

  // ── Segmented Control / Status Filter ───────────────────────────────────
  // Default: 'ALLOCATED'
  const [statusTab, setStatusTab] = useState('ALLOCATED');

  // ── Filters & Search ────────────────────────────────────────────────────
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [semesterFilter, setSemesterFilter] = useState('');
  const [attributeFilter, setAttributeFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // ── Run execution & socket progress ─────────────────────────────────────
  const [isStartingRun, setIsStartingRun] = useState(false);
  const [lastRun, setLastRun] = useState(null);

  // ── Modals / Drawers ────────────────────────────────────────────────────
  const conflictsDrawer = useDisclosure();
  const detailModal = useDisclosure();
  const [detailStudentId, setDetailStudentId] = useState(null);

  const scopeBatches = useMemo(() => {
    return cycle?.config?.allocation?.batches || [];
  }, [cycle]);

  // Debounce free-text search
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
      setCurrentPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch latest run info on mount
  useEffect(() => {
    if (!cycleId) return;
    allocationService.getRuns(cycleId).then((res) => {
      const runs = res.data || [];
      if (runs.length > 0) {
        setLastRun(runs[0]);
      }
    }).catch((e) => console.warn('[AllocationStage] getRuns:', e.message));
  }, [cycleId]);

  // Robust background job listener via usePlanningJob (sockets + polling fallback)
  const {
    startJob,
    jobId: activeJobId,
    progress: jobProgress,
    status: jobStatus,
    error: jobError,
    isRunning: isJobRunning,
  } = usePlanningJob({
    onDone: () => {
      fetchRows();
      onDataMutated?.();
      allocationService.getRuns(cycleId).then((r) => setLastRun(r.data?.[0]));
      toast({
        title: 'Allocation Complete',
        description: 'Core courses allocated and Electives tagged.',
        status: 'success',
        duration: 4000,
      });
    },
    onError: (err) => {
      notifyPlanningError(toast, err, 'Allocation Failed', { stageName: 'ALLOCATION' });
    },
  });

  // ── Query Builder for grid ──────────────────────────────────────────────
  const queryParams = useMemo(() => {
    const p = {
      page: currentPage,
      limit: PAGE_SIZE,
    };
    if (search) p.search = search;
    if (batchFilter) p.batch = batchFilter;
    if (semesterFilter) p.semester = semesterFilter;
    if (attributeFilter) p.attribute = attributeFilter;
    if (typeFilter) p.alloc_class = typeFilter;
    if (categoryFilter) p.category = categoryFilter;

    // Segmented tab filter
    if (statusTab === 'ALLOCATED') {
      p.status = 'ALLOCATED';
    } else if (statusTab === 'ELIGIBLE') {
      p.status = 'ELIGIBLE';
    } else if (statusTab === 'CONFLICTS') {
      p.conflictsOnly = 'true';
    }
    // 'ALL' sends no status filter

    return p;
  }, [currentPage, search, batchFilter, semesterFilter, attributeFilter, typeFilter, categoryFilter, statusTab]);

  const fetchRows = useCallback(async () => {
    if (!cycleId) return;
    setIsLoading(true);
    try {
      const res = await allocationService.getRows(cycleId, queryParams);
      setData(res.data || { data: [], total: 0, page: 1, pages: 1 });
    } catch (e) {
      toast({
        title: 'Error loading allocation rows',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsLoading(false);
    }
  }, [cycleId, queryParams]);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  // Trigger allocation run
  const handleStartRun = async () => {
    setIsStartingRun(true);
    try {
      const res = await allocationService.startRun(cycleId);
      const runData = res.data;

      if (runData?.jobId) {
        startJob(runData.jobId);
        toast({
          title: 'Allocation Job Queued',
          description: 'Allocation engine is running in the background.',
          status: 'info',
          duration: 3000,
        });
      } else {
        // Synchronous completion
        setLastRun(runData);
        toast({
          title: 'Allocation Complete',
          description: 'Core courses allocated and Electives tagged.',
          status: 'success',
          duration: 4000,
        });
        fetchRows();
        onDataMutated?.();
      }
    } catch (e) {
      notifyPlanningError(toast, e, 'Allocation failed', { stageName: 'ALLOCATION' });
    } finally {
      setIsStartingRun(false);
    }
  };

  const handleCompleteStage = async () => {
    try {
      await workflowStageService.complete(cycleId, 'ALLOCATION', {
        note: 'Allocation run reviewed and completed',
      });
      await onDataMutated?.();
      toast({
        title: 'Allocation stage completed',
        description: 'Course review is now available.',
        status: 'success',
        duration: 4000,
      });
    } catch (e) {
      notifyPlanningError(toast, e, 'Unable to complete allocation', { stageName: 'ALLOCATION' });
    }
  };

  const hasSuccessfulRun = lastRun?.status === 'SUCCEEDED';

  // ── Grid Columns ────────────────────────────────────────────────────────
  const columns = [
    { key: 'student', label: 'Student', minWidth: 170, sticky: true },
    { key: 'batch', label: 'Batch', width: 95 },
    { key: 'semester_norm', label: 'Semester', width: 90 },
    { key: 'course_code', label: 'Course', width: 105 },
    { key: 'course_title', label: 'Title', minWidth: 200 },
    { key: 'credits', label: 'Credits', width: 70, align: 'center' },
    { key: 'attribute', label: 'Attribute', width: 120 },
    { key: 'category', label: 'Category', width: 100 },
    { key: 'source_type', label: 'Source', width: 100, align: 'center' },
    { key: 'status', label: 'Status', width: 120, align: 'center' },
    { key: 'actions', label: 'Actions', width: 75, align: 'center', wrap: true },
  ];

  const renderCell = (row, col) => {
    switch (col.key) {
      case 'student':
        return (
          <Box
            cursor="pointer"
            onClick={() => {
              setDetailStudentId(row.student_id);
              detailModal.onOpen();
            }}
          >
            <Text fontSize="xs" fontWeight="bold" color="blue.700" _hover={{ textDecoration: 'underline' }}>
              {row.student_name || row.student_id}
            </Text>
            <Text fontSize="10px" color="gray.500">{row.student_id}</Text>
          </Box>
        );

      case 'batch':
        return <Text fontSize="xs" color="gray.700">{row.batch}</Text>;

      case 'semester_norm':
        return <Text fontSize="xs" color="gray.600">{row.semester_norm || row.semester}</Text>;

      case 'course_code':
        return <Text fontSize="xs" fontWeight="bold" color="gray.800">{row.course_code}</Text>;

      case 'course_title':
        return (
          <Tooltip label={row.course_title} hasArrow placement="top-start">
            <Text fontSize="xs" noOfLines={1} color="gray.700">
              {row.course_title}
            </Text>
          </Tooltip>
        );

      case 'credits':
        return <Text fontSize="xs" fontWeight="semibold">{row.credits || '—'}</Text>;

      case 'attribute':
        return <Text fontSize="xs" color="gray.600">{row.attribute || '—'}</Text>;

      case 'category':
        return <Text fontSize="xs" color="gray.600">{row.category || '—'}</Text>;

      case 'source_type':
        return (
          <Badge fontSize="10px" variant="outline" colorScheme="gray">
            {row.source_type}
          </Badge>
        );

      case 'status': {
        const hasConflicts = Array.isArray(row.conflict_with) && row.conflict_with.length > 0;
        const unacked = hasConflicts && !row.conflict_ack;

        return (
          <HStack spacing={1} justify="center">
            <StatusChip status={row.status} kind="stage" size="sm" />
            {hasConflicts && (
              <Tooltip
                label={`Conflict with: ${row.conflict_with.join(', ')}${row.conflict_ack ? ' (Acknowledged)' : ' (Needs Review)'}`}
                hasArrow
              >
                <Box
                  w="8px"
                  h="8px"
                  borderRadius="full"
                  bg={unacked ? 'amber.400' : 'blue.400'}
                  cursor="pointer"
                  onClick={() => conflictsDrawer.onOpen()}
                />
              </Tooltip>
            )}
          </HStack>
        );
      }

      case 'actions':
        return (
          <Tooltip
            label="View student records"
            placement="left"
            hasArrow
            openDelay={300}
            closeOnClick
            modifiers={[
              {
                name: 'preventOverflow',
                options: { boundary: 'viewport', padding: 8 },
              },
            ]}
          >
            <IconButton
              size="xs"
              variant="ghost"
              colorScheme="blue"
              icon={<EyeIcon className="h-4 w-4" />}
              aria-label="View student records"
              onClick={(e) => {
                e.stopPropagation();
                setDetailStudentId(row.student_id);
                detailModal.onOpen();
              }}
            />
          </Tooltip>
        );

      default:
        return null;
    }
  };

  // Is "Run Allocation" blocked by upstream CROSSLIST stage?
  const isBlocked = stage?.is_blocked;

  return (
    <Box p={0}>
      <VStack align="stretch" spacing={3}>
        {/* Top-Level Allocation Section Toggle */}
        <Flex justify="space-between" align="center" bg="white" p={2} border="1px solid" borderColor="gray.200" borderRadius="md">
          <ButtonGroup size="sm" isAttached variant="outline">
            <Button
              colorScheme={topTab === 'grid' ? 'blue' : 'gray'}
              variant={topTab === 'grid' ? 'solid' : 'outline'}
              onClick={() => {
                setTopTab('grid');
                const nextParams = new URLSearchParams(searchParams);
                nextParams.delete('tab');
                setSearchParams(nextParams, { replace: true });
              }}
            >
              Allocation Grid
            </Button>
            <Button
              colorScheme={topTab === 'electives' ? 'blue' : 'gray'}
              variant={topTab === 'electives' ? 'solid' : 'outline'}
              onClick={() => {
                setTopTab('electives');
                const nextParams = new URLSearchParams(searchParams);
                nextParams.set('tab', 'electives');
                setSearchParams(nextParams, { replace: true });
              }}
            >
              Student Elective Selection
            </Button>
          </ButtonGroup>
        </Flex>

        {topTab === 'electives' ? (
          <ElectiveSelectionPanel
            cycle={cycle}
            stage={stage}
            onDataMutated={onDataMutated}
          />
        ) : (
          <>
            {/* Real-time Job Progress */}
        {isJobRunning && (
          <JobProgress
            jobId={activeJobId}
            jobType="ALLOCATION_RUN"
            progress={jobProgress}
            status={jobStatus}
            error={jobError}
          />
        )}

        {/* Single Muted Summary Line After Run (No Cards wall!) */}
        {lastRun?.stats && (
          <Flex
            px={3}
            py={2}
            bg="gray.50"
            border="1px solid"
            borderColor="gray.200"
            borderRadius="md"
            align="center"
            justify="space-between"
            fontSize="xs"
            color="gray.600"
          >
            <HStack spacing={2} wrap="wrap">
              <Text fontWeight="semibold" color="gray.700">
                Last run {lastRun.finished_at ? new Date(lastRun.finished_at).toLocaleTimeString() : 'recently'}:
              </Text>
              <Text>{lastRun.stats.core_rows?.toLocaleString() || 0} core rows</Text>
              <Text>·</Text>
              <Text>{lastRun.stats.elective_tags?.toLocaleString() || 0} elective tags</Text>
              <Text>·</Text>
              <Text>{lastRun.stats.batch_wide_rows?.toLocaleString() || 0} batch-wide rows</Text>
              <Text>·</Text>
              <Text color={lastRun.stats.blocked > 0 ? 'orange.600' : 'gray.600'}>
                {lastRun.stats.blocked || 0} blocked by rules
              </Text>
              <Text>·</Text>
              {lastRun.stats.core_conflicts > 0 ? (
                <Link
                  color="amber.600"
                  fontWeight="bold"
                  onClick={conflictsDrawer.onOpen}
                >
                  {lastRun.stats.core_conflicts} core conflicts (Review)
                </Link>
              ) : (
                <Text color="green.600">0 core conflicts</Text>
              )}
            </HStack>
          </Flex>
        )}

        {/* Toolbar & Filters */}
        <Box bg="white" p={3} border="1px solid" borderColor="gray.200" borderRadius="md">
          <Flex justify="space-between" align="center" wrap="wrap" gap={3}>
            {/* Segmented Control */}
            <ButtonGroup size="xs" isAttached variant="outline">
              <Button
                colorScheme={statusTab === 'ALLOCATED' ? 'blue' : 'gray'}
                variant={statusTab === 'ALLOCATED' ? 'solid' : 'outline'}
                onClick={() => { setStatusTab('ALLOCATED'); setCurrentPage(1); }}
              >
                Allocated Core
              </Button>
              <Button
                colorScheme={statusTab === 'ELIGIBLE' ? 'blue' : 'gray'}
                variant={statusTab === 'ELIGIBLE' ? 'solid' : 'outline'}
                onClick={() => { setStatusTab('ELIGIBLE'); setCurrentPage(1); }}
              >
                Eligible Electives
              </Button>
              <Button
                colorScheme={statusTab === 'CONFLICTS' ? 'blue' : 'gray'}
                variant={statusTab === 'CONFLICTS' ? 'solid' : 'outline'}
                onClick={() => { setStatusTab('CONFLICTS'); setCurrentPage(1); }}
              >
                Conflicts
              </Button>
              <Button
                colorScheme={statusTab === 'ALL' ? 'blue' : 'gray'}
                variant={statusTab === 'ALL' ? 'solid' : 'outline'}
                onClick={() => { setStatusTab('ALL'); setCurrentPage(1); }}
              >
                All Rows
              </Button>
            </ButtonGroup>

            {/* Search & Dropdown Filters */}
            <HStack spacing={2} wrap="wrap">
              <Input
                size="xs"
                w="180px"
                placeholder="Search student, course..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />

              <Select
                size="xs"
                w="120px"
                value={batchFilter}
                onChange={(e) => { setBatchFilter(e.target.value); setCurrentPage(1); }}
                placeholder="All Batches"
              >
                {scopeBatches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </Select>
              <Select
                size="xs"
                w="130px"
                value={typeFilter}
                onChange={(e) => { setTypeFilter(e.target.value); setCurrentPage(1); }}
                placeholder="All Types"
              >
                <option value="">All Types</option>
                <option value="CORE">Core</option>
                <option value="ELECTIVE">Elective</option>
              </Select>

              {(search || batchFilter || typeFilter || statusTab !== 'ALLOCATED') && (
                <IconButton
                  size="xs"
                  variant="ghost"
                  icon={<XMarkIcon className="h-4 w-4" />}
                  aria-label="Clear filters"
                  onClick={() => {
                    setSearchInput('');
                    setSearch('');
                    setBatchFilter('');
                    setTypeFilter('');
                    setStatusTab('ALLOCATED');
                    setCurrentPage(1);
                  }}
                />
              )}
            </HStack>

            {/* Actions: Run Allocation & Complete */}
            <HStack spacing={2} wrap="wrap">
              {hasSuccessfulRun && !['COMPLETED'].includes(stage?.status) && (
                <Button
                  size="xs"
                  colorScheme="green"
                  leftIcon={<CheckCircleIcon className="h-3.5 w-3.5" />}
                  onClick={handleCompleteStage}
                >
                  Complete Allocation
                </Button>
              )}
              <Tooltip
                label={
                  isBlocked
                    ? 'Stage 2 (Cross-Listing) must be completed before running allocation'
                    : 'Execute set-based allocation engine'
                }
                hasArrow
              >
                <Button
                  size="xs"
                  colorScheme="blue"
                  leftIcon={<PlayIcon className="h-3.5 w-3.5" />}
                  onClick={handleStartRun}
                  isLoading={isStartingRun || isJobRunning}
                  isDisabled={isBlocked}
                >
                  Run Allocation
                </Button>
              </Tooltip>
            </HStack>
          </Flex>
        </Box>

        {/* Data Grid */}
        <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="md" overflow="hidden">
          <DataTable
            columns={columns}
            rows={data.data || []}
            isLoading={isLoading}
            renderCell={renderCell}
            rowKey="id"
            height="calc(100vh - 16rem)"
            emptyMessage={
              data.total === 0 && !isLoading
                ? 'No allocation records found. Click "Run Allocation" to generate rows.'
                : 'No matching rows found'
            }
          />

          {/* Pagination Footer */}
          <Flex
            px={4}
            py={2.5}
            borderTop="1px solid"
            borderColor="gray.100"
            justify="space-between"
            align="center"
            fontSize="xs"
            color="gray.600"
          >
            <Text>
              Showing {data.data?.length > 0 ? (currentPage - 1) * PAGE_SIZE + 1 : 0} to{' '}
              {Math.min(currentPage * PAGE_SIZE, data.total || 0)} of {data.total || 0} rows
            </Text>

            <HStack spacing={2}>
              <IconButton
                size="xs"
                variant="outline"
                icon={<ChevronLeftIcon className="h-4 w-4" />}
                isDisabled={currentPage <= 1 || isLoading}
                onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                aria-label="Previous Page"
              />
              <Text fontWeight="semibold">
                Page {currentPage} of {data.pages || 1}
              </Text>
              <IconButton
                size="xs"
                variant="outline"
                icon={<ChevronRightIcon className="h-4 w-4" />}
                isDisabled={currentPage >= (data.pages || 1) || isLoading}
                onClick={() => setCurrentPage((p) => p + 1)}
                aria-label="Next Page"
              />
            </HStack>
          </Flex>
        </Box>
          </>
        )}
      </VStack>

      {/* Conflicts Drawer */}
      <ConflictsDrawer
        isOpen={conflictsDrawer.isOpen}
        onClose={conflictsDrawer.onClose}
        cycleId={cycleId}
        onAcknowledged={() => {
          fetchRows();
          onDataMutated?.();
        }}
      />

      {/* Student Detail Modal */}
      <AllocationStudentDetailModal
        isOpen={detailModal.isOpen}
        onClose={detailModal.onClose}
        cycleId={cycleId}
        studentId={detailStudentId}
      />
    </Box>
  );
}
