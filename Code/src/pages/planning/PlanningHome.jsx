// src/pages/planning/PlanningHome.jsx
import React, { useState, useEffect, useMemo } from 'react';
import {
  Box,
  Flex,
  Heading,
  Text,
  Button,
  VStack,
  HStack,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Card,
  CardBody,
  Badge,
  Spinner,
  Center,
  useToast,
  useDisclosure,
} from '@chakra-ui/react';
import {
  SparklesIcon,
  ArrowRightIcon,
  ExclamationCircleIcon,
  CalendarDaysIcon,
} from '@heroicons/react/24/outline';
import { useSearchParams, useNavigate } from 'react-router-dom';

import { PageShell } from '../../components/planning/PageShell';
import { TOKENS } from '../../components/planning/tokens';
import { usePlanningScope } from '../../hooks/planning/usePlanningScope';
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle';
import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery';
import { cycleService } from '../../services/planning/cycleService';
import { pipelineService } from '../../services/planning/pipelineService';
import { guideService, emitPlanningChanged } from '../../services/planning/guideService';
import { useStartContext } from '../../hooks/planning/useStartContext';
import { useReadiness } from '../../hooks/planning/useReadiness';

import { JourneyRoadmap } from '../../components/planning/guide/JourneyRoadmap';
import { NextStepCard } from '../../components/planning/guide/NextStepCard';
import { CycleFactsCard } from '../../components/planning/guide/CycleFactsCard';
import { CycleExplainer } from '../../components/planning/guide/CycleExplainer';
import { RoleCards } from '../../components/planning/guide/RoleCards';
import { StartPlanningWizard } from '../../components/planning/guide/StartPlanningWizard';
import { PipelineRunPanel } from '../../components/planning/guide/PipelineRunPanel';
import { ConfirmDialog } from '../../components/planning/ConfirmDialog';
import { HelpDrawer } from '../../components/planning/guide/HelpDrawer';

export function PlanningHome() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const { scope } = usePlanningScope();
  const isAdmin = Boolean(scope?.is_admin);
  const isDean = Boolean(scope?.roles?.includes('DEAN'));
  const isHod = Boolean(scope?.roles?.includes('HOD'));

  // Disclosures
  const wizardModal = useDisclosure();
  const pipelineModal = useDisclosure();
  const helpDrawer = useDisclosure();
  const advanceDialog = useDisclosure();
  const lockDialog = useDisclosure();

  // Selected action loading state
  const [actionLoading, setActionLoading] = useState(false);
  const [pipelineJobId, setPipelineJobId] = useState(null);

  // 1. Start context
  const {
    data: startCtx,
    suggested,
    ledger_years: ledgerYears,
    blockers,
    isLoading: contextLoading,
    refetch: refetchStartContext,
  } = useStartContext();

  // 2. All cycles
  const { data: cycles = [], isLoading: cyclesLoading, refetch: refetchCycles } = usePlanningQuery(
    'cycles',
    () => cycleService.list().then((r) => r?.data ?? r)
  );

  // Safe cycle list
  const safeCycles = Array.isArray(cycles) ? cycles : [];

  // 3. Cycle selection
  const selectedCycleId = useMemo(() => {
    const fromParam = searchParams.get('cycle');
    if (fromParam) return Number(fromParam);
    if (safeCycles.length > 0) return safeCycles[0].id;
    return null;
  }, [searchParams, safeCycles]);

  const { cycle, isLoading: cycleLoading } = usePlanningCycle(selectedCycleId);

  // 4. Readiness data for selected cycle
  const {
    data: readiness,
    next_step_key: nextStepKey,
    steps,
    isLoading: readinessLoading,
    refetch: refetchReadiness,
  } = useReadiness(selectedCycleId);

  // Check ?start=1 URL trigger to auto-open wizard
  useEffect(() => {
    if (searchParams.get('start') === '1') {
      if (isAdmin) {
        wizardModal.onOpen();
      }
      setSearchParams((prev) => {
        prev.delete('start');
        return prev;
      }, { replace: true });
    }
  }, [searchParams, isAdmin, wizardModal, setSearchParams]);

  // Determine if State A applies (no cycles created at all, or suggested exists and has no cycle)
  const isStateA = Boolean(
    !selectedCycleId &&
    (safeCycles.length === 0 || (suggested && !suggested.has_cycle))
  );

  const handleCycleSelect = (id) => {
    setSearchParams((prev) => {
      prev.set('cycle', String(id));
      return prev;
    });
  };

  const handleCycleCreated = ({ cycle: newCycle, jobId }) => {
    refetchStartContext();
    refetchCycles();
    if (newCycle?.id) {
      handleCycleSelect(newCycle.id);
    }
    if (jobId) {
      setPipelineJobId(jobId);
      pipelineModal.onOpen();
    }
  };

  // Action runner for readiness CTAs
  const handleRunAction = async (action) => {
    if (!selectedCycleId) return;

    if (action === 'ADVANCE_CYCLE') {
      advanceDialog.onOpen();
      return;
    }
    if (action === 'LOCK_CYCLE') {
      lockDialog.onOpen();
      return;
    }
    if (action === 'RUN_SECTIONING') {
      setActionLoading(true);
      try {
        await pipelineService.generateSections(selectedCycleId, { mode: 'FILL_MISSING' });
        toast({
          title: 'Sectioning started',
          description: 'Background sectioning job enqueued.',
          status: 'info',
          duration: 3000,
        });
        refetchReadiness();
        emitPlanningChanged();
      } catch (err) {
        toast({
          title: 'Sectioning failed',
          description: err.message,
          status: 'error',
          duration: 5000,
        });
      } finally {
        setActionLoading(false);
      }
      return;
    }
    if (action === 'RUN_PREFLIGHT') {
      setActionLoading(true);
      try {
        const res = await pipelineService.preflight(selectedCycleId);
        toast({
          title: res?.data?.ok ? 'Preflight passed' : 'Preflight completed with issues',
          description: `${res?.data?.eligible_batches?.length || 0} batches eligible.`,
          status: res?.data?.ok ? 'success' : 'warning',
          duration: 4000,
        });
        refetchReadiness();
        emitPlanningChanged();
      } catch (err) {
        toast({
          title: 'Preflight check failed',
          description: err.message,
          status: 'error',
          duration: 5000,
        });
      } finally {
        setActionLoading(false);
      }
      return;
    }
    if (action === 'RUN_DEMAND') {
      setActionLoading(true);
      try {
        await pipelineService.runDemand(selectedCycleId);
        toast({
          title: 'Demand calculation started',
          description: 'Enqueued demand calculation job.',
          status: 'info',
          duration: 3000,
        });
        refetchReadiness();
        emitPlanningChanged();
      } catch (err) {
        toast({
          title: 'Demand run failed',
          description: err.message,
          status: 'error',
          duration: 5000,
        });
      } finally {
        setActionLoading(false);
      }
      return;
    }
    if (action === 'RUN_COPY_FORWARD') {
      pipelineModal.onOpen();
      return;
    }
  };

  const handleConfirmAdvance = async () => {
    setActionLoading(true);
    try {
      await cycleService.transition(selectedCycleId, { to: 'FACULTY_ENTRY' });
      toast({
        title: 'Cycle opened for Faculty Entry',
        description: 'HODs can now assign faculty to sections.',
        status: 'success',
        duration: 4000,
      });
      advanceDialog.onClose();
      refetchReadiness();
      emitPlanningChanged();
    } catch (err) {
      toast({
        title: 'Failed to advance cycle',
        description: err.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmLock = async () => {
    setActionLoading(true);
    try {
      await cycleService.transition(selectedCycleId, { to: 'LOCKED' });
      toast({
        title: 'Planning Year Locked',
        description: 'Plan is now frozen and finalized.',
        status: 'success',
        duration: 4000,
      });
      lockDialog.onClose();
      refetchReadiness();
      emitPlanningChanged();
    } catch (err) {
      toast({
        title: 'Failed to lock cycle',
        description: err.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setActionLoading(false);
    }
  };

  const newestLedger = ledgerYears[0];
  const hasBlockers = blockers && blockers.length > 0;

  return (
    <PageShell
      title="Academic Planning"
      subtitle="Turn course allocation into next year's teaching plan — step by step"
      showCycleSwitcher={!isStateA}
      cycles={safeCycles}
      selectedCycleId={selectedCycleId}
      onCycleSelect={handleCycleSelect}
      cycle={cycle}
      isLoadingCycles={cyclesLoading}
      actions={
        isAdmin && (
          <Button
            size="sm"
            colorScheme="blue"
            leftIcon={<SparklesIcon className="h-4 w-4" />}
            onClick={wizardModal.onOpen}
          >
            Start new year
          </Button>
        )
      }
    >
      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* State A: Fresh Year / No Cycle Yet                                  */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      {isStateA && (
        <Box maxW="1000px" mx="auto" my={4}>
          <Card
            bg="linear-gradient(135deg, #1E3A8A 0%, #3B82F6 100%)"
            color="white"
            borderRadius="16px"
            p={{ base: 6, md: 8 }}
            boxShadow="lg"
            mb={6}
          >
            <VStack align="flex-start" spacing={4}>
              <Badge colorScheme="blue" bg="whiteAlpha.300" color="white" px={2.5} py={0.5} borderRadius="full" fontSize="xs">
                New Planning Cycle
              </Badge>

              <Heading size="lg" fontWeight="800" letterSpacing="-0.02em">
                Start Academic Planning for {suggested?.academic_year || 'AY 2027-28'}
              </Heading>

              {newestLedger && (
                <HStack spacing={3} flexWrap="wrap" fontSize="sm" opacity={0.95}>
                  <Text>{newestLedger.students.toLocaleString()} students allocated</Text>
                  <Text>·</Text>
                  <Text>{newestLedger.rows.toLocaleString()} course records</Text>
                  {newestLedger.batches?.length > 0 && (
                    <>
                      <Text>·</Text>
                      <Text>{newestLedger.batches.length} batches</Text>
                    </>
                  )}
                </HStack>
              )}

              {/* Blockers alert */}
              {hasBlockers && (
                <Alert status="error" borderRadius="10px" color="#1F2937" bg="white" p={3}>
                  <AlertIcon />
                  <Box flex="1">
                    {blockers.map((b, i) => (
                      <HStack key={i} justify="space-between" align="center" flexWrap="wrap" my={1}>
                        <Text fontSize="xs" fontWeight="500">
                          {b.message}
                        </Text>
                        {b.route && (
                          <Button size="xs" colorScheme="red" onClick={() => navigate(b.route)}>
                            Resolve
                          </Button>
                        )}
                      </HStack>
                    ))}
                  </Box>
                </Alert>
              )}

              {/* Primary action */}
              <Box pt={2}>
                {isAdmin ? (
                  <Button
                    size="md"
                    colorScheme="whiteAlpha"
                    bg="white"
                    color="#1E3A8A"
                    _hover={{ bg: '#F0F9FF' }}
                    rightIcon={<ArrowRightIcon className="h-4 w-4" />}
                    onClick={wizardModal.onOpen}
                    isDisabled={hasBlockers}
                  >
                    Start planning
                  </Button>
                ) : (
                  <Text fontSize="sm" opacity={0.85}>
                    Your administrator has not started {suggested?.academic_year || 'this year'} yet.
                  </Text>
                )}
              </Box>
            </VStack>
          </Card>

          <CycleExplainer onOpenHelp={helpDrawer.onOpen} />
          <RoleCards userRole={isAdmin ? 'ADMIN' : (isDean ? 'DEAN' : 'HOD')} isDean={isDean} isHod={isHod} />
        </Box>
      )}

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* State B: Roadmap View                                               */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      {!isStateA && (
        <Box>
          <Flex direction={{ base: 'column', lg: 'row' }} gap={6} align="flex-start">
            {/* Left Column (62%): Roadmap */}
            <Box flex={{ base: '1', lg: '62' }} w="full">
              {readinessLoading ? (
                <Center p={12}>
                  <VStack spacing={3}>
                    <Spinner size="lg" color="blue.500" />
                    <Text fontSize="sm" color="gray.500">
                      Loading planning journey...
                    </Text>
                  </VStack>
                </Center>
              ) : (
                <JourneyRoadmap
                  steps={steps}
                  nextStepKey={nextStepKey}
                  onRunAction={handleRunAction}
                  actionLoading={actionLoading}
                />
              )}
            </Box>

            {/* Right Column (38%): NextStepCard & CycleFactsCard */}
            <Box
              flex={{ base: '1', lg: '38' }}
              w="full"
              position={{ base: 'static', lg: 'sticky' }}
              top="80px"
            >
              <VStack spacing={4} align="stretch">
                <NextStepCard
                  readiness={readiness}
                  isAdmin={isAdmin}
                  userRole={isAdmin ? 'ADMIN' : (isDean ? 'DEAN' : 'HOD')}
                  onRunAction={handleRunAction}
                  onOpenPipeline={() => {
                    setPipelineJobId(null);
                    pipelineModal.onOpen();
                  }}
                  actionLoading={actionLoading}
                />

                <CycleFactsCard cycle={cycle} isAdmin={isAdmin} />
              </VStack>
            </Box>
          </Flex>

          <Box mt={8}>
            <CycleExplainer currentStatus={cycle?.status} onOpenHelp={helpDrawer.onOpen} />
            <RoleCards userRole={isAdmin ? 'ADMIN' : (isDean ? 'DEAN' : 'HOD')} isDean={isDean} isHod={isHod} />
          </Box>
        </Box>
      )}

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* Modals & Dialogs                                                   */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      <StartPlanningWizard
        isOpen={wizardModal.isOpen}
        onClose={wizardModal.onClose}
        startContext={startCtx}
        onCycleCreated={handleCycleCreated}
      />

      {selectedCycleId && (
        <PipelineRunPanel
          cycleId={selectedCycleId}
          isOpen={pipelineModal.isOpen}
          onClose={pipelineModal.onClose}
          initialJobId={pipelineJobId}
          onCompleted={() => {
            refetchReadiness();
            emitPlanningChanged();
          }}
        />
      )}

      <HelpDrawer
        isOpen={helpDrawer.isOpen}
        onClose={helpDrawer.onClose}
        currentRoute="/planning/home"
      />

      <ConfirmDialog
        isOpen={advanceDialog.isOpen}
        onClose={advanceDialog.onClose}
        onConfirm={handleConfirmAdvance}
        isLoading={actionLoading}
        title="Open for Faculty Entry?"
        body="This will release the course offerings to department heads (HODs) to assign faculty instructors."
        confirmLabel="Open Faculty Entry"
        tone="primary"
      />

      <ConfirmDialog
        isOpen={lockDialog.isOpen}
        onClose={lockDialog.onClose}
        onConfirm={handleConfirmLock}
        isLoading={actionLoading}
        title="Lock Academic Plan?"
        body="Locking freezes all course offerings, capacities, and faculty assignments. No further edits will be permitted without unlocking."
        confirmLabel="Lock Plan"
        tone="danger"
        requireText="LOCK"
      />
    </PageShell>
  );
}

export default PlanningHome;
