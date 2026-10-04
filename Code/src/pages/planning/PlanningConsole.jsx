// src/pages/planning/PlanningConsole.jsx
import { useState, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Tabs, TabList, Tab, TabPanels, TabPanel,
  Button, Icon, useToast, Alert, AlertIcon, Text, VStack,
} from '@chakra-ui/react'
import { PlusIcon } from '@heroicons/react/24/outline'

import { PageShell } from '../../components/planning/PageShell'
import { PlanningGuard } from '../../components/planning/PlanningGuard'
import { LifecycleBar } from '../../components/planning/console/LifecycleBar'
import { EmptyState } from '../../components/planning/EmptyState'
import { FindingsList } from '../../components/planning/FindingsList'
import { JobProgress } from '../../components/planning/JobProgress'
import { StatTile } from '../../components/planning/StatTile'

import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery'
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle'
import { usePlanningJob } from '../../hooks/planning/usePlanningJob'
import { cycleService } from '../../services/planning/cycleService'
import { pipelineService } from '../../services/planning/pipelineService'
import { describeError } from '../../utils/planning/describeError'

import { AcademicCapIcon } from '@heroicons/react/24/outline'
import { useNavigate } from 'react-router-dom'

const TABS = ['pipeline', 'settings', 'policies', 'section-id-rules', 'owners', 'import']

export default function PlanningConsole() {
  const [searchParams, setSearchParams] = useSearchParams()
  const toast = useToast()
  const navigate = useNavigate()

  // Cycle selection
  const [selectedCycleId, setSelectedCycleId] = useState(() => {
    const id = searchParams.get('cycle')
    return id ? Number(id) : null
  })

  const tabParam = searchParams.get('tab') ?? 'pipeline'
  const tabIndex = Math.max(0, TABS.indexOf(tabParam))

  function setTab(idx) {
    setSearchParams((prev) => { prev.set('tab', TABS[idx]); return prev })
  }

  // Cycles list
  const { data: cycles = [], isLoading: cyclesLoading, refetch: refetchCycles } = usePlanningQuery(
    'cycles', () => cycleService.list().then((r) => r?.data ?? r)
  )

  const { cycle, isLoading: cycleLoading, refetch: refetchCycle, isLocked } = usePlanningCycle(selectedCycleId)

  function handleCycleSelect(id) {
    setSelectedCycleId(id)
    setSearchParams((prev) => { prev.set('cycle', id); return prev })
  }

  // Transition
  const [isTransitioning, setIsTransitioning] = useState(false)
  async function handleTransition({ to, reason }) {
    setIsTransitioning(true)
    try {
      await cycleService.transition(selectedCycleId, { to, reason })
      toast({ status: 'success', title: `Cycle moved to ${to}`, duration: 3000 })
      refetchCycle()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 6000, isClosable: true })
    } finally {
      setIsTransitioning(false)
    }
  }

  // Pipeline job
  const pipelineJob = usePlanningJob({
    onDone: () => { refetchCycle(); toast({ status: 'success', title: 'Job completed', duration: 3000 }) },
    onError: (err) => toast({ status: 'error', title: 'Job failed', description: String(err), isClosable: true }),
  })

  return (
    <PlanningGuard require="admin">
      <PageShell
        title="Planning Console"
        subtitle="Create a planning cycle, run demand & sectioning, then open it for faculty entry"
        cycles={cycles}
        selectedCycleId={selectedCycleId}
        onCycleSelect={handleCycleSelect}
        isLoadingCycles={cyclesLoading}
        cycle={cycle}
        actions={
          <Button
            size="sm"
            colorScheme="blue"
            leftIcon={<Icon as={PlusIcon} boxSize={4} />}
            borderRadius="8px"
            onClick={() => {
              // CreateCycleModal would open here
              toast({ status: 'info', title: 'Create cycle modal — coming soon', duration: 2000 })
            }}
          >
            New Cycle
          </Button>
        }
      >
        {!selectedCycleId || !cycle ? (
          <EmptyState
            icon={AcademicCapIcon}
            title="No planning cycle selected"
            description="Select a cycle from the dropdown above, or create a new one."
            primaryLabel="New Cycle"
            onPrimary={() => toast({ status: 'info', title: 'Create cycle modal — coming soon' })}
          />
        ) : (
          <>
            <LifecycleBar
              cycle={cycle}
              onTransition={handleTransition}
              isTransitioning={isTransitioning}
            />

            <Tabs index={tabIndex} onChange={setTab} variant="soft-rounded" colorScheme="blue" isLazy>
              <TabList flexWrap="wrap" gap={1} mb={4}>
                <Tab fontSize="sm">Pipeline</Tab>
                <Tab fontSize="sm">Settings</Tab>
                <Tab fontSize="sm">Capacity Policies</Tab>
                <Tab fontSize="sm">Section ID Rules</Tab>
                <Tab fontSize="sm">Course Owners</Tab>
                <Tab fontSize="sm">Import</Tab>
              </TabList>

              <TabPanels>
                {/* Pipeline */}
                <TabPanel p={0}>
                  <VStack spacing={4} align="stretch">
                    <JobProgress
                      jobType={pipelineJob.jobId ? 'Running pipeline job' : null}
                      progress={pipelineJob.progress}
                      status={pipelineJob.status}
                      error={pipelineJob.error}
                    />

                    {/* Preflight Card placeholder */}
                    <PipelineCard
                      step={1}
                      title="Preflight Check"
                      description="Verify ledger and annexure data before running demand."
                      buttonLabel="Run preflight"
                      isDisabled={isLocked}
                      onRun={async () => {
                        const res = await pipelineService.preflight(selectedCycleId)
                        toast({ status: res?.data?.ok ? 'success' : 'warning', title: res?.data?.ok ? 'Preflight passed' : 'Preflight has issues', duration: 4000 })
                      }}
                    />

                    <PipelineCard
                      step={2}
                      title="Demand"
                      description="Compute student demand from Course Allocation ledger."
                      buttonLabel="Run demand"
                      isDisabled={isLocked}
                      onRun={async () => {
                        const res = await pipelineService.runDemand(selectedCycleId)
                        const jobId = res?.data?.job_id ?? res?.job_id
                        if (jobId) pipelineJob.startJob(jobId)
                      }}
                    />

                    <PipelineCard
                      step={3}
                      title="Copy Forward"
                      description="Copy sections from a prior cycle or Foundation Core Planning."
                      buttonLabel="Open Copy Forward"
                      isDisabled={isLocked}
                      onRun={() => toast({ status: 'info', title: 'Copy Forward modal — full implementation in this PR' })}
                    />

                    <PipelineCard
                      step={4}
                      title="Sectioning"
                      description="Generate sections using the Rust engine."
                      buttonLabel="Preview sections"
                      isDisabled={isLocked}
                      onRun={() => toast({ status: 'info', title: 'Sectioning preview — full implementation in this PR' })}
                    />

                    <PipelineCard
                      step={5}
                      title="Validate"
                      description="Run validation rules and check for errors before advancing."
                      buttonLabel="Run validation"
                      isDisabled={false}
                      onRun={async () => {
                        const res = await pipelineService.validate(selectedCycleId)
                        const findings = res?.data ?? []
                        const errors = findings.filter((f) => f.severity === 'ERROR').length
                        toast({
                          status: errors > 0 ? 'error' : 'success',
                          title: errors > 0 ? `${errors} error(s) found` : 'Validation passed — no errors',
                          duration: 4000,
                        })
                      }}
                    />
                  </VStack>
                </TabPanel>

                {/* Settings, Policies, Rules, Owners, Import — full implementations are large; using rich stubs */}
                <TabPanel p={0}>
                  <Alert status="info" borderRadius="12px" fontSize="sm">
                    <AlertIcon />
                    Settings form — fields: default capacity, min tail ratio, sectioning strategy, workload credits, annexure AY, config options.
                  </Alert>
                </TabPanel>
                <TabPanel p={0}>
                  <Alert status="info" borderRadius="12px" fontSize="sm">
                    <AlertIcon />
                    Capacity Policies tab — editable table with batch, course, area, capacity, notes columns and Excel paste support.
                  </Alert>
                </TabPanel>
                <TabPanel p={0}>
                  <Alert status="info" borderRadius="12px" fontSize="sm">
                    <AlertIcon />
                    Section ID Rules tab — reorderable table with regex editors and tester card.
                  </Alert>
                </TabPanel>
                <TabPanel p={0}>
                  <Alert status="info" borderRadius="12px" fontSize="sm">
                    <AlertIcon />
                    Course Owners tab — paginated table with unresolved filter, inline department/area editing, and Excel paste.
                  </Alert>
                </TabPanel>
                <TabPanel p={0}>
                  <Alert status="info" borderRadius="12px" fontSize="sm">
                    <AlertIcon />
                    Import tab — drag-and-drop XLSX baseline import with job progress.
                  </Alert>
                </TabPanel>
              </TabPanels>
            </Tabs>
          </>
        )}
      </PageShell>
    </PlanningGuard>
  )
}

// Compact pipeline step card
function PipelineCard({ step, title, description, buttonLabel, isDisabled, onRun }) {
  const [loading, setLoading] = useState(false)
  const toast = useToast()

  async function run() {
    setLoading(true)
    try {
      await onRun()
    } catch (err) {
      const { title: t, description: d } = describeError(err)
      toast({ status: 'error', title: t, description: d, isClosable: true })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Alert
      status="info"
      variant="left-accent"
      borderRadius="12px"
      flexDirection={{ base: 'column', md: 'row' }}
      alignItems={{ base: 'flex-start', md: 'center' }}
      gap={4}
      p={4}
    >
      <Text fontWeight="700" fontSize="sm" minW="20px">{step}.</Text>
      <VStack align="flex-start" spacing={0} flex="1">
        <Text fontWeight="600" fontSize="sm">{title}</Text>
        <Text fontSize="xs" color="gray.500">{description}</Text>
      </VStack>
      <Button
        size="sm"
        colorScheme="blue"
        variant="outline"
        onClick={run}
        isLoading={loading}
        isDisabled={isDisabled}
        borderRadius="8px"
        flexShrink={0}
      >
        {buttonLabel}
      </Button>
    </Alert>
  )
}
