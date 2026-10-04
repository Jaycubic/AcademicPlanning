// src/pages/planning/DeanReview.jsx
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Box, Text, VStack } from '@chakra-ui/react'

import { PageShell } from '../../components/planning/PageShell'
import { PlanningGuard } from '../../components/planning/PlanningGuard'
import { EmptyState } from '../../components/planning/EmptyState'

import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery'
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle'
import { usePlanningScope } from '../../hooks/planning/usePlanningScope'

import { cycleService } from '../../services/planning/cycleService'
import { ClipboardDocumentCheckIcon } from '@heroicons/react/24/outline'

/**
 * Dean Review page — Phase 8 replaces this stub body.
 * The shell, guard, and API services are P7's contribution.
 */
export default function DeanReview() {
  const [searchParams, setSearchParams] = useSearchParams()
  const cycleId = searchParams.get('cycle') ? Number(searchParams.get('cycle')) : null
  const [selectedCycleId, setSelectedCycleId] = useState(cycleId)

  const { data: cycles = [], isLoading: cyclesLoading } = usePlanningQuery(
    'cycles', () => cycleService.list().then((r) => r?.data ?? r)
  )
  const { cycle } = usePlanningCycle(selectedCycleId)
  const { scope } = usePlanningScope()

  const canReview = scope?.is_admin || scope?.can?.review || (scope?.schools?.length > 0)

  return (
    <PlanningGuard require="planner">
      <PageShell
        title="Dean Review"
        subtitle="Review department plans, send them back, or approve"
        cycles={cycles}
        selectedCycleId={selectedCycleId}
        onCycleSelect={(id) => { setSelectedCycleId(id); setSearchParams((p) => { p.set('cycle', id); return p }) }}
        isLoadingCycles={cyclesLoading}
        cycle={cycle}
      >
        {!canReview ? (
          <EmptyState
            icon={ClipboardDocumentCheckIcon}
            title="Dean review access required"
            description="Dean review is available to school Deans and administrators."
          />
        ) : (
          <EmptyState
            icon={ClipboardDocumentCheckIcon}
            title="Dean Review"
            description="Select a cycle to review department submissions, approve or return plans."
          />
        )}
      </PageShell>
    </PlanningGuard>
  )
}
