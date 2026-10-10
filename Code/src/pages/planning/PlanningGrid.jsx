// src/pages/planning/PlanningGrid.jsx
import { useState, useEffect, useMemo } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Box, useToast, useDisclosure } from '@chakra-ui/react'

import { PageShell } from '../../components/planning/PageShell'
import { PlanningGuard } from '../../components/planning/PlanningGuard'
import { GridToolbar } from '../../components/planning/grid/GridToolbar'
import { GridStats } from '../../components/planning/grid/GridStats'
import { SectionsTable } from '../../components/planning/grid/SectionsTable'
import { OfferingsTable } from '../../components/planning/grid/OfferingsTable'
import { GridFilterDrawer } from '../../components/planning/grid/GridFilterDrawer'
import { BulkBar } from '../../components/planning/grid/BulkBar'
import { SectionEditModal } from '../../components/planning/grid/SectionEditModal'
import { OfferingEditModal } from '../../components/planning/grid/OfferingEditModal'
import { ResplitModal } from '../../components/planning/grid/ResplitModal'
import { AddSectionModal } from '../../components/planning/grid/AddSectionModal'
import { MergeModal } from '../../components/planning/grid/MergeModal'
import { UnmergeConfirm } from '../../components/planning/grid/UnmergeConfirm'
import { HistoryDrawer } from '../../components/planning/grid/HistoryDrawer'
import { ConfirmDialog } from '../../components/planning/ConfirmDialog'
import { ExportDialog } from '../../components/planning/reports/ExportDialog'

import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery'
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle'
import { useSectionsQuery } from '../../hooks/planning/useSectionsQuery'
import { useExport } from '../../hooks/planning/useExport'
import { cycleService } from '../../services/planning/cycleService'
import { gridService } from '../../services/planning/gridService'
import { reportService } from '../../services/planning/reportService'
import { downloadBlob } from '../../utils/planning/downloadBlob'
import { buildGridParams } from '../../utils/planning/gridParams'
import { describeError } from '../../utils/planning/describeError'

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
  const exportModal = useDisclosure()
  const exportHook = useExport(selectedCycleId)
  const [isExporting, setIsExporting] = useState(false)

  // Modal states
  const [activeSection, setActiveSection] = useState(null)
  const [isSectionEditOpen, setIsSectionEditOpen] = useState(false)

  const [activeOffering, setActiveOffering] = useState(null)
  const [isOfferingEditOpen, setIsOfferingEditOpen] = useState(false)

  const [resplitTarget, setResplitTarget] = useState(null)
  const [isResplitOpen, setIsResplitOpen] = useState(false)

  const [addSectionTarget, setAddSectionTarget] = useState(null)
  const [isAddSectionOpen, setIsAddSectionOpen] = useState(false)

  const [isMergeOpen, setIsMergeOpen] = useState(false)

  const [unmergeTarget, setUnmergeTarget] = useState(null)
  const [isUnmergeOpen, setIsUnmergeOpen] = useState(false)

  const [historyTarget, setHistoryTarget] = useState(null)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)

  const [cancelTarget, setCancelTarget] = useState(null)
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false)

  const [hardDeleteTarget, setHardDeleteTarget] = useState(null)
  const [isHardDeleteOpen, setIsHardDeleteOpen] = useState(false)

  // Cycles list
  const { data: rawCycles, isLoading: cyclesLoading } = usePlanningQuery(
    'cycles', () => cycleService.list().then((r) => r?.data ?? r)
  )
  const cycles = Array.isArray(rawCycles) ? rawCycles : []
  const { cycle, isLocked, canStructEdit } = usePlanningCycle(selectedCycleId)

  // Offerings list (only fetched when in offerings view)
  const shouldFetchOfferings = view === 'offerings' && !!selectedCycleId
  const { data: offeringsData, isLoading: offeringsLoading, refetch: refetchOfferings } = usePlanningQuery(
    ['offerings', selectedCycleId, view, search, columnFilters],
    () => {
      if (!shouldFetchOfferings) return Promise.resolve({ data: [] })
      const qParams = buildGridParams({ search, filters: columnFilters, page: 1, limit: 500 })
      return gridService.listOffering(selectedCycleId, qParams)
    },
    [selectedCycleId, view, search, columnFilters, shouldFetchOfferings]
  )
  const offerings = offeringsData?.data ?? offeringsData ?? []

  function setView(v) {
    setSearchParams((p) => { p.set('view', v); return p })
  }

  function handleCycleSelect(id) {
    setSelectedCycleId(id)
    setSearchParams((p) => { p.set('cycle', String(id)); return p })
  }

  // Offering ID from URL
  const offeringId = searchParams.get('offering')

  // Build query params for sections (memoized)
  const params = useMemo(() => {
    const p = buildGridParams({
      page,
      limit: pageSize,
      sortField: sort.field,
      sortDir: sort.dir,
      search,
      filters: columnFilters,
    })
    if (offeringId) p.offering_id = offeringId
    return p
  }, [page, pageSize, sort.field, sort.dir, search, columnFilters, offeringId])

  // Sections query
  const { rows, meta, isLoading, refetch, patchRow, removeRow } = useSectionsQuery(selectedCycleId, params)

  // Sync cycle from URL or default to first
  useEffect(() => {
    if (cycleId && cycleId !== selectedCycleId) {
      setSelectedCycleId(cycleId)
    } else if (!selectedCycleId && cycles.length > 0) {
      const active = cycles.find((c) => !c.is_baseline) || cycles[0]
      if (active?.id) {
        setSelectedCycleId(active.id)
        setSearchParams((p) => {
          if (!p.get('cycle')) p.set('cycle', String(active.id))
          return p
        }, { replace: true })
      }
    }
  }, [cycleId, cycles]) // eslint-disable-line react-hooks/exhaustive-deps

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

  // Handlers for section actions
  async function handleToggleLock(row) {
    try {
      const res = await gridService.patchSection(row.section_pk, {
        locked: !row.locked,
        expected_updated_at: row.updated_at,
      })
      toast({ status: 'success', title: row.locked ? 'Section unlocked' : 'Section locked', duration: 2000 })
      patchRow(row.section_pk, res?.data ?? res)
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 4000, isClosable: true })
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return
    try {
      await gridService.cancelSection(cancelTarget.section_pk, { hard: false })
      toast({ status: 'success', title: 'Section cancelled', duration: 2500 })
      refetch()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 4000, isClosable: true })
    } finally {
      setIsCancelConfirmOpen(false)
      setCancelTarget(null)
    }
  }

  async function handleConfirmHardDelete() {
    if (!hardDeleteTarget) return
    try {
      await gridService.cancelSection(hardDeleteTarget.section_pk, { hard: true })
      toast({ status: 'success', title: 'Manual section deleted', duration: 2500 })
      removeRow?.(hardDeleteTarget.section_pk)
      refetch()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 4000, isClosable: true })
    } finally {
      setIsHardDeleteOpen(false)
      setHardDeleteTarget(null)
    }
  }

  // Selected row objects for BulkBar / Merge
  const selectedRowsList = useMemo(() => {
    if (!selection || selection.size === 0) return []
    return rows.filter((r) => selection.has(r.section_pk))
  }, [rows, selection])

  async function handleDirectExport() {
    if (!selectedCycleId) {
      toast({ status: 'warning', title: 'Please select a planning cycle first' })
      return
    }
    setIsExporting(true)
    const toastId = toast({
      title: 'Preparing Excel export...',
      description: 'Generating complete workbook from backend server...',
      status: 'info',
      duration: null,
      isClosable: false,
    })
    try {
      const { blob, filename } = await reportService.downloadDirect(selectedCycleId)
      downloadBlob(blob, filename)
      toast.close(toastId)
      toast({
        status: 'success',
        title: 'Workbook downloaded successfully',
        description: `Saved as ${filename}`,
        duration: 3000,
        isClosable: true,
      })
    } catch (err) {
      toast.close(toastId)
      console.error('[PlanningGrid.handleDirectExport]', err)
      const { title, description } = describeError(err)
      toast({
        status: 'error',
        title: title || 'Export failed',
        description: description || 'Failed to download Excel file from server',
        duration: 4000,
        isClosable: true,
      })
    } finally {
      setIsExporting(false)
    }
  }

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
            page={page}
            totalPages={meta?.pages || 1}
            totalCount={meta?.total || rows.length}
            onPageChange={(newPage) => {
              setSearchParams((p) => {
                p.set('page', String(newPage))
                return p
              })
            }}
            onExport={handleDirectExport}
            isExporting={isExporting}
          />
        </Box>

        {/* Grid View */}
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
            disabledReason={() => (isLocked ? 'Cycle is locked' : null)}
            onRowClick={(row) => {
              setActiveSection(row)
              setIsSectionEditOpen(true)
            }}
            onResplit={(row) => {
              setResplitTarget({
                offeringId: row.offering_id,
                courseCode: row.course_code,
                batch: row.batch,
                demand: row.demand ?? 40,
                capacity: row.capacity ?? 40,
              })
              setIsResplitOpen(true)
            }}
            onAddSection={(row) => {
              setAddSectionTarget({
                offeringId: row.offering_id,
                courseCode: row.course_code,
              })
              setIsAddSectionOpen(true)
            }}
            onMerge={(row) => {
              setIsSelectMode(true)
              setSelection(new Set([row.section_pk]))
              toast({ status: 'info', title: 'Selected section for merge. Select additional sections and click Merge in the bottom bar.', duration: 4000 })
            }}
            onUnmerge={(row) => {
              setUnmergeTarget(row)
              setIsUnmergeOpen(true)
            }}
            onToggleLock={handleToggleLock}
            onCancelSection={(row) => {
              setCancelTarget(row)
              setIsCancelConfirmOpen(true)
            }}
            onHardDelete={(row) => {
              setHardDeleteTarget(row)
              setIsHardDeleteOpen(true)
            }}
            onViewHistory={(row) => {
              setHistoryTarget(row)
              setIsHistoryOpen(true)
            }}
            onOpenOffering={(row) => {
              setView('offerings')
              setSearch(row.course_code)
            }}
          />
        ) : (
          <OfferingsTable
            offerings={offerings}
            isLoading={offeringsLoading}
            canStructEdit={canStructEdit}
            onEditOffering={(offering) => {
              setActiveOffering(offering)
              setIsOfferingEditOpen(true)
            }}
            onResplitOffering={(offering) => {
              setResplitTarget({
                offeringId: offering.id,
                courseCode: offering.course_code,
                batch: offering.batch,
                demand: offering.demand ?? 40,
                capacity: offering.capacity_resolved ?? offering.capacity ?? 40,
              })
              setIsResplitOpen(true)
            }}
            onAddSection={(offering) => {
              setAddSectionTarget({
                offeringId: offering.id,
                courseCode: offering.course_code,
              })
              setIsAddSectionOpen(true)
            }}
            onRefresh={refetchOfferings}
          />
        )}

        {/* Sticky Bulk Action Bar */}
        {isSelectMode && (
          <BulkBar
            selectedCount={selection.size}
            selectedPks={Array.from(selection)}
            onClear={() => setSelection(new Set())}
            onOpenMerge={() => setIsMergeOpen(true)}
            onUpdated={() => {
              setSelection(new Set())
              refetch()
            }}
            isLocked={isLocked}
          />
        )}

        {/* Filter Drawer */}
        <GridFilterDrawer
          isOpen={filterDrawer.isOpen}
          onClose={filterDrawer.onClose}
          columnFilters={columnFilters}
          setColumnFilters={setColumnFilters}
          onClearAll={() => setColumnFilters({})}
          getUnique={(col, s) => gridService.unique(selectedCycleId, col, s).then((r) => r?.data ?? [])}
        />

        {/* Section Edit Modal */}
        <SectionEditModal
          isOpen={isSectionEditOpen}
          onClose={() => {
            setIsSectionEditOpen(false)
            setActiveSection(null)
          }}
          row={activeSection}
          onSaved={(updated) => patchRow(updated.section_pk, updated)}
        />

        {/* Offering Edit Modal */}
        <OfferingEditModal
          isOpen={isOfferingEditOpen}
          onClose={() => {
            setIsOfferingEditOpen(false)
            setActiveOffering(null)
          }}
          offering={activeOffering}
          onSaved={() => {
            refetchOfferings()
            refetch()
          }}
        />

        {/* Resplit Modal */}
        <ResplitModal
          isOpen={isResplitOpen}
          onClose={() => {
            setIsResplitOpen(false)
            setResplitTarget(null)
          }}
          offeringId={resplitTarget?.offeringId}
          courseCode={resplitTarget?.courseCode}
          batch={resplitTarget?.batch}
          demand={resplitTarget?.demand}
          initialCapacity={resplitTarget?.capacity}
          onSplitted={() => {
            refetch()
            if (view === 'offerings') refetchOfferings()
          }}
        />

        {/* Add Section Modal */}
        <AddSectionModal
          isOpen={isAddSectionOpen}
          onClose={() => {
            setIsAddSectionOpen(false)
            setAddSectionTarget(null)
          }}
          offeringId={addSectionTarget?.offeringId}
          courseCode={addSectionTarget?.courseCode}
          onAdded={() => {
            refetch()
            if (view === 'offerings') refetchOfferings()
          }}
        />

        {/* Merge Modal */}
        <MergeModal
          isOpen={isMergeOpen}
          onClose={() => setIsMergeOpen(false)}
          selectedRows={selectedRowsList}
          onMerged={() => {
            setSelection(new Set())
            refetch()
          }}
        />

        {/* Unmerge Confirm */}
        <UnmergeConfirm
          isOpen={isUnmergeOpen}
          onClose={() => {
            setIsUnmergeOpen(false)
            setUnmergeTarget(null)
          }}
          row={unmergeTarget}
          onUnmerged={() => refetch()}
        />

        {/* History Drawer */}
        <HistoryDrawer
          isOpen={isHistoryOpen}
          onClose={() => {
            setIsHistoryOpen(false)
            setHistoryTarget(null)
          }}
          sectionPk={historyTarget?.section_pk}
          sectionId={historyTarget?.section_id}
        />

        {/* Cancel Section Confirmation */}
        <ConfirmDialog
          isOpen={isCancelConfirmOpen}
          onClose={() => {
            setIsCancelConfirmOpen(false)
            setCancelTarget(null)
          }}
          onConfirm={handleConfirmCancel}
          title="Cancel Section"
          body={`Are you sure you want to cancel section ${cancelTarget?.section_id || cancelTarget?.course_code}? Enrolled students will be unassigned.`}
          confirmLabel="Cancel Section"
          tone="danger"
        />

        {/* Hard Delete Manual Section Confirmation */}
        <ConfirmDialog
          isOpen={isHardDeleteOpen}
          onClose={() => {
            setIsHardDeleteOpen(false)
            setHardDeleteTarget(null)
          }}
          onConfirm={handleConfirmHardDelete}
          title="Hard Delete Manual Section"
          body={`This will permanently remove section ${hardDeleteTarget?.section_id || hardDeleteTarget?.course_code} from the database. Type DELETE to confirm.`}
          confirmLabel="Permanently Delete"
          tone="danger"
          requireText="DELETE"
        />
        {/* Export Dialog */}
        <ExportDialog
          isOpen={exportModal.isOpen}
          onClose={exportModal.onClose}
          cycleId={selectedCycleId}
          cycle={cycle}
          isAdmin={true}
          exportHook={exportHook}
        />
      </PageShell>
    </PlanningGuard>
  )
}
