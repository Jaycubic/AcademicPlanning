import { Alert, AlertIcon, Box, Button, Flex, Heading, Stack, Text, VStack, useToast } from '@chakra-ui/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { workflowStageService } from '../../../services/planning/workflowStageService';
import { cycleService } from '../../../services/planning/cycleService';
import { usePlanningQuery } from '../../../hooks/planning/usePlanningQuery';
import { useSelectedCycle } from '../../../hooks/planning/useSelectedCycle';
import SetupStage from '../../../pages/planning/workflow/stages/SetupStage';
import CrossListStage from '../../../pages/planning/workflow/stages/CrossListStage';
import AllocationStage from '../../../pages/planning/workflow/stages/AllocationStage';
import CourseReviewStage from '../../../pages/planning/workflow/stages/CourseReviewStage';
// ElectivesStage superseded by embedded subpanel in AllocationStage
import { CapacityStage } from '../../../pages/planning/workflow/stages/CapacityStage';
import SectioningStage from '../../../pages/planning/workflow/stages/SectioningStage';
import FacultyStage from '../../../pages/planning/workflow/stages/FacultyStage';
import FinalStage from '../../../pages/planning/workflow/stages/FinalStage';
import { GROUPS, KEY_TO_SLUG, SLUG_TO_KEY, STAGE_COPY, deriveStatus } from './groups';
import { CycleBar } from './CycleBar';
import { NewCycleDialog } from './NewCycleDialog';
import { StageHeader } from './StageHeader';
import { StageGateBanner } from './StageGateBanner';
import { StageEmpty } from './StageEmpty';
import { StageError } from './StageError';
import { StageSkeleton } from './StageSkeleton';
import { ReopenStageDialog } from './ReopenStageDialog';
import { notifyPlanningError } from '../../../utils/planningToast';

const ALL_STAGE_KEYS = Object.values(GROUPS).flatMap((config) => config.stages);

export default function PlanningGroupScreen({ group = 'prepare' }) {
  const { group: routeGroup, stage: routeStage } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [isNewCycleOpen, setIsNewCycleOpen] = useState(false);
  const [isReopenOpen, setIsReopenOpen] = useState(false);
  const [isStageActionLoading, setIsStageActionLoading] = useState(false);
  const autoStartedStageRef = useRef(null);
  const selectedGroup = routeGroup ?? group;
  const groupConfig = GROUPS[selectedGroup] ?? GROUPS.prepare;

  const {
    cycle,
    cycles,
    isLoading: isCycleLoading,
    error: cycleError,
    setCycleId,
    refetch: refetchCycles,
  } = useSelectedCycle();
  const cycleId = cycle?.id ?? Number(searchParams.get('cycle') ?? '0');

  const { data: stageData, isLoading: isStageLoading, error: stageError, refetch: refetchStages } = usePlanningQuery(
    ['planning-workflow-stages', cycleId],
    () => workflowStageService.list(cycleId),
    { enabled: !!cycleId }
  );
  const refetchPlanningData = useCallback(
    () => Promise.all([refetchCycles(), refetchStages()]),
    [refetchCycles, refetchStages]
  );

  const stages = useMemo(() => {
    const list = Array.isArray(stageData) ? stageData : stageData?.items ?? stageData?.data ?? [];
    return (Array.isArray(list) ? list : []).filter((stage) => {
      const key = stage.stage_key ?? stage.key ?? stage.name;
      return groupConfig.stages.includes(key);
    });
  }, [groupConfig, stageData]);

  const orderedStageKeys = groupConfig.stages;
  const routeStageKey = useMemo(() => {
    const currentStage = routeStage ?? searchParams.get('stage');
    if (!currentStage) return null;
    const normalized = String(currentStage).trim().toLowerCase();
    return SLUG_TO_KEY[normalized] ?? String(currentStage).trim().toUpperCase();
  }, [routeStage, searchParams]);

  const activeStageKey = useMemo(() => {
    if (routeStageKey && orderedStageKeys.includes(routeStageKey)) return routeStageKey;
    const currentStage = searchParams.get('stage');
    if (currentStage) {
      const normalized = String(currentStage).trim().toLowerCase();
      const mapped = SLUG_TO_KEY[normalized] ?? String(currentStage).trim().toUpperCase();
      if (orderedStageKeys.includes(mapped)) return mapped;
    }
    const inProgress = stages.find((stage) => ['IN_PROGRESS', 'REOPENED'].includes(stage.status));
    if (inProgress) return inProgress.stage_key ?? orderedStageKeys[0];
    const next = stages.find((stage) => stage.status !== 'COMPLETED');
    if (next) return next.stage_key ?? orderedStageKeys[0];
    return orderedStageKeys[0] ?? 'SETUP';
  }, [orderedStageKeys, routeStageKey, searchParams, stages]);

  const activeStage = stages.find((stage) => (stage.stage_key ?? stage.key) === activeStageKey)
    ?? stages[0]
    ?? {
      stage_key: activeStageKey,
      label: STAGE_COPY[activeStageKey]?.title ?? activeStageKey,
      status: 'NOT_STARTED',
    };

  const currentIndex = ALL_STAGE_KEYS.indexOf(activeStageKey);
  const prevStageKey = currentIndex > 0 ? ALL_STAGE_KEYS[currentIndex - 1] : null;
  const nextStageKey = currentIndex >= 0 && currentIndex < ALL_STAGE_KEYS.length - 1 ? ALL_STAGE_KEYS[currentIndex + 1] : null;

  const groupForStage = (stageKey) => Object.entries(GROUPS)
    .find(([, config]) => config.stages.includes(stageKey))?.[0] ?? selectedGroup;

  const goToStage = (nextStage) => {
    const nextSlug = KEY_TO_SLUG[nextStage] ?? nextStage.toLowerCase();
    const params = new URLSearchParams(searchParams.toString());
    params.delete('stage');
    if (cycleId) params.set('cycle', String(cycleId));
    navigate(`/planning/${groupForStage(nextStage)}/${nextSlug}?${params.toString()}`, { replace: false });
  };

  const handleCreateCycle = async (payload) => {
    const response = await cycleService.create(payload);
    const createdCycle = response?.data ?? response?.cycle ?? response;
    const createdId = createdCycle?.id;
    if (!createdId) {
      throw new Error('The server created no cycle record. Refresh the cycle list and try again.');
    }

    await refetchCycles();
    setCycleId(createdId);
    setIsNewCycleOpen(false);
    navigate(`/planning/prepare?cycle=${createdId}`, { replace: true });
  };

  const handleStageAction = async (action) => {
    if (action === 'reopen') {
      setIsReopenOpen(true);
      return;
    }

    setIsStageActionLoading(true);
    try {
      if (action === 'start') {
        await workflowStageService.start(cycleId, activeStageKey);
      } else if (action === 'complete') {
        await workflowStageService.complete(cycleId, activeStageKey);
      }
      await refetchStages();
    } catch (error) {
      notifyPlanningError(toast, error, `Unable to ${action} stage`);
    } finally {
      setIsStageActionLoading(false);
    }
  };

  const handleConfirmReopen = async (reason) => {
    setIsStageActionLoading(true);
    try {
      await workflowStageService.reopen(cycleId, activeStageKey, { reason });
      await refetchStages();
      await refetchPlanningData();
      setIsReopenOpen(false);
      toast({
        title: 'Stage Reopened',
        description: `Stage "${activeStage?.label ?? activeStageKey}" has been reopened. You can now modify data and re-run processes.`,
        status: 'info',
        duration: 4000,
        isClosable: true,
      });
    } catch (error) {
      notifyPlanningError(toast, error, 'Unable to reopen stage');
    } finally {
      setIsStageActionLoading(false);
    }
  };

  useEffect(() => {
    const canAutoStart = cycleId
      && !isCycleLoading
      && !isStageLoading
      && !stageError
      && stages.length > 0
      && activeStage.status === 'NOT_STARTED'
      && !activeStage.is_blocked;
    const stageRef = `${cycleId}:${activeStageKey}`;
    if (!canAutoStart || autoStartedStageRef.current === stageRef) return;

    autoStartedStageRef.current = stageRef;
    workflowStageService.start(cycleId, activeStageKey)
      .then(refetchStages)
      .catch((error) => {
        toast({
          title: 'Unable to start planning stage',
          description: error.message || 'The stage could not be opened.',
          status: 'error',
          duration: 5000,
          isClosable: true,
        });
      });
  }, [
    activeStage.is_blocked,
    activeStage.status,
    activeStageKey,
    cycleId,
    isCycleLoading,
    isStageLoading,
    refetchStages,
    stageError,
    stages.length,
    toast,
  ]);

  if (isCycleLoading) return <StageSkeleton />;
  if (cycleError) return <StageError title="Cycle data is unavailable" description={cycleError.message ?? 'Unable to load the active planning cycle.'} onRetry={refetchCycles} />;
  if (!cycles.length) {
    return (
      <>
        <StageEmpty
          title="No active planning cycle yet"
          description="Create the first planning cycle to start the academic planning workflow."
          action={
            <Button mt={4} colorScheme="blue" onClick={() => setIsNewCycleOpen(true)}>
              Create planning cycle
            </Button>
          }
        />
        <NewCycleDialog
          isOpen={isNewCycleOpen}
          onClose={() => setIsNewCycleOpen(false)}
          onCreate={handleCreateCycle}
          cycles={cycles}
        />
      </>
    );
  }
  if (!cycle) {
    return <StageError title="No cycle selected" description="Select a cycle to continue with planning." onRetry={refetchCycles} />;
  }
  if (isStageLoading) return <StageSkeleton />;
  if (stageError) {
    return <StageError title="Stage data failed to load" description={stageError.message ?? 'Unable to load the stages for this planning cycle.'} onRetry={refetchStages} />;
  }
  if (stages.length === 0) {
    return (
      <StageError
        title="This cycle has no stage records"
        description="Ask an administrator to run the planning-stage backfill before continuing."
        onRetry={refetchStages}
      />
    );
  }

  const status = deriveStatus(activeStage);

  const renderStageBody = () => {
    if (selectedGroup === 'prepare' && activeStageKey === 'SETUP') {
      return <SetupStage cycle={cycle} stage={activeStage} onDataMutated={refetchPlanningData} />;
    }

    if (selectedGroup === 'prepare' && activeStageKey === 'CROSSLIST') {
      return <CrossListStage cycle={cycle} stage={activeStage} onDataMutated={refetchPlanningData} />;
    }

    if (selectedGroup === 'allocate' && activeStageKey === 'ALLOCATION') {
      return <AllocationStage cycle={cycle} stage={activeStage} onDataMutated={refetchPlanningData} />;
    }

    if (selectedGroup === 'allocate' && activeStageKey === 'COURSE_REVIEW') {
      return <CourseReviewStage cycle={cycle} stage={activeStage} onDataMutated={refetchPlanningData} />;
    }

    if (selectedGroup === 'allocate' && activeStageKey === 'ELECTIVES') {
      return <AllocationStage cycle={cycle} stage={activeStage} onDataMutated={refetchPlanningData} initialTab="electives" />;
    }

    if (selectedGroup === 'allocate' && activeStageKey === 'CAPACITY') {
      return (
        <CapacityStage
          cycleId={cycle?.id}
          stage={activeStage}
          canComplete={Boolean(nextStageKey)}
          onComplete={async () => {
            await workflowStageService.complete(cycleId, 'CAPACITY', {
              note: 'Demand frozen for sectioning',
            });
            await refetchStages();
            if (nextStageKey) goToStage(nextStageKey);
          }}
          onDataMutated={refetchPlanningData}
        />
      );
    }

    if (selectedGroup === 'build' && activeStageKey === 'SECTIONING') {
      return <SectioningStage cycle={cycle} stage={activeStage} onDataMutated={refetchPlanningData} />;
    }

    if (selectedGroup === 'build' && activeStageKey === 'FACULTY') {
      return <FacultyStage cycle={cycle} stage={activeStage} onDataMutated={refetchPlanningData} />;
    }

    if (selectedGroup === 'build' && activeStageKey === 'FINAL') {
      return <FinalStage cycle={cycle} stage={activeStage} onDataMutated={refetchPlanningData} />;
    }

    return (
      <>
        <Box borderWidth="1px" borderRadius="lg" p={4} bg="gray.50">
          <Text fontSize="xs" fontWeight="bold" color="blue.600" textTransform="uppercase" letterSpacing="wide">
            {groupConfig.label} • {activeStage?.label ?? STAGE_COPY[activeStageKey]?.title ?? activeStageKey}
          </Text>
          <Heading as="h2" size="md" mt={2}>
            {STAGE_COPY[activeStageKey]?.title ?? activeStage?.label ?? 'Working stage'}
          </Heading>
          <Text mt={2} color="gray.600">
            {STAGE_COPY[activeStageKey]?.purpose ?? activeStage?.description ?? 'Review the current stage for this planning cycle.'}
          </Text>
          {status === 'blocked' && (
            <Alert status="warning" mt={3}>
              <AlertIcon />
              This stage is currently blocked. Resolve the blockers before continuing.
            </Alert>
          )}
        </Box>

        <Box borderWidth="1px" borderRadius="lg" p={5}>
          <Text fontWeight="semibold" mb={2}>Ready for action</Text>
          <Stack spacing={2}>
            {(STAGE_COPY[activeStageKey]?.how ?? ['Confirm the current stage.', 'Advance when ready.']).map((item) => (
              <Text key={item} fontSize="sm" color="gray.700">
                • {item}
              </Text>
            ))}
          </Stack>
        </Box>
      </>
    );
  };

  return (
    <Box p={[2, 3, 4]} pt={[1, 1, 2]} w="100%">
      <CycleBar
        cycles={cycles}
        selectedCycleId={cycle?.id}
        onCycleSelect={setCycleId}
        onNewCycle={() => setIsNewCycleOpen(true)}
        isLoading={isCycleLoading}
        stages={stages}
        activeStageKey={activeStageKey}
        onSelectStage={goToStage}
      />

      <Box mt={2} borderWidth="1px" borderRadius="lg" p={{ base: 2, md: 3 }} bg="white">
        <StageHeader
          stage={activeStage}
          cycle={cycle}
          onStart={() => handleStageAction('start')}
          onCompleteClick={() => handleStageAction('complete')}
          onReopenClick={() => handleStageAction('reopen')}
          isLoading={isStageActionLoading}
          canComplete={!['ALLOCATION', 'CAPACITY', 'SECTIONING', 'FACULTY', 'FINAL'].includes(activeStageKey)}
        />

        <VStack align="stretch" spacing={2} mt={2}>
          <StageGateBanner stage={activeStage} />
          {renderStageBody()}
        </VStack>
      </Box>

      <NewCycleDialog
        isOpen={isNewCycleOpen}
        onClose={() => setIsNewCycleOpen(false)}
        onCreate={handleCreateCycle}
        cycles={cycles}
      />

      <ReopenStageDialog
        isOpen={isReopenOpen}
        onClose={() => setIsReopenOpen(false)}
        onConfirm={handleConfirmReopen}
        stageName={activeStage?.label ?? activeStageKey}
        stageKey={activeStageKey}
        isLoading={isStageActionLoading}
      />
    </Box>
  );
}
