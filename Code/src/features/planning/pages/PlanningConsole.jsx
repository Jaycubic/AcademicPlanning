// src/pages/planning/PlanningConsole.jsx
import { useState, useEffect } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import {
  Tabs, TabList, Tab, TabPanels, TabPanel,
  Button, Icon, useToast, useDisclosure,
} from '@chakra-ui/react'
import { PlusIcon, TrashIcon, AcademicCapIcon } from '@heroicons/react/24/outline'

import { PageShell } from '../components/PageShell'
import { PlanningGuard } from '../components/PlanningGuard'
import { LifecycleBar } from '../components/console/LifecycleBar'
import { EmptyState } from '../components/EmptyState'
import { CreateCycleModal } from '../components/console/CreateCycleModal'
import { DeleteCycleModal } from '../components/console/DeleteCycleModal'
import { PipelineTab } from '../components/console/PipelineTab'
import { SettingsTab } from '../components/console/SettingsTab'
import { PoliciesTab } from '../components/console/PoliciesTab'
import { SectionIdRulesTab } from '../components/console/SectionIdRulesTab'
import { OwnershipTab } from '../components/console/OwnershipTab'
import { ImportTab } from '../components/console/ImportTab'

import { usePlanningQuery } from '../../../hooks/planning/usePlanningQuery'
import { usePlanningCycle } from '../hooks/usePlanningCycle'
import { cycleService } from '../../../services/planning/cycleService'
import { describeError } from '../../../utils/planning/describeError'

const TABS = ['pipeline', 'settings', 'policies', 'section-id-rules', 'ownership', 'import']

export default function PlanningConsole() {
  const [searchParams, setSearchParams] = useSearchParams()
  const toast = useToast()
  const navigate = useNavigate()
  const createModal = useDisclosure()
  const deleteModal = useDisclosure()

  // Cycle selection
  const [selectedCycleId, setSelectedCycleId] = useState(() => {
    const id = searchParams.get('cycle')
    return id ? Number(id) : null
  })

  const rawTab = searchParams.get('tab') ?? 'pipeline'
  const tabParam = rawTab === 'owners' ? 'ownership' : rawTab
  const tabIndex = Math.max(0, TABS.indexOf(tabParam))

  function setTab(idx) {
    setSearchParams((prev) => { prev.set('tab', TABS[idx]); return prev })
  }

  function handleNavigateToTab(tabName, extraParams = {}) {
    setSearchParams((prev) => {
      prev.set('tab', tabName)
      for (const [k, v] of Object.entries(extraParams)) {
        prev.set(k, v)
      }
      return prev
    })
  }

  // Cycles list
  const { data: rawCycles, isLoading: cyclesLoading, refetch: refetchCycles } = usePlanningQuery(
    'cycles', () => cycleService.list().then((r) => r?.data ?? r)
  )
  const cycles = Array.isArray(rawCycles) ? rawCycles : []

  const { cycle, refetch: refetchCycle, isLocked } = usePlanningCycle(selectedCycleId)

  // Auto-select latest cycle if none selected
  useEffect(() => {
    if (!selectedCycleId && cycles.length > 0) {
      const active = cycles.find((c) => !c.is_baseline) || cycles[0]
      if (active?.id) {
        setSelectedCycleId(active.id)
      }
    }
  }, [selectedCycleId, cycles])

  function handleCycleSelect(id) {
    setSelectedCycleId(id)
    setSearchParams((prev) => { prev.set('cycle', String(id)); return prev })
  }

  function handleCycleCreated(newId) {
    refetchCycles()
    if (newId) {
      handleCycleSelect(newId)
    }
  }

  function handleCycleDeleted(deletedId) {
    toast({ status: 'success', title: 'Plan deleted', duration: 3000 })
    setSelectedCycleId(null)
    setSearchParams((prev) => { prev.delete('cycle'); return prev })
    refetchCycles()
    if (deletedId === selectedCycleId) refetchCycle?.()
  }

  // Transition
  const [isTransitioning, setIsTransitioning] = useState(false)
  async function handleTransition({ to, reason }) {
    setIsTransitioning(true)
    try {
      await cycleService.transition(selectedCycleId, { to, reason })
      toast({ status: 'success', title: `Cycle moved to ${to}`, duration: 3000 })
      refetchCycle()
      refetchCycles()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 6000, isClosable: true })
    } finally {
      setIsTransitioning(false)
    }
  }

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
          <>
            {cycle && (
              <Button
                size="sm"
                variant="outline"
                colorScheme="red"
                leftIcon={<Icon as={TrashIcon} boxSize={4} />}
                borderRadius="8px"
                mr={2}
                onClick={deleteModal.onOpen}
              >
                Delete Plan
              </Button>
            )}
            <Button
              size="sm"
              colorScheme="blue"
              leftIcon={<Icon as={PlusIcon} boxSize={4} />}
              borderRadius="8px"
              onClick={createModal.onOpen}
            >
              Create Plan
            </Button>
          </>
        }
      >
        {!selectedCycleId || !cycle ? (
          <EmptyState
            icon={AcademicCapIcon}
            title="No plan selected"
            description="Select a plan from the dropdown above, or create a new one to begin planning."
            primaryLabel="Create Plan"
            onPrimary={createModal.onOpen}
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
                <Tab fontSize="sm">Course Ownership</Tab>
                <Tab fontSize="sm">Import</Tab>
              </TabList>

              <TabPanels>
                {/* 1. Pipeline */}
                <TabPanel p={0}>
                  <PipelineTab
                    cycle={cycle}
                    cycles={cycles}
                    isLocked={isLocked}
                    onNavigateToTab={handleNavigateToTab}
                    onRefetchCycle={refetchCycle}
                  />
                </TabPanel>

                {/* 2. Settings */}
                <TabPanel p={0}>
                  <SettingsTab
                    cycle={cycle}
                    isLocked={isLocked}
                    onCycleUpdated={refetchCycle}
                  />
                </TabPanel>

                {/* 3. Capacity Policies */}
                <TabPanel p={0}>
                  <PoliciesTab
                    cycle={cycle}
                    isLocked={isLocked}
                    onNavigateToTab={handleNavigateToTab}
                  />
                </TabPanel>

                {/* 4. Section ID Rules */}
                <TabPanel p={0}>
                  <SectionIdRulesTab />
                </TabPanel>

                {/* 5. Course Ownership */}
                <TabPanel p={0}>
                  <OwnershipTab cycle={cycle} />
                </TabPanel>

                {/* 6. Import */}
                <TabPanel p={0}>
                  <ImportTab cycle={cycle} />
                </TabPanel>
              </TabPanels>
            </Tabs>
          </>
        )}

        <DeleteCycleModal
          isOpen={deleteModal.isOpen}
          onClose={deleteModal.onClose}
          cycle={cycle}
          onDeleted={handleCycleDeleted}
        />
        <CreateCycleModal
          isOpen={createModal.isOpen}
          onClose={createModal.onClose}
          cycles={cycles}
          onCycleCreated={handleCycleCreated}
        />
      </PageShell>
    </PlanningGuard>
  )
}
