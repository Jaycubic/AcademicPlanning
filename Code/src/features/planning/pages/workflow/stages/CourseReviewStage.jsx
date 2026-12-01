// Code/src/pages/planning/workflow/stages/CourseReviewStage.jsx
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
  Badge,
  Tooltip,
  IconButton,
  useDisclosure,
  useToast,
  Alert,
  AlertIcon,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Checkbox,
  Spinner,
} from '@chakra-ui/react';
import {
  XMarkIcon,
  LockClosedIcon,
  ChevronDownIcon,
  ChevronRightIcon,
} from '@heroicons/react/24/outline';

import { reviewService } from '../../../../../services/planning/reviewService';
import { workflowStageService } from '../../../../../services/planning/workflowStageService';
import { ReasonDialog } from '../../../../../components/planning/workflow/ReasonDialog';
import { describeHeadcount } from '../../../../../utils/planning/courseReviewHeadcount';
import { StatusChip } from '../../../../../components/planning/StatusChip';
import { notifyPlanningError } from '../../../../../utils/planningToast';

const PAGE_SIZE = 50;

const REASON_CODES = [
  { value: 'FACULTY_DISCUSSION', label: 'Faculty Discussion' },
  { value: 'LOW_ENROLMENT', label: 'Low Enrolment' },
  { value: 'CURRICULUM', label: 'Curriculum Change' },
  { value: 'NO_FACULTY', label: 'No Faculty Available' },
  { value: 'OTHER', label: 'Other' },
];

export default function CourseReviewStage({ cycle, stage, onDataMutated }) {
  const toast = useToast();
  const cycleId = cycle?.id;

  // ── View toggle: 'byCourse' | 'byBatch' ──────────────────────────────────
  const [viewMode, setViewMode] = useState('byCourse');

  // ── Grid data & pagination ──────────────────────────────────────────────
  const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);

  // ── Filters & Search ────────────────────────────────────────────────────
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [attributeFilter, setAttributeFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('');

  // ── Row selection ─────────────────────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState(new Set());

  // ── Bulk action dialog ───────────────────────────────────────────────────
  const reasonDialog = useDisclosure();
  const [pendingAction, setPendingAction] = useState(null); // 'DROP' | 'REACTIVATE'
  const [pendingReasonCode, setPendingReasonCode] = useState('');
  const [isApplyingAction, setIsApplyingAction] = useState(false);
  const selectedReason = REASON_CODES.find(code => code.value === pendingReasonCode);
  const isOtherReason = pendingReasonCode === 'OTHER';

  // ── Expanded rows (for byCourse view) ────────────────────────────────────
  const [expandedCourseCodes, setExpandedCourseCodes] = useState(new Set());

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

  // ── Query Builder for grid ──────────────────────────────────────────────
  const queryParams = useMemo(() => {
    const p = {
      page: currentPage,
      limit: PAGE_SIZE,
      groupByCourse: viewMode === 'byCourse' ? 'true' : 'false',
    };
    if (search) p.search = search;
    if (batchFilter) p.batch = batchFilter;
    if (departmentFilter) p.department = departmentFilter;
    if (areaFilter) p.area = areaFilter;
    if (attributeFilter) p.attribute = attributeFilter;
    if (typeFilter) p.type = typeFilter;
    if (decisionFilter) p.decision = decisionFilter;
    return p;
  }, [currentPage, search, batchFilter, departmentFilter, areaFilter, attributeFilter, typeFilter, decisionFilter, viewMode]);

  const fetchRows = useCallback(async () => {
    if (!cycleId) return;
    setIsLoading(true);
    try {
      const res = await reviewService.getCourses(cycleId, queryParams);
      setData(res.data || { data: [], total: 0, page: 1, pages: 1 });
    } catch (e) {
      toast({
        title: 'Error loading course review data',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsLoading(false);
    }
  }, [cycleId, queryParams, viewMode, toast]);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  // ── Bulk actions ────────────────────────────────────────────────────────
  const handleBulkAction = (action) => {
    if (selectedIds.size === 0) return;

    // Check for Core rows - reject if trying to drop
    const selectedRows = data.data.filter(row => selectedIds.has(getRowKey(row)));
    const hasCore = selectedRows.some(isPureCore);

    if (action === 'DROP' && hasCore) {
      toast({
        title: 'Core courses cannot be dropped',
        description: 'Use the Cross-Listing stage to edit negative cross-listing rules instead.',
        status: 'error',
        duration: 5000,
      });
      return;
    }

    setPendingAction(action);
    setPendingReasonCode('');
    reasonDialog.onOpen();
  };

  const handleConfirmAction = async (reasonText) => {
    if (!pendingAction || selectedIds.size === 0 || !selectedReason) return;

    setIsApplyingAction(true);
    try {
      const selectedRows = data.data.filter(row => selectedIds.has(getRowKey(row)));
      const rowsPayload = selectedRows.map(row => ({
        batch: row.batch,
        semester_norm: row.semester_norm,
        course_code: row.course_code,
      }));

      const decision = pendingAction === 'DROP' ? 'DROPPED' : 'ACTIVE';

      await reviewService.setDecisions(cycleId, {
        rows: rowsPayload,
        decision,
        reason_code: pendingReasonCode,
        reason: isOtherReason ? reasonText : selectedReason.label,
      });

      toast({
        title: `${pendingAction === 'DROP' ? 'Drop' : 'Reactivate'} applied successfully`,
        description: `${selectedIds.size} course(s) updated`,
        status: 'success',
        duration: 3000,
      });

      setSelectedIds(new Set());
      fetchRows();
      onDataMutated?.();
    } catch (e) {
      notifyPlanningError(toast, e, 'Action failed', { stageName: 'COURSE_REVIEW' });
    } finally {
      setIsApplyingAction(false);
      reasonDialog.onClose();
    }
  };

  // A course that is Core for some students and Elective for others is droppable:
  // the drop only removes the elective side. Only pure-Core rows are locked.
  const isPureCore = (row) => (
    row.has_core !== undefined
      ? !!row.has_core && !row.has_elective
      : row.alloc_class === 'CORE'
  );

  // ── Row key generation ──────────────────────────────────────────────────
  const getRowKey = (row) => {
    if (viewMode === 'byCourse') {
      return row.course_code;
    }
    return `${row.batch}-${row.semester_norm}-${row.course_code}`;
  };

  // ── Render helpers ───────────────────────────────────────────────────────
  const getDeltaColor = (delta) => {
    if (delta > 0) return 'green.600';
    if (delta < 0) return 'red.600';
    return 'gray.600';
  };

  const getDeltaSign = (delta) => {
    if (delta > 0) return '+';
    if (delta < 0) return '';
    return '';
  };

  // Count selected rows that are Core
  const selectedCoreCount = useMemo(() => {
    return data.data.filter(row => selectedIds.has(getRowKey(row)) && isPureCore(row)).length;
  }, [data.data, selectedIds, viewMode]);

  const isBulkDropDisabled = selectedCoreCount > 0;

  return (
    <Box p={0}>
      <VStack align="stretch" spacing={4}>
        {/* View Mode Tabs */}
        <HStack spacing={2} pb={2} borderBottomWidth="1px" borderColor="gray.200">
          <Button
            size="sm"
            variant={viewMode === 'byCourse' ? 'solid' : 'ghost'}
            colorScheme={viewMode === 'byCourse' ? 'blue' : 'gray'}
            onClick={() => {
              setViewMode('byCourse');
              setCurrentPage(1);
              setSelectedIds(new Set());
            }}
          >
            By Course
          </Button>
          <Button
            size="sm"
            variant={viewMode === 'byBatch' ? 'solid' : 'ghost'}
            colorScheme={viewMode === 'byBatch' ? 'blue' : 'gray'}
            onClick={() => {
              setViewMode('byBatch');
              setCurrentPage(1);
              setSelectedIds(new Set());
            }}
          >
            By Batch
          </Button>
        </HStack>

        {/* ── BY COURSE / BY BATCH TABS ─────────────────────────────────── */}
        {(
          <VStack align="stretch" spacing={3}>
            {/* Filters */}
            <Flex gap={3} wrap="wrap" align="center">
              <Input
                placeholder="Search course code or title..."
                size="sm"
                width="240px"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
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
                placeholder="Attribute"
                value={attributeFilter}
                onChange={(e) => setAttributeFilter(e.target.value)}
              >
                <option value="">All Attributes</option>
                <option value="Core">Core</option>
                <option value="Elective">Elective</option>
              </Select>
              <Select
                size="sm"
                width="140px"
                placeholder="All Types"
                value={typeFilter}
                onChange={(e) => { setTypeFilter(e.target.value); setCurrentPage(1); }}
              >
                <option value="">All Types</option>
                <option value="CORE">Core</option>
                <option value="ELECTIVE">Elective</option>
              </Select>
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
              {(search || batchFilter || departmentFilter || areaFilter || attributeFilter || typeFilter || decisionFilter) && (
                <IconButton
                  size="sm"
                  icon={<XMarkIcon className="h-4 w-4" />}
                  onClick={() => {
                    setSearchInput('');
                    setSearch('');
                    setBatchFilter('');
                    setDepartmentFilter('');
                    setAreaFilter('');
                    setAttributeFilter('');
                    setTypeFilter('');
                    setDecisionFilter('');
                    setCurrentPage(1);
                  }}
                  aria-label="Clear filters"
                />
              )}
            </Flex>

            {/* Bulk Action Bar */}
            {selectedIds.size > 0 && (
              <Alert status="info" borderRadius="md">
                <Flex align="center" justify="space-between" width="100%">
                  <HStack spacing={4}>
                    <AlertIcon />
                    <Text fontSize="sm">
                      {selectedIds.size} course(s) selected
                      {selectedCoreCount > 0 && (
                        <Text as="span" color="red.600" ml={2}>
                          ({selectedCoreCount} Core - cannot drop)
                        </Text>
                      )}
                    </Text>
                  </HStack>
                  <HStack spacing={2}>
                    <Button
                      size="xs"
                      colorScheme="red"
                      onClick={() => handleBulkAction('DROP')}
                      isDisabled={isBulkDropDisabled}
                    >
                      Drop
                    </Button>
                    <Button
                      size="xs"
                      colorScheme="green"
                      onClick={() => handleBulkAction('REACTIVATE')}
                    >
                      Reactivate
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setSelectedIds(new Set())}
                    >
                      Clear
                    </Button>
                  </HStack>
                </Flex>
              </Alert>
            )}

            {/* Data Table */}
            <Box overflowX="auto" borderWidth="1px" borderRadius="md" bg="white">
              <Table size="sm">
                <Thead bg="gray.50">
                  <Tr>
                    <Th width="40px" textAlign="center">
                      <Checkbox
                        isChecked={selectedIds.size > 0 && data.data.length > 0 && data.data.every(row => selectedIds.has(getRowKey(row)))}
                        isIndeterminate={selectedIds.size > 0 && !data.data.every(row => selectedIds.has(getRowKey(row)))}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(new Set(data.data.map(getRowKey)));
                          } else {
                            setSelectedIds(new Set());
                          }
                        }}
                      />
                    </Th>
                    {viewMode === 'byCourse' && <Th width="30px" />}
                    <Th width="120px">Batch</Th>
                    <Th width="100px">Semester</Th>
                    <Th width="110px">Course Code</Th>
                    <Th width="250px">Title</Th>
                    <Th width="80px">Credits</Th>
                    <Th width="100px">Attribute</Th>
                    <Th width="80px">Headcount</Th>
                    <Th width="90px">
                      <Tooltip label="Headcount this course had in the previous academic year's plan. Blank when no previous plan is linked to this cycle.">
                        <span>Last year</span>
                      </Tooltip>
                    </Th>
                    <Th width="80px">
                      <Tooltip label="This year's headcount minus last year's (+ means more students than last year).">
                        <span>Change</span>
                      </Tooltip>
                    </Th>
                    <Th width="100px">Decision</Th>
                    <Th width="100px">Action</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {isLoading ? (
                    <Tr>
                      <Td colSpan={12} textAlign="center" py={8}>
                        <Spinner size="sm" mr={2} /> Loading courses...
                      </Td>
                    </Tr>
                  ) : data.data.length === 0 ? (
                    <Tr>
                      <Td colSpan={12} textAlign="center" py={8} color="gray.500">
                        No courses found
                      </Td>
                    </Tr>
                  ) : (
                    data.data.map((row) => {
                      const rowKey = getRowKey(row);
                      const isCore = row.alloc_class === 'CORE';
                      const isSelected = selectedIds.has(rowKey);
                      const isExpanded = expandedCourseCodes.has(row.course_code);

                      return (
                        <React.Fragment key={rowKey}>
                          <Tr bg={isSelected ? 'blue.50' : undefined}>
                            <Td textAlign="center">
                              <Checkbox
                                isChecked={isSelected}
                                onChange={(e) => {
                                  const newSet = new Set(selectedIds);
                                  if (e.target.checked) {
                                    newSet.add(rowKey);
                                  } else {
                                    newSet.delete(rowKey);
                                  }
                                  setSelectedIds(newSet);
                                }}
                              />
                            </Td>
                            {viewMode === 'byCourse' && (
                              <Td textAlign="center">
                                <IconButton
                                  size="xs"
                                  variant="ghost"
                                  icon={isExpanded ? <ChevronDownIcon className="h-4 w-4" /> : <ChevronRightIcon className="h-4 w-4" />}
                                  onClick={() => {
                                    const newSet = new Set(expandedCourseCodes);
                                    if (isExpanded) {
                                      newSet.delete(row.course_code);
                                    } else {
                                      newSet.add(row.course_code);
                                    }
                                    setExpandedCourseCodes(newSet);
                                  }}
                                  aria-label="Expand"
                                />
                              </Td>
                            )}
                            <Td>
                              {viewMode === 'byCourse' ? (
                                <Tooltip label={row.batches?.join(', ')}>
                                  <Text fontSize="xs">{row.batch_count} batches</Text>
                                </Tooltip>
                              ) : (
                                <Text fontSize="xs">{row.batch}</Text>
                              )}
                            </Td>
                            <Td>
                              <Text fontSize="xs">{row.semester_norm || '—'}</Text>
                            </Td>
                            <Td>
                              <Text fontSize="xs" fontWeight="bold">{row.course_code}</Text>
                            </Td>
                            <Td>
                              <Tooltip label={row.course_title}>
                                <Text fontSize="xs" noOfLines={1}>{row.course_title}</Text>
                              </Tooltip>
                            </Td>
                            <Td>
                              <Text fontSize="xs">{row.credits || '—'}</Text>
                            </Td>
                            <Td>
                              <Badge fontSize="10px" colorScheme={isCore ? 'purple' : 'pink'}>
                                {row.attribute || '—'}
                              </Badge>
                            </Td>
                            <Td>
                              {(() => {
                                const hc = describeHeadcount(row)
                                return (
                                  <>
                                    {hc.flag ? (
                                      <Tooltip label="Every student in this offering is blocked by a negative prerequisite, so nobody is counted. See the Allocation conflicts for who and why.">
                                        <Badge fontSize="10px" colorScheme="red">{hc.flag}</Badge>
                                      </Tooltip>
                                    ) : (
                                      <Text fontSize="xs" fontWeight="semibold">{hc.value}</Text>
                                    )}
                                    {hc.note && (
                                      <Text fontSize="10px" color={hc.flag ? 'red.600' : 'gray.500'}>{hc.note}</Text>
                                    )}
                                  </>
                                )
                              })()}
                              {row.has_core && row.has_elective && (
                                <Text fontSize="10px" color="gray.500">
                                  Core {row.core_headcount || 0} · Elective {row.elective_headcount || 0}
                                </Text>
                              )}
                            </Td>
                            <Td>
                              <Text fontSize="xs" color="gray.500">{row.prior_headcount ?? '—'}</Text>
                            </Td>
                            <Td>
                              {row.prior_headcount == null ? (
                                <Text fontSize="xs" color="gray.400">—</Text>
                              ) : (
                                <Text fontSize="xs" color={getDeltaColor(row.delta)} fontWeight="semibold">
                                  {getDeltaSign(row.delta)}{row.delta || 0}
                                </Text>
                              )}
                            </Td>
                            <Td>
                              <StatusChip status={row.decision} kind="stage" size="sm" />
                            </Td>
                            <Td>
                              {isCore ? (
                                <Tooltip label="Core courses cannot be dropped (R1)">
                                  <LockClosedIcon className="h-4 w-4 text-gray-400" />
                                </Tooltip>
                              ) : (
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => {
                                    setSelectedIds(new Set([rowKey]));
                                    handleBulkAction(row.decision === 'ACTIVE' ? 'DROP' : 'REACTIVATE');
                                  }}
                                >
                                  {row.decision === 'ACTIVE' ? 'Drop' : 'Reactivate'}
                                </Button>
                              )}
                            </Td>
                          </Tr>
                          {/* Expanded batch rows for byCourse view */}
                          {viewMode === 'byCourse' && isExpanded && row.batches && (
                            <Tr bg="gray.50">
                              <Td colSpan={12} px={0}>
                                <Box pl={8} py={2}>
                                  <Text fontSize="xs" color="gray.500">
                                    Batches: {row.batches.join(', ')}
                                  </Text>
                                </Box>
                              </Td>
                            </Tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </Tbody>
              </Table>
            </Box>

            {/* Pagination */}
            {data.pages > 1 && (
              <Flex justify="center" gap={2}>
                <Button
                  size="sm"
                  isDisabled={currentPage === 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Text fontSize="sm" alignSelf="center">
                  Page {currentPage} of {data.pages} ({data.total} total)
                </Text>
                <Button
                  size="sm"
                  isDisabled={currentPage === data.pages}
                  onClick={() => setCurrentPage(p => Math.min(data.pages, p + 1))}
                >
                  Next
                </Button>
              </Flex>
            )}
          </VStack>
        )}

        {/* Reason Dialog */}
        <ReasonDialog
          isOpen={reasonDialog.isOpen}
          onClose={reasonDialog.onClose}
          onConfirm={handleConfirmAction}
          title={`${pendingAction === 'DROP' ? 'Drop' : 'Reactivate'} Courses`}
          description={`You are about to ${pendingAction?.toLowerCase()} ${selectedIds.size} course(s). This action will be audit-logged.`}
          placeholder="Provide a reason for this action..."
          confirmLabel={`${pendingAction === 'DROP' ? 'Drop' : 'Reactivate'}`}
          confirmColorScheme={pendingAction === 'DROP' ? 'red' : 'green'}
          isLoading={isApplyingAction}
          minChars={isOtherReason ? 3 : 0}
          reasonReadOnly={!isOtherReason}
          reasonValue={isOtherReason ? '' : selectedReason?.label || ''}
          reasonHelpText={isOtherReason
            ? 'Audit-logged. Enter at least 3 characters.'
            : pendingReasonCode
              ? 'The selected reason is recorded as the justification.'
              : 'Select a reason code above.'}
          canConfirm={Boolean(selectedReason)}
        >
          <Select
            size="sm"
            value={pendingReasonCode}
            onChange={(e) => setPendingReasonCode(e.target.value)}
            placeholder="Select reason code"
          >
            <option value="">Select reason code</option>
            {REASON_CODES.map(rc => (
              <option key={rc.value} value={rc.value}>{rc.label}</option>
            ))}
          </Select>
        </ReasonDialog>
      </VStack>
    </Box>
  );
}
