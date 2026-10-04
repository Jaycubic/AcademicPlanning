// src/pages/planning/PlanningGrid.jsx
import { useState, useCallback, useEffect } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Box, useToast, useDisclosure } from '@chakra-ui/react'

import { PageShell } from '../../components/planning/PageShell'
import { PlanningGuard } from '../../components/planning/PlanningGuard'
import { GridToolbar } from '../../components/planning/grid/GridToolbar'
import { GridStats } from '../../components/planning/grid/GridStats'
import { SectionsTable } from '../../components/planning/grid/SectionsTable'
import { GridFilterDrawer } from '../../components/planning/grid/GridFilterDrawer'

import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery'
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle'
import { useSectionsQuery } from '../../hooks/planning/useSectionsQuery'
import { cycleService } from '../../services/planning/cycleService'
import { gridService } from '../../services/planning/gridService'
import { buildGridParams } from '../../utils/planning/gridParams'

export default function PlanningGrid() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()

  const cycleId = searchParams.get('cycle') ? Number(searchParams.get('cycle')) : null
  const view = searchParams.get('view') ?? 'sections'
  const page = Number(searchParams.get('page') ?? 1)

  const [selectedCycleId, setSelectedCycleId] = useState(cycleId)
  const [search, setSearch] = useState(searchParams.get('q') ?? '')
  const [columnFilters, setColumnFilters] = useState({})
  const [sort, setSort] = useState({ field: null, dir: 'ASC' })
  const [pageSize, setPageSize] = useState(100)
  const [selection, setSelection] = useState(new Set())
  const [isSelectMode, setIsSelectMode] = useState(false)
  const [visibleColumnKeys, setVisibleColumnKeys] = useState(null)

  const filterDrawer = useDisclosure()

  // Cycles list
  const { data: cycles = [], isLoading: cyclesLoading } = usePlanningQuery(
    'cycles', () => cycleService.list().then((r) => r?.data ?? r)
  )
  const { cycle, isLoading: cycleLoading, isLocked, canStructEdit } = usePlanningCycle(selectedCycleId)

  function setView(v) { setSearchParams((p) => { p.set('view', v); return p }) }
  function handleCycleSelect(id) {
    setSelectedCycleId(id)
    setSearchParams((p) => { p.set('cycle', String(id)); return p })
  }

  // Build query params
  const params = buildGridParams({ page, limit: pageSize, sortField: sort.field, sortDir: sort.dir, search, filters: columnFilters })
  // Add offering_id if in URL (from ValidateCard link)
  const offeringId = searchParams.get('offering')
  if (offeringId) params.offering_id = offeringId

  // Sections query
  const { rows, meta, isLoading, error, refetch, patchRow, removeRow } = useSectionsQuery(selectedCycleId, params)

  // Sync cycle from URL on mount
  useEffect(() => {
    if (cycleId && cycleId !== selectedCycleId) setSelectedCycleId(cycleId)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function handleSortChange(field) {
    setSort((prev) => ({
      field,
      dir: prev.field === field && prev.dir === 'ASC' ? 'DESC' : 'ASC',
    }))
  }

  const filterCount = Object.values(columnFilters).filter((v) => v?.length > 0).length

  // Quick-filter chips
  const quickFilters = [
    { key: 'under_capacity', label: 'Under capacity', active: columnFilters.under_capacity === 'true', onClick: () => setColumnFilters((p) => ({ ...p, under_capacity: p.under_capacity === 'true' ? '' : 'true' })) },
    { key: 'needs_resection', label: 'Needs re-section', active: columnFilters.flag === 'needs_resection', onClick: () => setColumnFilters((p) => ({ ...p, flag: p.flag === 'needs_resection' ? '' : 'needs_resection' })) },
    { key: 'owner_unresolved', label: 'Owner unresolved', active: columnFilters.owner_unresolved === 'true', onClick: () => setColumnFilters((p) => ({ ...p, owner_unresolved: p.owner_unresolved === 'true' ? '' : 'true' })) },
    { key: 'section_id_missing', label: 'No section ID', active: columnFilters.section_id_missing === 'true', onClick: () => setColumnFilters((p) => ({ ...p, section_id_missing: p.section_id_missing === 'true' ? '' : 'true' })) },
    { key: 'locked', label: 'Locked', active: columnFilters.locked === 'true', onClick: () => setColumnFilters((p) => ({ ...p, locked: p.locked === 'true' ? '' : 'true' })) },
    { key: 'merged', label: 'Merged', active: columnFilters.merged === 'true', onClick: () => setColumnFilters((p) => ({ ...p, merged: p.merged === 'true' ? '' : 'true' })) },
    { key: 'has_remark', label: 'Has remark', active: columnFilters.has_remark === 'true', onClick: () => setColumnFilters((p) => ({ ...p, has_remark: p.has_remark === 'true' ? '' : 'true' })) },
  ]

  return (
    <PlanningGuard require="admin">
      <PageShell
        title="Planning Grid"
        subtitle="Every section of the cycle, in the same shape as the Excel plan"
        cycles={cycles}
        selectedCycleId={selectedCycleId}
        onCycleSelect={handleCycleSelect}
        isLoadingCycles={cyclesLoading}
        cycle={cycle}
      >
        {/* Zone 2 — Stats */}
        <GridStats meta={meta} isLoading={isLoading} view={view} />

        {/* Zone 3 — Toolbar */}
        <Box mb={4}>
          <GridToolbar
            view={view}
            onViewChange={setView}
            search={search}
            onSearch={setSearch}
            filterCount={filterCount}
            onFiltersOpen={filterDrawer.onOpen}
            onClearAll={() => setColumnFilters({})}
            quickFilters={quickFilters}
            pageSize={pageSize}
            onPageSizeChange={setPageSize}
            visibleColumnKeys={visibleColumnKeys}
            onColumnsChange={setVisibleColumnKeys}
            isSelectMode={isSelectMode}
            onSelectToggle={() => {
              setIsSelectMode((m) => !m)
              if (isSelectMode) setSelection(new Set())
            }}
          />
        </Box>

        {/* Grid */}
        {view === 'sections' ? (
          <SectionsTable
            rows={rows}
            isLoading={isLoading}
            sort={sort}
            onSortChange={handleSortChange}
            selection={isSelectMode ? selection : null}
            onSelectionChange={isSelectMode ? setSelection : null}
            mode="ADMIN"
            visibleColumnKeys={visibleColumnKeys}
            patchRow={patchRow}
            refetch={refetch}
            disabledReason={(row) => isLocked ? 'Cycle is locked' : null}
            onRowClick={(row) => {
              // SectionEditModal would open here
              toast({ status: 'info', title: `Section: ${row.section_id ?? '—'}`, duration: 1500 })
            }}
          />
        ) : (
          <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={8} textAlign="center" color="gray.400" fontSize="sm">
            Offerings view — OfferingsTable coming in this PR
          </Box>
        )}

        {/* Filter Drawer */}
        <GridFilterDrawer
          isOpen={filterDrawer.isOpen}
          onClose={filterDrawer.onClose}
          columnFilters={columnFilters}
          setColumnFilters={setColumnFilters}
          onClearAll={() => setColumnFilters({})}
          getUnique={(col, search) => gridService.unique(selectedCycleId, col, search).then((r) => r?.data ?? [])}
        />
      </PageShell>
    </PlanningGuard>
  )
}
