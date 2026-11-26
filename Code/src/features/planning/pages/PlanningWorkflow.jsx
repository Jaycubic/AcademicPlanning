// Code/src/pages/planning/PlanningWorkflow.jsx
import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { useSearchParams, useNavigate, useParams } from 'react-router-dom';
import { getStageKeyFromSlug, getStageSlug } from '../components/workflow/stageRoutes';
import {
  Box,
  Flex,
  Spinner,
  Center,
  Text,
  useToast,
  useDisclosure,
} from '@chakra-ui/react';

import { PageShell } from '../components/PageShell';
import { StageRail } from '../../../components/planning/workflow/StageRail';
import { StageHeader } from '../../../components/planning/workflow/StageHeader';
import { StageGateBanner } from '../../../components/planning/workflow/StageGateBanner';
import { ReasonDialog } from '../../../components/planning/workflow/ReasonDialog';
import { ReopenStageDialog } from '../../../components/planning/workflow/ReopenStageDialog';
import { notifyPlanningError } from '../../../utils/planningToast';

import { workflowStageService } from '../../../services/planning/workflowStageService';
import { cycleService } from '../../../services/planning/cycleService';
import { usePlanningQuery } from '../../../hooks/planning/usePlanningQuery';

// Lazy-loaded stage components
const SetupStage = lazy(() => import('./workflow/stages/SetupStage'));
const AllocationStage = lazy(() => import('./workflow/stages/AllocationStage'));
const CourseReviewStage = lazy(() => import('./workflow/stages/CourseReviewStage'));
const ElectiveSelectionPanel = lazy(() =>
  import('../../../components/planning/workflow/allocation/ElectiveSelectionPanel')
    .then(module => ({ default: module.ElectiveSelectionPanel }))
);
const CapacityStage = lazy(() => import('./workflow/stages/CapacityStage'));
const SectioningStage = lazy(() => import('./workflow/stages/SectioningStage'));
const FacultyStage = lazy(() => import('./workflow/stages/FacultyStage'));
const FinalStage = lazy(() => import('./workflow/stages/FinalStage'));

const STAGE_COMPONENTS = {
  SETUP: SetupStage,
  ALLOCATION: AllocationStage,
  COURSE_REVIEW: CourseReviewStage,
  ELECTIVES: ElectiveSelectionPanel,
  CAPACITY: CapacityStage,
  SECTIONING: SectioningStage,
  FACULTY: FacultyStage,
  FINAL: FinalStage,
};

export default function PlanningWorkflow() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { cycleId: routeCycleId, stage: routeStage } = useParams();
  const toast = useToast();

  const reopenDisclosure = useDisclosure();
  const completeDisclosure = useDisclosure();

  const [isActionLoading, setIsActionLoading] = useState(false);
  const autoStartedStageRef = useRef(null);

  // 1. Load cycles
  const {
    data: rawCycles,
    isLoading: cyclesLoading,
    refetch: refetchCycles,
  } = usePlanningQuery('workflow-cycles', () => cycleService.list());

  const cycles = useMemo(() => {
    if (!rawCycles) return [];
    return Array.isArray(rawCycles) ? rawCycles : rawCycles.data ?? [];
  }, [rawCycles]);

  // Selected Cycle ID
  const cycleIdParam = routeCycleId ?? searchParams.get('cycle');
  const selectedCycleId = useMemo(() => {
    if (cycleIdParam) return Number(cycleIdParam);
    if (cycles.length > 0) return cycles[0].id;
    return null;
  }, [cycleIdParam, cycles]);

  const currentCycle = useMemo(() => {
    if (!selectedCycleId || !cycles.length) return null;
    return cycles.find(c => c.id === selectedCycleId) || cycles[0];
  }, [selectedCycleId, cycles]);

  // 2. Load stages for the selected cycle
  const {
    data: stagesData,
    isLoading: stagesLoading,
    refetch: refetchStages,
  } = usePlanningQuery(
    ['workflow-stages', selectedCycleId],
    () => (selectedCycleId ? workflowStageService.list(selectedCycleId) : Promise.resolve([])),
    { enabled: !!selectedCycleId }
  );

  const stages = useMemo(() => {
    if (!stagesData) return [];
    return Array.isArray(stagesData) ? stagesData : stagesData.data ?? [];
  }, [stagesData]);

  // Active Stage Key
  const stageKeyParam = routeStage ? getStageKeyFromSlug(routeStage) : searchParams.get('stage');
  const activeStageKey = useMemo(() => {
    if (stageKeyParam) return stageKeyParam.toUpperCase();
    if (stages.length > 0) {
      // Default to first incomplete or in-progress stage, or first stage
      const firstActive = stages.find(s => s.status === 'IN_PROGRESS' || s.status === 'REOPENED');
      if (firstActive) return firstActive.stage_key;
      const firstNotStarted = stages.find(s => s.status === 'NOT_STARTED' && !s.is_blocked);
      if (firstNotStarted) return firstNotStarted.stage_key;
      return stages[0].stage_key;
    }
    return 'SETUP';
  }, [stageKeyParam, stages]);

  const activeStage = useMemo(() => {
    return stages.find(s => s.stage_key === activeStageKey) || stages[0] || null;
  }, [stages, activeStageKey]);

  useEffect(() => {
    if (
      !selectedCycleId
      || cyclesLoading
      || stagesLoading
      || !activeStage
      || activeStage.status !== 'NOT_STARTED'
      || activeStage.is_blocked
    ) {
      return;
    }

    const stageRef = `${selectedCycleId}:${activeStageKey}`;
    if (autoStartedStageRef.current === stageRef) return;

    autoStartedStageRef.current = stageRef;
    workflowStageService.start(selectedCycleId, activeStageKey)
      .then(refetchStages)
      .catch((error) => {
        autoStartedStageRef.current = null;
        toast({
          title: 'Unable to start planning stage',
          description: error.message || 'The stage could not be opened.',
          status: 'error',
          duration: 5000,
          isClosable: true,
        });
      });
  }, [
    activeStage,
    activeStageKey,
    cyclesLoading,
    refetchStages,
    selectedCycleId,
    stagesLoading,
    toast,
  ]);

  // Handlers for switching cycle / stage
  const handleSelectCycle = (cycleId) => {
    if (!cycleId) return;
    const nextStage = getStageSlug(activeStageKey);
    navigate(`/planning/${encodeURIComponent(cycleId)}/${nextStage}`);
  };

  const handleSelectStage = (stageKey) => {
    if (!selectedCycleId) return;
    navigate(`/planning/${encodeURIComponent(selectedCycleId)}/${getStageSlug(stageKey)}`);
  };

  // Stage Action Handlers
  const handleStartStage = async () => {
    if (!selectedCycleId || !activeStageKey) return;
    setIsActionLoading(true);
    try {
      await workflowStageService.start(selectedCycleId, activeStageKey);
      toast({
        title: 'Stage Started',
        description: `Stage ${activeStage?.label || activeStageKey} is now In Progress.`,
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
      await refetchStages();
    } catch (err) {
      toast({
        title: 'Failed to start stage',
        description: err.message || 'An error occurred',
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleCompleteStage = async (note) => {
    if (!selectedCycleId || !activeStageKey) return;
    setIsActionLoading(true);
    try {
      await workflowStageService.complete(selectedCycleId, activeStageKey, { note });
      toast({
        title: 'Stage Completed',
        description: `Stage ${activeStage?.label || activeStageKey} has been finalized.`,
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
      completeDisclosure.onClose();
      await refetchStages();
    } catch (err) {
      toast({
        title: 'Cannot complete stage',
        description: err.message || 'An error occurred',
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReopenStage = async (reason) => {
    if (!selectedCycleId || !activeStageKey) return;
    setIsActionLoading(true);
    try {
      await workflowStageService.reopen(selectedCycleId, activeStageKey, { reason });
      toast({
        title: 'Stage Reopened',
        description: `Stage ${activeStage?.label || activeStageKey} has been reopened. Downstream stages marked stale.`,
        status: 'info',
        duration: 4000,
        isClosable: true,
      });
      reopenDisclosure.onClose();
      await refetchStages();
    } catch (err) {
      notifyPlanningError(toast, err, 'Failed to reopen stage');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDataMutated = async () => {
    await refetchStages();
  };

  const StageComponent = STAGE_COMPONENTS[activeStageKey] || SetupStage;

  return (
    <PageShell
      title="Academic Planning Workflow"
      subtitle="8-Stage Structured Academic Planning Process"
      cycles={cycles}
      selectedCycleId={selectedCycleId}
      onCycleSelect={handleSelectCycle}
      cycle={currentCycle}
      isLoadingCycles={cyclesLoading}
    >
      {stagesLoading ? (
        <Center py={20}>
          <Spinner size="xl" color="blue.500" thickness="4px" />
        </Center>
      ) : (
        <Flex
          direction={{ base: 'column', md: 'row' }}
          bg="white"
          borderRadius="16px"
          border="1px solid"
          borderColor="gray.200"
          overflow="hidden"
          boxShadow="sm"
          minH="700px"
        >
          {/* Left Vertical Stepper Rail */}
          <StageRail
            stages={stages}
            activeStageKey={activeStageKey}
            onSelectStage={handleSelectStage}
          />

          {/* Right Main Stage Panel */}
          <Box flex="1" display="flex" flexDirection="column" overflowX="auto">
            {/* Header */}
            <StageHeader
              stage={activeStage}
              cycle={currentCycle}
              onStart={handleStartStage}
              onCompleteClick={completeDisclosure.onOpen}
              onReopenClick={reopenDisclosure.onOpen}
              showComplete={!['SETUP', 'ALLOCATION', 'COURSE_REVIEW', 'ELECTIVES'].includes(activeStageKey)}
              isLoading={isActionLoading}
            />

            {/* Stage Body */}
            <Box p={{ base: 4, md: 8 }} flex="1">
              <StageGateBanner
                stage={activeStage}
                onReopenClick={reopenDisclosure.onOpen}
              />

              <Suspense
                fallback={
                  <Center py={16}>
                    <Spinner size="lg" color="blue.500" />
                  </Center>
                }
              >
                <StageComponent
                  cycle={currentCycle}
                  stage={activeStage}
                  onDataMutated={handleDataMutated}
                  onSetupCompleted={() => navigate(`/planning/${encodeURIComponent(selectedCycleId)}/allocation`)}
                />
              </Suspense>
            </Box>
          </Box>
        </Flex>
      )}

      {/* Complete Confirmation Modal */}
      <ReasonDialog
        isOpen={completeDisclosure.isOpen}
        onClose={completeDisclosure.onClose}
        onConfirm={handleCompleteStage}
        title={`Complete ${activeStage?.label || activeStageKey}`}
        description="Marking this stage as completed will lock its inputs and unblock downstream stages. You can optionally add a completion note."
        placeholder="Optional notes or observations (or leave blank)..."
        confirmLabel="Complete Stage"
        confirmColorScheme="green"
        isLoading={isActionLoading}
        minChars={0}
      />

      {/* Reopen Modal */}
      <ReopenStageDialog
        isOpen={reopenDisclosure.isOpen}
        onClose={reopenDisclosure.onClose}
        onConfirm={handleReopenStage}
        stageName={activeStage?.label || activeStageKey}
        stageKey={activeStageKey}
        isLoading={isActionLoading}
      />
    </PageShell>
  );
}
