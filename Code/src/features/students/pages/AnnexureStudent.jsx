// src/components/AnnexureStudent.jsx
/**
 * @deprecated [Phase 12C / Removal Ticket: AP-WORKFLOW-V2-CLEANUP]
 * Populate modal and legacy annexure student courses viewer.
 * In workflow v2, student course allocations are generated per-cycle in Stage 3 (Core Allocation & Electives)
 * into app.plan_allocation. The global populate path truncates app.annexurestudentcourses and is kept
 * only for backward compatibility with v1 cycles.
 */
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import io from 'socket.io-client';
import {
  Box, Card, Flex, Text, VStack, HStack, Input, InputGroup, InputLeftElement,
  InputRightElement, Spinner, IconButton, Tooltip, Button, ButtonGroup,
  useDisclosure, useToast, useBreakpointValue, Skeleton, Badge,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon, ChevronRightIcon, MagnifyingGlassIcon, FunnelIcon,
  XMarkIcon, PlayIcon,
} from '@heroicons/react/24/outline';

import { annexureStudentCoursesService } from '../../../services/annexureStudentCoursesService';
import { FILTERABLE_COLUMNS, TOKENS } from '../../../components/annexureStudentCourses/constants';
import StatsBar from '../components/annexureStudentCourses/StatsBar';
import FilterDrawer from '../../../components/annexureStudentCourses/FilterDrawer';
import ActiveFilterChips from '../components/annexureStudentCourses/ActiveFilterChips';
import StudentsTable from '../components/annexureStudentCourses/StudentsTable';
import StudentDetailModal from '../components/annexureStudentCourses/StudentDetailModal';
import PopulationCriteriaModal from '../components/annexureStudentCourses/PopulationCriteriaModal';
import ContextMenu from '../components/annexureStudentCourses/ContextMenu';

const PAGE_SIZE = 50;

const EMPTY_COLUMN_FILTERS = FILTERABLE_COLUMNS.reduce((acc, col) => ({ ...acc, [col]: [] }), {});

function AnnexureStudent() {
  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });

  // ── Grid data ────────────────────────────────────────────────────────────
  const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);

  // ── Filters ──────────────────────────────────────────────────────────────
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [columnFilters, setColumnFilters] = useState(EMPTY_COLUMN_FILTERS);
  const [sortField, setSortField] = useState('student_name');
  const [sortDir, setSortDir] = useState('ASC');
  const [currentPage, setCurrentPage] = useState(1);

  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);
  const activeFilterCount = Object.values(columnFilters).reduce((n, arr) => n + arr.length, 0);

  // ── Course allocation (population) job ──────────────────────────────────
  const [isPopulating, setIsPopulating] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const intervalRef = useRef(null);

  // ── Modals / menus ───────────────────────────────────────────────────────
  const filterDrawer = useDisclosure();
  const criteriaModal = useDisclosure();
  const [detailStudentId, setDetailStudentId] = useState(null);
  const detailModal = useDisclosure();
  const [contextMenuState, setContextMenuState] = useState({ isOpen: false, position: null, record: null });

  // ── Socket.io: real-time population job notifications ──────────────────
  const socket = useMemo(() => io({ path: '/socket.io', transports: ['websocket'], autoConnect: true }), []);

  const buildFilters = useCallback(() => {
    const filters = {};
    if (search) filters.search = search;
    for (const col of FILTERABLE_COLUMNS) {
      if (columnFilters[col]?.length > 0) filters[col] = columnFilters[col].join(',');
    }
    return filters;
  }, [search, columnFilters]);

  const filters = useMemo(() => buildFilters(), [buildFilters]);

  // ── Fetch the grouped-by-student grid ───────────────────────────────────
  const fetchStudents = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await annexureStudentCoursesService.getStudentsSummary(
        currentPage, PAGE_SIZE, filters, sortField, sortDir
      );
      setData(result);
    } catch (error) {
      toast({
        title: 'Error loading students',
        description: error.response?.data?.message || error.message,
        status: 'error', duration: 4000,
      });
    } finally {
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, JSON.stringify(filters), sortField, sortDir]);

  useEffect(() => { fetchStudents(); }, [fetchStudents]);

  // Debounce free-text search
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset to page 1 whenever filters/sort change
  useEffect(() => { setCurrentPage(1); }, [search, columnFilters, sortField, sortDir]);

  // ── Population job socket listeners ─────────────────────────────────────
  useEffect(() => {
    const handleCompleted = (payload) => {
      if (payload.jobId !== jobId) return;
      if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
      setIsPopulating(false);
      setRefreshKey(k => k + 1);
      setCurrentPage(1);
      fetchStudents();
      toast({
        title: 'Course allocation completed',
        description: 'Records have been updated — statistics and the grid below now reflect the new allocation.',
        status: 'success', duration: 5000,
      });
    };

    const handleFailed = (payload) => {
      if (payload.jobId !== jobId) return;
      if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
      setIsPopulating(false);
      toast({ title: 'Course allocation failed', description: payload.error || 'Population failed', status: 'error', duration: 5000 });
    };

    socket.on('populationCompleted', handleCompleted);
    socket.on('populationFailed', handleFailed);
    return () => {
      socket.off('populationCompleted', handleCompleted);
      socket.off('populationFailed', handleFailed);
    };
  }, [jobId, socket, toast, fetchStudents]);

  // ── Population started: track job + start a polling fallback ───────────
  const handlePopulationStarted = (newJobId) => {
    setJobId(newJobId);
    setIsPopulating(true);
    const interval = setInterval(async () => {
      try {
        const status = await annexureStudentCoursesService.getJobStatus(newJobId);
        if (status.status === 'completed' || status.status === 'failed') {
          clearInterval(interval);
          intervalRef.current = null;
          // Socket is the primary signal; this is just a safety net in case
          // the socket event was missed.
          setIsPopulating(false);
          if (status.status === 'completed') {
            setRefreshKey(k => k + 1);
            setCurrentPage(1);
            fetchStudents();
          }
        }
      } catch (error) {
        console.error('Error checking job status:', error);
      }
    }, 5000);
    intervalRef.current = interval;
  };

  // ── Sorting (click a column header label, or extend later) ─────────────
  const handleSort = (field, dir) => { setSortField(field); setSortDir(dir); };

  // ── Right-click context menu ────────────────────────────────────────────
  const handleRowContextMenu = (e, record) => {
    e.preventDefault();
    setContextMenuState({ isOpen: true, position: { x: e.clientX, y: e.clientY }, record });
  };
  const closeContextMenu = () => setContextMenuState(prev => ({ ...prev, isOpen: false }));

  const openStudentDetail = (record) => {
    setDetailStudentId(record.student_id);
    detailModal.onOpen();
    closeContextMenu();
  };

  // Editing a course inside the detail modal can change credits/attribute —
  // refresh the grid row + stats so aggregates stay accurate.
  const handleCourseUpdated = () => {
    fetchStudents();
    setRefreshKey(k => k + 1);
  };

  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(p => p - 1); };
  const goToNextPage = () => { if (currentPage < data.pages) setCurrentPage(p => p + 1); };

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]} bg={TOKENS.pageBg} minH="100vh">
      <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>

      {/* Zone 1: Header */}
      <Flex justify="space-between" align="flex-start" mb={3} flexWrap="wrap" gap={2}>
        <Box>
          <Text fontSize="22px" fontWeight={800} color={TOKENS.titleColor} letterSpacing="-0.01em">
            Course Allocation Dashboard
          </Text>
          <Text fontSize="13px" color={TOKENS.textMuted} mt="2px">
            One row per student · right-click any row for full course details
          </Text>
        </Box>
        <Tooltip label={isPopulating ? 'Allocation in progress...' : 'Run course allocation'} hasArrow>
          <Button
            leftIcon={<PlayIcon className="h-4 w-4" />}
            colorScheme="blue"
            size="sm"
            onClick={criteriaModal.onOpen}
            isLoading={isPopulating}
            loadingText="Allocating..."
          >
            Run Course Allocation
          </Button>
        </Tooltip>
      </Flex>

      {/* Zone 2: Dynamic statistics strip */}
      <StatsBar filters={filters} refreshKey={refreshKey} />

      {/* Zone 3: Toolbar (search + filters + pagination) */}
      <Card variant="outline" bg="white" borderColor={TOKENS.cardBorder} overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={3} flexWrap="wrap" gap={2}>
            <HStack spacing={2}>
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                </InputLeftElement>
                <Input
                  placeholder="Search students or courses..."
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                />
                {searchInput !== search && (
                  <InputRightElement><Spinner size="sm" /></InputRightElement>
                )}
              </InputGroup>

              <Button
                leftIcon={<FunnelIcon className="h-4 w-4" />}
                variant="outline" size="md" onClick={filterDrawer.onOpen}
                borderColor={hasFilters ? 'blue.300' : TOKENS.borderStrong}
              >
                Filters
                {activeFilterCount > 0 && (
                  <Badge ml={2} colorScheme="blue" borderRadius="full">{activeFilterCount}</Badge>
                )}
              </Button>

              {hasFilters && (
                <Tooltip label="Clear all filters" hasArrow>
                  <IconButton
                    icon={<XMarkIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={() => setColumnFilters(EMPTY_COLUMN_FILTERS)}
                    aria-label="Clear all filters"
                  />
                </Tooltip>
              )}
            </HStack>

            {isLoading ? (
              <Skeleton height="40px" width="200px" borderRadius="md" />
            ) : (
              <ButtonGroup isAttached>
                <IconButton
                  icon={<ChevronLeftIcon className="h-5 w-5" />}
                  onClick={goToPreviousPage}
                  isDisabled={currentPage === 1}
                  aria-label="Previous page"
                />
                <Button minWidth="100px">Page {currentPage} of {data.pages}</Button>
                <IconButton
                  icon={<ChevronRightIcon className="h-5 w-5" />}
                  onClick={goToNextPage}
                  isDisabled={currentPage === data.pages}
                  aria-label="Next page"
                />
              </ButtonGroup>
            )}
          </Flex>

          <ActiveFilterChips
            columnFilters={columnFilters}
            setColumnFilters={setColumnFilters}
            onClearAll={() => setColumnFilters(EMPTY_COLUMN_FILTERS)}
          />

          <Text color={TOKENS.textMuted} fontSize="sm">
            {isLoading ? <Skeleton height="20px" width="200px" /> :
              `Showing ${data.data.length} of ${data.total} unique students${hasFilters || search ? ' (filtered)' : ''}`}
          </Text>
        </Box>

        {/* Zone 4: Grid */}
        <StudentsTable
          rows={data.data || []}
          isLoading={isLoading}
          displayMode={displayMode}
          onContextMenu={handleRowContextMenu}
          onViewDetails={openStudentDetail}
        />
      </Card>

      {/* Right-click context menu */}
      <ContextMenu
        isOpen={contextMenuState.isOpen}
        onClose={closeContextMenu}
        position={contextMenuState.position}
        studentLabel={contextMenuState.record ? `${contextMenuState.record.student_name} · ${contextMenuState.record.student_id}` : null}
        onViewDetails={() => contextMenuState.record && openStudentDetail(contextMenuState.record)}
      />

      {/* Filter builder drawer */}
      <FilterDrawer
        isOpen={filterDrawer.isOpen}
        onClose={filterDrawer.onClose}
        columnFilters={columnFilters}
        setColumnFilters={setColumnFilters}
        onClearAll={() => setColumnFilters(EMPTY_COLUMN_FILTERS)}
      />

      {/* Student full-detail modal */}
      <StudentDetailModal
        isOpen={detailModal.isOpen}
        onClose={detailModal.onClose}
        studentId={detailStudentId}
        onCourseUpdated={handleCourseUpdated}
      />

      {/* Run course allocation: criteria selection + trigger */}
      <PopulationCriteriaModal
        isOpen={criteriaModal.isOpen}
        onClose={criteriaModal.onClose}
        onPopulationStarted={handlePopulationStarted}
      />
    </Box>
  );
}

export default AnnexureStudent;