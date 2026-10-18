import { Alert, AlertIcon, Box, Button, Flex, Heading, HStack, Stack, Text, VStack } from '@chakra-ui/react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { workflowStageService } from '../../../services/planning/workflowStageService';
import { cycleService } from '../../../services/planning/cycleService';
import { usePlanningQuery } from '../../../hooks/planning/usePlanningQuery';
import { useSelectedCycle } from '../../../hooks/planning/useSelectedCycle';
import SetupStage from '../../../pages/planning/workflow/stages/SetupStage';
import CrossListStage from '../../../pages/planning/workflow/stages/CrossListStage';
import AllocationStage from '../../../pages/planning/workflow/stages/AllocationStage';
import CourseReviewStage from '../../../pages/planning/workflow/stages/CourseReviewStage';
import ElectivesStage from '../../../pages/planning/workflow/stages/ElectivesStage';
import { CapacityStage } from '../../../pages/planning/workflow/stages/CapacityStage';
import SectioningStage from '../../../pages/planning/workflow/stages/SectioningStage';
import FacultyStage from '../../../pages/planning/workflow/stages/FacultyStage';
import FinalStage from '../../../pages/planning/workflow/stages/FinalStage';
import { GROUPS, KEY_TO_SLUG, SLUG_TO_KEY, STAGE_COPY, deriveStatus } from './groups';
import ProgressStrip from './ProgressStrip';
import StageTabs from './StageTabs';
import StageFooter from './StageFooter';
import { CycleBar } from './CycleBar';
import { NewCycleDialog } from './NewCycleDialog';
import { StageHeader } from './StageHeader';
import { StageGateBanner } from './StageGateBanner';
import { StageEmpty } from './StageEmpty';
import { StageError } from './StageError';
import { StageSkeleton } from './StageSkeleton';

export default function PlanningGroupScreen({ group = 'prepare' }) {
  const { group: routeGroup, stage: routeStage } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [isNewCycleOpen, setIsNewCycleOpen] = useState(false);
  const selectedGroup = routeGroup ?? group;
  const groupConfig = GROUPS[selectedGroup] ?? GROUPS.prepare;

  const { cycle, cycles, isLoading: isCycleLoading, error: cycleError, setCycleId } = useSelectedCycle();
  const cycleId = cycle?.id ?? Number(searchParams.get('cycle') ?? '0');

  const { data: stageData, isLoading: isStageLoading, error: stageError, refetch } = usePlanningQuery(
    ['planning-workflow-stages', cycleId],
    () => workflowStageService.list(cycleId),
    { enabled: !!cycleId }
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

  const currentIndex = orderedStageKeys.indexOf(activeStageKey);
  const prevStageKey = currentIndex > 0 ? orderedStageKeys[currentIndex - 1] : null;
  const nextStageKey = currentIndex >= 0 && currentIndex < orderedStageKeys.length - 1 ? orderedStageKeys[currentIndex + 1] : null;

  const goToStage = (nextStage) => {
    const nextSlug = KEY_TO_SLUG[nextStage] ?? nextStage.toLowerCase();
    const params = new URLSearchParams(searchParams.toString());
    params.delete('stage');
    if (cycleId) params.set('cycle', String(cycleId));
    navigate(`/planning/${selectedGroup}/${nextSlug}?${params.toString()}`, { replace: false });
  };

  const handleCreateCycle = async (payload) => {
    try {
      const response = await cycleService.create(payload);
      const createdId = response?.data?.id ?? response?.id ?? response?.data?.cycle?.id;
      if (createdId) {
        setCycleId(createdId);
        setIsNewCycleOpen(false);
        navigate(`/planning/${selectedGroup}?cycle=${createdId}`, { replace: true });
      }
    } catch (error) {
      console.error('Unable to create cycle', error);
    }
  };

  if (isCycleLoading) return <StageSkeleton />;
  if (cycleError) return <StageError title="Cycle data is unavailable" description={cycleError.message ?? 'Unable to load the active planning cycle.'} onRetry={refetch} />;
  if (!cycles.length) {
    return (
      <StageEmpty
        title="No active planning cycle yet"
        description="Create the first planning cycle to start the academic planning workflow."
      />
    );
  }
  if (!cycle) {
    return <StageError title="No cycle selected" description="Select a cycle to continue with planning." onRetry={refetch} />;
  }
  if (isStageLoading) return <StageSkeleton />;
  if (stageError) {
    return <StageError title="Stage data failed to load" description={stageError.message ?? 'Unable to load the stages for this planning cycle.'} onRetry={refetch} />;
  }

  const status = deriveStatus(activeStage);

  const renderStageBody = () => {
    if (selectedGroup === 'prepare' && activeStageKey === 'SETUP') {
      return <SetupStage cycle={cycle} stage={activeStage} onDataMutated={refetch} />;
    }

    if (selectedGroup === 'prepare' && activeStageKey === 'CROSSLIST') {
      return <CrossListStage cycle={cycle} stage={activeStage} onDataMutated={refetch} />;
    }

    if (selectedGroup === 'allocate' && activeStageKey === 'ALLOCATION') {
      return <AllocationStage cycle={cycle} stage={activeStage} onDataMutated={refetch} />;
    }

    if (selectedGroup === 'allocate' && activeStageKey === 'COURSE_REVIEW') {
      return <CourseReviewStage cycle={cycle} stage={activeStage} onDataMutated={refetch} />;
    }

    if (selectedGroup === 'allocate' && activeStageKey === 'ELECTIVES') {
      return <ElectivesStage cycle={cycle} stage={activeStage} onDataMutated={refetch} />;
    }

    if (selectedGroup === 'allocate' && activeStageKey === 'CAPACITY') {
      return (
        <CapacityStage
          cycleId={cycle?.id}
          stage={activeStage}
          canComplete={Boolean(nextStageKey)}
          onComplete={() => nextStageKey && goToStage(nextStageKey)}
          onDataMutated={refetch}
        />
      );
    }

    if (selectedGroup === 'build' && activeStageKey === 'SECTIONING') {
      return <SectioningStage cycle={cycle} stage={activeStage} onDataMutated={refetch} />;
    }

    if (selectedGroup === 'build' && activeStageKey === 'FACULTY') {
      return <FacultyStage cycle={cycle} stage={activeStage} onDataMutated={refetch} />;
    }

    if (selectedGroup === 'build' && activeStageKey === 'FINAL') {
      return <FinalStage cycle={cycle} stage={activeStage} onDataMutated={refetch} />;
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
    <Box p={6} maxW="1200px" mx="auto">
      <Flex justify="space-between" align="center" gap={4} mb={4} wrap="wrap">
        <Box>
          <Heading as="h1" size="lg">{groupConfig.label}</Heading>
          <Text fontSize="sm" color="gray.600">
            Cycle {cycle.code ?? cycle.name ?? cycle.id}
          </Text>
        </Box>
        <HStack>
          <Button variant="outline" onClick={() => setCycleId(cycle.id)}>
            Active cycle: {cycle.code ?? cycle.name ?? cycle.id}
          </Button>
        </HStack>
      </Flex>

      <CycleBar
        cycles={cycles}
        selectedCycleId={cycle?.id}
        onCycleSelect={setCycleId}
        onNewCycle={() => setIsNewCycleOpen(true)}
        isLoading={isCycleLoading}
      />

      <ProgressStrip stages={stages} activeStageKey={activeStageKey} groupLabel={groupConfig.label} />

      <Box mt={4} borderWidth="1px" borderRadius="lg" p={4} bg="white">
        <StageTabs
          stages={stages}
          activeStageKey={activeStageKey}
          onChange={(value) => goToStage(value)}
        />

        <StageHeader
          stage={activeStage}
          cycle={cycle}
          onStart={() => goToStage(activeStageKey)}
          onCompleteClick={() => nextStageKey && goToStage(nextStageKey)}
          onReopenClick={() => goToStage(activeStageKey)}
        />

        <VStack align="stretch" spacing={4} mt={4}>
          <StageGateBanner stage={activeStage} />
          {renderStageBody()}
        </VStack>

        <StageFooter
          currentStageName={STAGE_COPY[activeStageKey]?.title ?? activeStage?.label ?? activeStageKey}
          canNext={Boolean(nextStageKey)}
          onPrevious={() => prevStageKey && goToStage(prevStageKey)}
          onNext={() => nextStageKey && goToStage(nextStageKey)}
        />
      </Box>

      <NewCycleDialog
        isOpen={isNewCycleOpen}
        onClose={() => setIsNewCycleOpen(false)}
        onCreate={handleCreateCycle}
      />
    </Box>
  );
}
