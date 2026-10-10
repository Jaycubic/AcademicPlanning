// src/pages/planning/FacultyAssignment.jsx
// Phase 8 — Full implementation replacing P7 placeholder
import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Box, useToast, useDisclosure, Text, Alert, AlertIcon, HStack, Button, VStack,
  useMediaQuery, Badge,
} from '@chakra-ui/react';
import { LinkIcon } from '@heroicons/react/24/outline';

import { PageShell } from '../../components/planning/PageShell';
import { PlanningGuard } from '../../components/planning/PlanningGuard';
import { SectionsTable } from '../../components/planning/grid/SectionsTable';
import { OfferingsTable } from '../../components/planning/grid/OfferingsTable';
import { GridFilterDrawer } from '../../components/planning/grid/GridFilterDrawer';
import { GridToolbar } from '../../components/planning/grid/GridToolbar';
import { EmptyState } from '../../components/planning/EmptyState';
import { SECTION_COLUMNS } from '../../components/planning/grid/columns';

// Workspace components (Phase 8)
import { SubmissionBar } from '../../components/planning/workspace/SubmissionBar';
import { WorkspaceStats } from '../../components/planning/workspace/WorkspaceStats';
import { DepartmentSwitcher } from '../../components/planning/workspace/DepartmentSwitcher';
import { SubmitDialog } from '../../components/planning/workspace/SubmitDialog';
import { BulkAssignModal } from '../../components/planning/workspace/BulkAssignModal';
import { UnlinkedNamesDrawer } from '../../components/planning/workspace/UnlinkedNamesDrawer';

// Cell renderers (Phase 8)
import { PfNameCell } from '../../components/planning/workspace/cells/PfNameCell';
import { SfNameCell } from '../../components/planning/workspace/cells/SfNameCell';
import { TypeCell } from '../../components/planning/workspace/cells/TypeCell';
import { CreditsCell } from '../../components/planning/workspace/cells/CreditsCell';
import { RemarkCell } from '../../components/planning/workspace/cells/RemarkCell';
import { FeedbackCell } from '../../components/planning/workspace/cells/FeedbackCell';

// Hooks
import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery';
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle';
import { usePlanningScope } from '../../hooks/planning/usePlanningScope';
import { useSectionsQuery } from '../../hooks/planning/useSectionsQuery';
import { useFeedbackMap } from '../../hooks/planning/useFeedbackMap';
import { useSubmission } from '../../hooks/planning/useSubmission';

// Services / utils
import { cycleService } from '../../services/planning/cycleService';
import { gridService } from '../../services/planning/gridService';
import { facultyService } from '../../services/planning/facultyService';
import { lookupService } from '../../services/planning/lookupService';
import { workflowService } from '../../services/planning/workflowService';
import { buildGridParams } from '../../utils/planning/gridParams';
import { canEditFaculty, canSubmit as canSubmitCheck } from '../../utils/planning/editPermissions';
import { UserGroupIcon } from '@heroicons/react/24/outline';

const FACULTY_VISIBLE_KEYS = [
  'batch', 'semester', 'course_code', 'course_title', 'credits',
  'section_id', 'capacity', 'area',
  'pf_type', 'pf_name', 'pf_credits', 'pf_feedback',
  'sf_name', 'sf_type', 'sf_credits', 'remark',
];

const EXTRA_FEEDBACK_COLUMN = {
  key: 'pf_feedback', label: 'PF Feedback', width: 120, defaultVisible: true,
};

const COLUMNS_OVERRIDE = [...SECTION_COLUMNS, EXTRA_FEEDBACK_COLUMN];

const CELL_RENDERERS = {
  pf_name: PfNameCell,
  sf_name: SfNameCell,
  pf_type: TypeCell('PRIMARY'),
  sf_type: TypeCell('SECONDARY'),
  pf_credits: CreditsCell('PRIMARY'),
  sf_credits: CreditsCell('SECONDARY'),
  remark: RemarkCell,
  pf_feedback: FeedbackCell,
};

export default function FacultyAssignment() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [isMobile] = useMediaQuery('(max-width: 768px)');

  const filterDrawer = useDisclosure();
  const submitDialog = useDisclosure();
  const bulkModal = useDisclosure();
  const unlinkedDrawer = useDisclosure();

  const cycleId = searchParams.get('cycle') ? Number(searchParams.get('cycle')) : null;
  const deptParam = searchParams.get('dept') ? Number(searchParams.get('dept')) : null;
  const view = searchParams.get('view') ?? 'sections';

  const [selectedCycleId, setSelectedCycleId] = useState(cycleId);
  const [selectedDeptId, setSelectedDeptId] = useState(deptParam);
  const [search, setSearch] = useState('');
  const [columnFilters, setColumnFilters] = useState({});
  const [sort, setSort] = useState({ field: null, dir: 'ASC' });
  const [pageSize, setPageSize] = useState(100);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selection, setSelection] = useState(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [allDepartments, setAllDepartments] = useState([]);
  const [unlinkedCount, setUnlinkedCount] = useState(0);

  const { data: rawCycles, isLoading: cyclesLoading } = usePlanningQuery(
    'cycles', () => cycleService.list().then((r) => r?.data ?? r)
  );
  const cycles = Array.isArray(rawCycles) ? rawCycles : [];
  const { cycle } = usePlanningCycle(selectedCycleId);
  const { scope } = usePlanningScope();
  const { submission, refresh: refreshSubmission } = useSubmission(selectedCycleId, selectedDeptId);

  // Load department list for admin
  useEffect(() => {
    if (scope?.is_admin) {
      lookupService.departments().then((r) => setAllDepartments(Array.isArray(r) ? r : (r?.data ?? []))).catch(() => {});
    }
  }, [scope?.is_admin]);

  // Auto-select department for single-dept users
  useEffect(() => {
    if (!scope) return;
    if (!scope.is_admin && scope.departments?.length === 1 && !selectedDeptId) {
      const d = scope.departments[0];
      setSelectedDeptId(d.id);
    }
  }, [scope, selectedDeptId]);

  // Unlinked count badge
  useEffect(() => {
    if (!selectedCycleId) return;
    facultyService.unlinked({ cycle_id: selectedCycleId, limit: 1 })
      .then((res) => setUnlinkedCount(res?.meta?.total ?? 0))
      .catch(() => {});
  }, [selectedCycleId]);

  const departments = scope?.is_admin ? allDepartments : (scope?.departments ?? []);

  const params = buildGridParams({
    sortField: sort.field,
    sortDir: sort.dir,
    search,
    filters: { ...columnFilters, department_id: selectedDeptId },
    limit: pageSize,
  });

  function setView(v) {
    setSearchParams((p) => { p.set('view', v); return p; });
  }

  const { rows, meta, isLoading, refetch, patchRow } = useSectionsQuery(selectedCycleId, params);
  const { feedbackMap } = useFeedbackMap(rows);

  // Offerings list (when in offerings view)
  const shouldFetchOfferings = view === 'offerings' && !!selectedCycleId;
  const { data: offeringsData, isLoading: offeringsLoading, refetch: refetchOfferings } = usePlanningQuery(
    ['offerings', selectedCycleId, view, search, columnFilters, selectedDeptId],
    () => {
      if (!shouldFetchOfferings) return Promise.resolve({ data: [] });
      const qParams = buildGridParams({
        search,
        filters: { ...columnFilters, department_id: selectedDeptId },
        page: 1,
        limit: 500,
      });
      return gridService.listOffering(selectedCycleId, qParams);
    },
    [selectedCycleId, view, search, columnFilters, selectedDeptId, shouldFetchOfferings]
  );
  const offerings = offeringsData?.data ?? offeringsData ?? [];

  const ctx = { cycle, scope, department: selectedDeptId, feedbackMap, toast };

  const submissionStatus = submission?.status ?? 'OPEN';
  const isReadOnly = submissionStatus === 'SUBMITTED' || submissionStatus === 'APPROVED';

  const { allowed: submitAllowed } = canSubmitCheck({
    scope, cycle, submission, departmentId: selectedDeptId,
  });

  const selectedRows = rows.filter((r) => selection.has(r.section_pk));

  function setDept(id) {
    setSelectedDeptId(id);
    setSearchParams((p) => { if (id) p.set('dept', id); else p.delete('dept'); return p; });
  }

  function setCycle(id) {
    setSelectedCycleId(id);
    setSearchParams((p) => { p.set('cycle', id); return p; });
  }

  async function handleSubmit(note) {
    setIsSubmitting(true);
    try {
      await workflowService.submit(selectedCycleId, selectedDeptId, { note });
      toast({ status: 'success', title: 'Plan submitted for review', duration: 4000 });
      submitDialog.onClose();
      refreshSubmission();
    } catch (err) {
      toast({ status: 'error', title: 'Failed to submit', description: err?.message, duration: 6000 });
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!selectedCycleId) {
    return (
      <PlanningGuard require="planner">
        <PageShell
          title="Faculty Assignment"
          subtitle="Assign primary and secondary faculty for your department's sections"
          cycles={cycles}
          selectedCycleId={selectedCycleId}
          onCycleSelect={setCycle}
          isLoadingCycles={cyclesLoading}
          cycle={cycle}
        >
          <EmptyState
            icon={UserGroupIcon}
            title="Select a planning cycle"
            description="Use the cycle switcher above to select a cycle, then choose your department."
          />
        </PageShell>
      </PlanningGuard>
    );
  }

  if (departments.length === 0 && !scope?.is_admin) {
    return (
      <PlanningGuard require="planner">
        <PageShell title="Faculty Assignment" subtitle="" cycles={cycles} selectedCycleId={selectedCycleId} onCycleSelect={setCycle} cycle={cycle}>
          <EmptyState
            icon={UserGroupIcon}
            title="No departments assigned"
            description="Ask an administrator to link your e-mail to a department (HOD)."
          />
        </PageShell>
      </PlanningGuard>
    );
  }

  return (
    <PlanningGuard require="planner">
      <PageShell
        title="Faculty Assignment"
        subtitle="Assign primary and secondary faculty for your department's sections"
        cycles={cycles}
        selectedCycleId={selectedCycleId}
        onCycleSelect={setCycle}
        isLoadingCycles={cyclesLoading}
        cycle={cycle}
      >
        {/* Admin banner */}
        {scope?.is_admin && (
          <Alert status="info" borderRadius="xl" mb={3} fontSize="sm" py={2}>
            <AlertIcon />
            Editing as administrator
          </Alert>
        )}

        {/* Returned banner */}
        {submissionStatus === 'RETURNED' && (
          <Alert status="error" borderRadius="xl" mb={3} fontSize="sm">
            <AlertIcon />
            <Text>
              <strong>Returned by Dean</strong>
              {submission?.review_note ? ` — ${submission.review_note}` : ''}
            </Text>
          </Alert>
        )}

        {/* Mobile read-only banner */}
        {isMobile && (
          <Alert status="warning" borderRadius="xl" mb={3} fontSize="sm" py={2}>
            <AlertIcon />
            Use a laptop to edit faculty assignments.
          </Alert>
        )}

        {/* Department switcher */}
        <DepartmentSwitcher
          departments={departments}
          value={selectedDeptId}
          onChange={setDept}
          isAdmin={scope?.is_admin}
        />

        {/* Submission bar */}
        <SubmissionBar
          submission={submission}
          onSubmitClick={submitDialog.onOpen}
          canSubmit={!isMobile && submitAllowed}
          isLoading={isSubmitting}
          cycle={cycle}
        />

        {/* Stats */}
        <WorkspaceStats submission={submission} isLoading={isLoading} />

        {/* Toolbar */}
        <Box mb={3}>
          <GridToolbar
            view={view}
            onViewChange={setView}
            search={search}
            onSearch={setSearch}
            filterCount={Object.values(columnFilters).filter((v) => v?.length > 0).length}
            onFiltersOpen={filterDrawer.onOpen}
            onClearAll={() => setColumnFilters({})}
            quickFilters={[
              { key: 'missing', label: 'Missing primary', active: columnFilters.faculty_status === 'missing', onClick: () => setColumnFilters((p) => ({ ...p, faculty_status: p.faculty_status === 'missing' ? '' : 'missing' })) },
              { key: 'tbd', label: 'TBD', active: columnFilters.faculty_status === 'tbd', onClick: () => setColumnFilters((p) => ({ ...p, faculty_status: p.faculty_status === 'tbd' ? '' : 'tbd' })) },
              { key: 'remark', label: 'No remark', active: columnFilters.has_remark === 'false', onClick: () => setColumnFilters((p) => ({ ...p, has_remark: p.has_remark === 'false' ? '' : 'false' })) },
            ]}
            pageSize={pageSize}
            onPageSizeChange={setPageSize}
            isSelectMode={isSelectMode}
            onSelectToggle={() => { setIsSelectMode((v) => !v); setSelection(new Set()); }}
            extraActions={
              <HStack spacing={2}>
                {unlinkedCount > 0 && (
                  <Button
                    size="sm"
                    leftIcon={<LinkIcon width={14} />}
                    variant="outline"
                    colorScheme="orange"
                    onClick={unlinkedDrawer.onOpen}
                  >
                    Fix unlinked names
                    <Badge ml={1} colorScheme="orange" variant="solid" borderRadius="full" fontSize="2xs">
                      {unlinkedCount}
                    </Badge>
                  </Button>
                )}
                {isSelectMode && selection.size > 0 && (
                  <Button size="sm" colorScheme="blue" onClick={bulkModal.onOpen}>
                    Assign faculty to {selection.size} selected…
                  </Button>
                )}
              </HStack>
            }
          />
        </Box>

        {/* Sections or Offerings grid */}
        {view === 'sections' ? (
          <SectionsTable
            rows={rows}
            isLoading={isLoading}
            sort={sort}
            onSortChange={(f) => setSort((p) => ({ field: f, dir: p.field === f && p.dir === 'ASC' ? 'DESC' : 'ASC' }))}
            mode="FACULTY"
            visibleColumnKeys={FACULTY_VISIBLE_KEYS}
            columnsOverride={COLUMNS_OVERRIDE}
            cellRenderers={CELL_RENDERERS}
            patchRow={patchRow}
            refetch={refetch}
            ctx={ctx}
            selection={isSelectMode ? selection : undefined}
            onSelectionChange={isSelectMode ? setSelection : undefined}
            disabledReason={(row) => {
              if (isMobile) return 'Use a laptop to edit faculty assignments';
              const { reason } = canEditFaculty({ scope, cycle, submission, departmentId: row.department_id });
              return reason;
            }}
            rowActions={(row) => [
              {
                key: 'copy-offering',
                label: 'Copy faculty to all sections of this course',
                onClick: () => {
                  // bulk-assign fill_empty for the offering's sections
                },
              },
              {
                key: 'clear',
                label: 'Clear faculty',
                onClick: () => {},
              },
              {
                key: 'feedback',
                label: 'View faculty feedback',
                isDisabled: !row.pf_faculty_id,
              },
            ]}
          />
        ) : (
          <OfferingsTable
            offerings={offerings}
            isLoading={offeringsLoading}
            sort={sort}
            onSortChange={(f) => setSort((p) => ({ field: f, dir: p.field === f && p.dir === 'ASC' ? 'DESC' : 'ASC' }))}
            disabledReason={() => null}
            refetch={refetchOfferings}
            onRowClick={(offering) => {
              setSearch(offering.course_code);
              setView('sections');
            }}
          />
        )}

        {/* Filter drawer */}
        <GridFilterDrawer
          isOpen={filterDrawer.isOpen}
          onClose={filterDrawer.onClose}
          columnFilters={columnFilters}
          setColumnFilters={setColumnFilters}
          onClearAll={() => setColumnFilters({})}
          getUnique={(col, s) => gridService.unique(selectedCycleId, col, s).then((r) => r?.data ?? [])}
        />

        {/* Submit dialog */}
        <SubmitDialog
          isOpen={submitDialog.isOpen}
          onClose={submitDialog.onClose}
          cycleId={selectedCycleId}
          departmentId={selectedDeptId}
          onSubmit={handleSubmit}
          isSubmitting={isSubmitting}
        />

        {/* Bulk assign modal */}
        <BulkAssignModal
          isOpen={bulkModal.isOpen}
          onClose={bulkModal.onClose}
          selectedRows={selectedRows}
          cycleId={selectedCycleId}
          departmentId={selectedDeptId}
          feedbackMap={feedbackMap}
          scope={scope}
          onDone={() => { refetch(); setSelection(new Set()); setIsSelectMode(false); }}
        />

        {/* Unlinked names drawer */}
        <UnlinkedNamesDrawer
          isOpen={unlinkedDrawer.isOpen}
          onClose={unlinkedDrawer.onClose}
          cycleId={selectedCycleId}
          feedbackMap={feedbackMap}
          scope={scope}
          onLinked={() => {
            refetch();
            facultyService.unlinked({ cycle_id: selectedCycleId, limit: 1 })
              .then((res) => setUnlinkedCount(res?.meta?.total ?? 0))
              .catch(() => {});
          }}
        />
      </PageShell>
    </PlanningGuard>
  );
}
