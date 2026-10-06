// src/components/planning/guide/PipelineRunPanel.jsx
import React, { useState, useEffect } from 'react';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
  VStack,
  HStack,
  Text,
  Badge,
  Box,
  Flex,
  Progress,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
} from '@chakra-ui/react';
import {
  CheckCircleIcon,
  XCircleIcon,
  ExclamationTriangleIcon,
  ArrowPathIcon,
  SparklesIcon,
  DocumentDuplicateIcon,
  CheckIcon,
} from '@heroicons/react/24/outline';
import { useNavigate } from 'react-router-dom';
import { guideService } from '../../../services/planning/guideService';
import { usePlanningJob } from '../../../hooks/planning/usePlanningJob';
import { describeError } from '../../../utils/planning/describeError';
import { FindingsList } from '../FindingsList';

const PIPELINE_STEPS = [
  { key: 'PREFLIGHT', title: 'Check data' },
  { key: 'DEMAND', title: 'Calculate demand' },
  { key: 'COPY_FORWARD', title: "Copy last year's plan" },
  { key: 'SECTIONING', title: 'Create sections' },
  { key: 'VALIDATE', title: 'Validate plan' },
];

export function PipelineRunPanel({
  cycleId,
  isOpen,
  onClose,
  initialJobId = null,
  onCompleted,
}) {
  const navigate = useNavigate();
  const [pipelineResult, setPipelineResult] = useState(null);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [stepSummaries, setStepSummaries] = useState({});

  const { startJob, jobId, status, progress, isRunning, error } = usePlanningJob({
    onDone: (res) => {
      const finalRes = res.result || res;
      setPipelineResult(finalRes);
      if (onCompleted) onCompleted(finalRes);
    },
    onError: (err) => {
      console.error('[PipelineRunPanel] Job error:', err);
    },
  });

  // Launch pipeline if initialJobId is given or when modal opens without a job
  useEffect(() => {
    if (!isOpen) return;

    if (initialJobId) {
      startJob(initialJobId);
    } else if (!jobId && !pipelineResult) {
      launchPipeline();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialJobId]);

  const launchPipeline = async (remainingSteps = null) => {
    setPipelineResult(null);
    try {
      const res = await guideService.runPipeline(cycleId, {
        steps: remainingSteps,
      });
      const newJobId = res.data?.jobId;
      if (newJobId) {
        startJob(newJobId);
      } else if (res.data?.result) {
        setPipelineResult(res.data.result);
      }
    } catch (err) {
      console.error('[PipelineRunPanel] Launch failed:', err);
      const desc = describeError(err);
      setPipelineResult({
        state: 'FAILED',
        error: `${desc.title}: ${desc.description}`,
      });
    }
  };

  const handleRetry = () => {
    launchPipeline();
  };

  const isComplete = Boolean(pipelineResult);
  const overallState = pipelineResult?.state || (error ? 'FAILED' : 'RUNNING');
  const finishedSteps = pipelineResult?.steps || [];

  return (
    <Modal isOpen={isOpen} onClose={isRunning ? () => {} : onClose} size="lg" closeOnOverlayClick={!isRunning}>
      <ModalOverlay bg="blackAlpha.600" backdropFilter="blur(2px)" />
      <ModalContent borderRadius="16px">
        <ModalHeader borderBottom="1px solid" borderColor="#E2E8F0" pb={3}>
          <HStack spacing={2}>
            <Box p={1.5} bg="purple.50" color="purple.600" borderRadius="8px">
              <SparklesIcon className="h-5 w-5" />
            </Box>
            <Box>
              <Text fontSize="md" fontWeight="700" color="#111827">
                Automated Planning Pipeline
              </Text>
              <Text fontSize="xs" color="#6B7280" fontWeight="400">
                Running checks, demand, copy-forward, sectioning, and validation
              </Text>
            </Box>
          </HStack>
        </ModalHeader>

        <ModalBody py={4}>
          <VStack spacing={3} align="stretch">
            {isRunning && (
              <Box my={2}>
                <Progress size="xs" isIndeterminate colorScheme="purple" borderRadius="full" />
              </Box>
            )}

            {/* Stepper view */}
            {PIPELINE_STEPS.map((step, idx) => {
              const finishedStep = finishedSteps.find((s) => s.step === step.key);
              let state = 'WAITING';
              let summary = null;

              if (finishedStep) {
                state = finishedStep.state;
                summary = finishedStep.summary;
              } else if (isRunning) {
                if (idx === currentStepIndex) state = 'RUNNING';
                else if (idx < currentStepIndex) state = 'DONE';
              }

              return (
                <Box
                  key={step.key}
                  p={3}
                  borderRadius="8px"
                  bg={state === 'RUNNING' ? '#F5F3FF' : '#F9FAFB'}
                  border="1px solid"
                  borderColor={state === 'RUNNING' ? '#DDD6FE' : '#E5E7EB'}
                >
                  <HStack justify="space-between" align="center">
                    <HStack spacing={2}>
                      <StepIcon state={state} />
                      <Text fontSize="sm" fontWeight="600" color="#1F2937">
                        {step.title}
                      </Text>
                    </HStack>
                    <StateBadge state={state} />
                  </HStack>

                  {summary && (
                    <Text fontSize="xs" color="#6B7280" mt={1} ml={6}>
                      {summary}
                    </Text>
                  )}
                </Box>
              );
            })}

            {/* Result banners */}
            {isComplete && overallState === 'DONE' && (
              <Alert status="success" borderRadius="10px" mt={3}>
                <AlertIcon />
                <Box>
                  <AlertTitle fontSize="sm">Plan generated successfully!</AlertTitle>
                  <AlertDescription fontSize="xs">
                    All demand, sections, and preliminary validation checks passed.
                  </AlertDescription>
                </Box>
              </Alert>
            )}

            {isComplete && overallState === 'NEEDS_ATTENTION' && (
              <Alert status="warning" borderRadius="10px" mt={3}>
                <AlertIcon />
                <Box>
                  <AlertTitle fontSize="sm">Plan generated, but requires review</AlertTitle>
                  <AlertDescription fontSize="xs">
                    Sections were created, but some validation warnings or unassigned course owners need attention.
                  </AlertDescription>
                </Box>
              </Alert>
            )}

            {isComplete && (overallState === 'FAILED' || overallState === 'BLOCKED') && (
              <Alert status="error" borderRadius="10px" mt={3} flexDirection="column" alignItems="flex-start" gap={2}>
                <Flex align="center" gap={2} w="full">
                  <AlertIcon />
                  <AlertTitle fontSize="sm" flex="1">Pipeline halted</AlertTitle>
                  <Button
                    size="xs"
                    variant="outline"
                    colorScheme="red"
                    leftIcon={<DocumentDuplicateIcon width={14} />}
                    onClick={() => {
                      const payload = {
                        jobId: jobId || 'sync-pipeline',
                        type: 'PIPELINE_RUN',
                        error: error || pipelineResult?.error || 'Pipeline run halted',
                        time: new Date().toISOString(),
                      };
                      navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
                    }}
                  >
                    Copy details
                  </Button>
                </Flex>
                <AlertDescription fontSize="xs" pl={7}>
                  {typeof error === 'string' ? error : (error?.message || pipelineResult?.error || 'One or more required steps could not complete.')}
                </AlertDescription>
              </Alert>
            )}
          </VStack>
        </ModalBody>

        <ModalFooter borderTop="1px solid" borderColor="#E2E8F0" pt={3}>
          <HStack spacing={2} justify="flex-end" w="full">
            {(!isRunning || isComplete) && (
              <Button size="sm" variant="ghost" onClick={onClose}>
                Close
              </Button>
            )}

            {isComplete && overallState === 'DONE' && (
              <Button
                size="sm"
                colorScheme="blue"
                onClick={() => {
                  onClose();
                  navigate('/planning/grid');
                }}
              >
                Open Planning Grid
              </Button>
            )}

            {isComplete && overallState === 'NEEDS_ATTENTION' && (
              <Button
                size="sm"
                colorScheme="orange"
                onClick={() => {
                  onClose();
                  navigate('/planning/console?tab=owners');
                }}
              >
                Fix Data Issues
              </Button>
            )}

            {isComplete && (overallState === 'FAILED' || overallState === 'BLOCKED') && (
              <Button
                size="sm"
                colorScheme="red"
                leftIcon={<ArrowPathIcon className="h-4 w-4" />}
                onClick={handleRetry}
              >
                Retry Pipeline
              </Button>
            )}
          </HStack>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

function StepIcon({ state }) {
  if (state === 'DONE') return <CheckCircleIcon className="h-4 w-4 text-green-500" />;
  if (state === 'FAILED' || state === 'BLOCKED') return <XCircleIcon className="h-4 w-4 text-red-500" />;
  if (state === 'NEEDS_ATTENTION') return <ExclamationTriangleIcon className="h-4 w-4 text-amber-500" />;
  if (state === 'RUNNING') return <Box className="h-4 w-4 rounded-full border-2 border-purple-500 border-t-transparent animate-spin" />;
  return <Box className="h-3 w-3 rounded-full bg-gray-300 ml-0.5" />;
}

function StateBadge({ state }) {
  const map = {
    DONE: { colorScheme: 'green', label: 'Done' },
    RUNNING: { colorScheme: 'purple', label: 'Running...' },
    FAILED: { colorScheme: 'red', label: 'Failed' },
    BLOCKED: { colorScheme: 'red', label: 'Blocked' },
    NEEDS_ATTENTION: { colorScheme: 'orange', label: 'Attention' },
    SKIPPED: { colorScheme: 'gray', label: 'Skipped' },
    WAITING: { colorScheme: 'gray', label: 'Waiting' },
  };
  const cfg = map[state] || map.WAITING;
  return (
    <Badge colorScheme={cfg.colorScheme} fontSize="10px" borderRadius="4px">
      {cfg.label}
    </Badge>
  );
}
