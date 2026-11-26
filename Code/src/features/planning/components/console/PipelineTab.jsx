// src/components/planning/console/PipelineTab.jsx
import { useState } from 'react'
import { VStack } from '@chakra-ui/react'
import { DirectGenerateCard } from './DirectGenerateCard'
import { PreflightCard } from './PreflightCard'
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
      {/* Primary: Direct Synchronous Generation (§2, §7) */}
      <DirectGenerateCard
        cycle={cycle}
        isLocked={isLocked}
        onGenerated={onRefetchCycle}
      />

      {/* Preflight Diagnostics */}
      <PreflightCard
        cycleId={cycle?.id}
        isLocked={isLocked}
        onPreflightDone={(res) => setPreflightOk(res?.ok === true)}
      />

      {/* Validation Catalogue */}
      <ValidateCard
        cycleId={cycle?.id}
        onValidateDone={onRefetchCycle}
      />
    </VStack>
  )
}
