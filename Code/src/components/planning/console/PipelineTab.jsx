// src/components/planning/console/PipelineTab.jsx
import { useState } from 'react'
import { VStack } from '@chakra-ui/react'
import { PreflightCard } from './PreflightCard'
import { DemandCard } from './DemandCard'
import { CopyForwardCard } from './CopyForwardCard'
import { SectioningCard } from './SectioningCard'
import { ValidateCard } from './ValidateCard'

export function PipelineTab({
  cycle,
  cycles = [],
  isLocked,
  onNavigateToTab,
  onRefetchCycle,
}) {
  const [preflightOk, setPreflightOk] = useState(false)

  return (
    <VStack spacing={4} align="stretch" pb={6}>
      {/* Step 1: Preflight */}
      <PreflightCard
        cycleId={cycle?.id}
        isLocked={isLocked}
        onPreflightDone={(res) => setPreflightOk(res?.ok === true)}
      />

      {/* Step 2: Demand */}
      <DemandCard
        cycleId={cycle?.id}
        cycleStatus={cycle?.status}
        preflightOk={preflightOk}
        isLocked={isLocked}
        onNavigateToTab={onNavigateToTab}
        onDemandDone={onRefetchCycle}
      />

      {/* Step 3: Copy Forward */}
      <CopyForwardCard
        cycle={cycle}
        cycles={cycles}
        isLocked={isLocked}
        onCopyForwardDone={onRefetchCycle}
      />

      {/* Step 4: Rust Sectioning */}
      <SectioningCard
        cycleId={cycle?.id}
        isLocked={isLocked}
        onNavigateToTab={onNavigateToTab}
        onSectioningDone={onRefetchCycle}
      />

      {/* Step 5: Validation */}
      <ValidateCard
        cycleId={cycle?.id}
        onValidateDone={onRefetchCycle}
      />
    </VStack>
  )
}
