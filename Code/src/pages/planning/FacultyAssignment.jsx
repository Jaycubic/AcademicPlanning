// src/pages/planning/FacultyAssignment.jsx
// Phase 8 replaces this body via the documented extension props.
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Box, useToast, useDisclosure, Text, Alert, AlertIcon } from '@chakra-ui/react'

import { PageShell } from '../../components/planning/PageShell'
import { PlanningGuard } from '../../components/planning/PlanningGuard'
import { SectionsTable } from '../../components/planning/grid/SectionsTable'
import { GridFilterDrawer } from '../../components/planning/grid/GridFilterDrawer'
import { GridToolbar } from '../../components/planning/grid/GridToolbar'
import { EmptyState } from '../../components/planning/EmptyState'

import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery'
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle'
import { usePlanningScope } from '../../hooks/planning/usePlanningScope'
import { useSectionsQuery } from '../../hooks/planning/useSectionsQuery'
import { useFeedbackMap } from '../../hooks/planning/useFeedbackMap'
import { useSubmission } from '../../hooks/planning/useSubmission'

import { cycleService } from '../../services/planning/cycleService'
import { gridService } from '../../services/planning/gridService'
import { buildGridParams } from '../../utils/planning/gridParams'
import { UserGroupIcon } from '@heroicons/react/24/outline'

export default function FacultyAssignment() {
  const [searchParams, setSearchParams] = useSearchParams()
  const toast = useToast()
  const filterDrawer = useDisclosure()

  const cycleId = searchParams.get('cycle') ? Number(searchParams.get('cycle')) : null
  const deptId = searchParams.get('dept') ? Number(searchParams.get('dept')) : null

  const [selectedCycleId, setSelectedCycleId] = useState(cycleId)
  const [selectedDeptId, setSelectedDeptId] = useState(deptId)
  const [search, setSearch] = useState('')
  const [columnFilters, setColumnFilters] = useState({})
  const [sort, setSort] = useState({ field: null, dir: 'ASC' })

  const { data: cycles = [], isLoading: cyclesLoading } = usePlanningQuery(
    'cycles', () => cycleService.list().then((r) => r?.data ?? r)
  )
  const { cycle } = usePlanningCycle(selectedCycleId)
  const { scope } = usePlanningScope()
  const { submission } = useSubmission(selectedCycleId, selectedDeptId)

  const params = buildGridParams({ sortField: sort.field, sortDir: sort.dir, search, filters: { ...columnFilters, department_id: selectedDeptId } })
  const { rows, meta, isLoading, refetch, patchRow } = useSectionsQuery(selectedCycleId, params)
  const { feedbackMap } = useFeedbackMap(rows)

  const ctx = { cycle, scope, department: selectedDeptId, feedbackMap }

  // P7 FACULTY columns (visible subset per spec)
  const FACULTY_VISIBLE_KEYS = [
    'batch', 'semester', 'course_code', 'course_title', 'credits',
    'section_id', 'capacity', 'area',
    'pf_type', 'pf_name', 'pf_credits',
    'sf_name', 'sf_type', 'sf_credits', 'remark',
  ]

  const departments = scope?.is_admin
    ? [] // admin: all departments from lookupService
    : (scope?.departments ?? [])

  if (!selectedCycleId) {
    return (
      <PlanningGuard require="planner">
        <PageShell
          title="Faculty Assignment"
          subtitle="Assign primary and secondary faculty for your department's sections"
          cycles={cycles}
          selectedCycleId={selectedCycleId}
          onCycleSelect={(id) => { setSelectedCycleId(id); setSearchParams((p) => { p.set('cycle', id); return p }) }}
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
    )
  }

  return (
    <PlanningGuard require="planner">
      <PageShell
        title="Faculty Assignment"
        subtitle="Assign primary and secondary faculty for your department's sections"
        cycles={cycles}
        selectedCycleId={selectedCycleId}
        onCycleSelect={(id) => { setSelectedCycleId(id); setSearchParams((p) => { p.set('cycle', id); return p }) }}
        isLoadingCycles={cyclesLoading}
        cycle={cycle}
      >
        {/* Submission status banner */}
        {submission?.status === 'RETURNED' && (
          <Alert status="error" borderRadius="12px" mb={3} fontSize="sm">
            <AlertIcon />
            <Text><strong>Returned by Dean</strong> — {submission.review_note}</Text>
          </Alert>
        )}
        {submission?.status === 'SUBMITTED' && (
          <Alert status="info" borderRadius="12px" mb={3} fontSize="sm">
            <AlertIcon />
            Submitted. Editing is locked until the Dean responds.
          </Alert>
        )}

        <Box mb={3}>
          <GridToolbar
            view="sections"
            onViewChange={() => {}}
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
            pageSize={100}
            onPageSizeChange={() => {}}
            isSelectMode={false}
            onSelectToggle={() => {}}
          />
        </Box>

        <SectionsTable
          rows={rows}
          isLoading={isLoading}
          sort={sort}
          onSortChange={(f) => setSort((p) => ({ field: f, dir: p.field === f && p.dir === 'ASC' ? 'DESC' : 'ASC' }))}
          mode="FACULTY"
          visibleColumnKeys={FACULTY_VISIBLE_KEYS}
          patchRow={patchRow}
          refetch={refetch}
          ctx={ctx}
          disabledReason={(row) => {
            const isSub = submission?.status === 'SUBMITTED' || submission?.status === 'APPROVED'
            return isSub ? 'Department plan is submitted' : null
          }}
          // P8 will register cellRenderers via CELL_RENDERERS or cellRenderers prop
        />

        <GridFilterDrawer
          isOpen={filterDrawer.isOpen}
          onClose={filterDrawer.onClose}
          columnFilters={columnFilters}
          setColumnFilters={setColumnFilters}
          onClearAll={() => setColumnFilters({})}
          getUnique={(col, s) => gridService.unique(selectedCycleId, col, s).then((r) => r?.data ?? [])}
        />
      </PageShell>
    </PlanningGuard>
  )
}
