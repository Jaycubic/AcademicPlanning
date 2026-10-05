// src/components/planning/guide/StartPlanningWizard.jsx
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
  Input,
  Select,
  RadioGroup,
  Radio,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
  Alert,
  AlertIcon,
  Box,
  Divider,
  useToast,
} from '@chakra-ui/react';
import { SparklesIcon, ArrowRightIcon, ArrowLeftIcon } from '@heroicons/react/24/outline';
import { guideService } from '../../../services/planning/guideService';

export function StartPlanningWizard({
  isOpen,
  onClose,
  startContext,
  onCycleCreated,
}) {
  const toast = useToast();
  const suggested = startContext?.suggested || {};
  const ledgerYears = startContext?.ledger_years || [];

  const [step, setStep] = useState(1);
  const [academicYear, setAcademicYear] = useState('');
  const [annexureYear, setAnnexureYear] = useState('');
  const [priorCycleId, setPriorCycleId] = useState(null);
  const [copySource, setCopySource] = useState('PRIOR_CYCLE');
  const [copyFaculty, setCopyFaculty] = useState('REGULAR_ONLY');
  const [defaultCapacity, setDefaultCapacity] = useState(40);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Initialize values from suggestions when opened
  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setAcademicYear(suggested.academic_year || 'AY 2027-28');
      setAnnexureYear(suggested.annexure_academic_year || ledgerYears[0]?.academic_year || '2027-28');
      setPriorCycleId(suggested.prior_cycle_id || null);
      setCopySource(suggested.prior_cycle_id ? 'PRIOR_CYCLE' : 'NONE');
      setCopyFaculty('REGULAR_ONLY');
      setDefaultCapacity(suggested.default_capacity || 40);
    }
  }, [isOpen, suggested, ledgerYears]);

  const selectedLedger = ledgerYears.find((ly) => ly.academic_year === annexureYear);
  const hasIncompleteSourceType = selectedLedger && selectedLedger.with_source_type_pct < 100;

  const handleCreate = async (runPipeline = false) => {
    setIsSubmitting(true);
    try {
      const payload = {
        academic_year: academicYear.trim(),
        annexure_academic_year: annexureYear.trim(),
        prior_cycle_id: copySource === 'PRIOR_CYCLE' ? priorCycleId : null,
        default_capacity: Number(defaultCapacity) || 40,
        copy_forward: {
          source: copySource,
          faculty: copyFaculty,
        },
        run_pipeline: runPipeline,
      };

      const res = await guideService.startCycle(payload);
      const cycle = res.data?.cycle || res.data;
      const jobId = res.data?.jobId || null;

      toast({
        title: 'Planning year created',
        description: `Created ${cycle.academic_year} successfully.`,
        status: 'success',
        duration: 4000,
      });

      onClose();
      if (onCycleCreated) {
        onCycleCreated({ cycle, jobId });
      }
    } catch (err) {
      toast({
        title: 'Failed to create planning year',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 6000,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg">
      <ModalOverlay bg="blackAlpha.600" backdropFilter="blur(2px)" />
      <ModalContent borderRadius="16px">
        <ModalHeader borderBottom="1px solid" borderColor="#E2E8F0" pb={3}>
          <HStack justify="space-between" align="center">
            <Box>
              <Text fontSize="md" fontWeight="700" color="#111827">
                Start Academic Planning
              </Text>
              <Text fontSize="xs" color="#6B7280" fontWeight="400">
                Step {step} of 3
              </Text>
            </Box>
          </HStack>
        </ModalHeader>

        <ModalBody py={4}>
          {step === 1 && (
            <VStack spacing={4} align="stretch">
              <Box>
                <Text fontSize="sm" fontWeight="600" color="#1F2937" mb={1}>
                  1. Which academic year are you planning for?
                </Text>
                <Input
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  placeholder="e.g. AY 2027-28"
                  size="sm"
                  borderRadius="8px"
                />
                <Text fontSize="xs" color="#6B7280" mt={1}>
                  This creates a clean planning cycle with its own settings, classes, and faculty.
                </Text>
              </Box>

              <Box>
                <Text fontSize="sm" fontWeight="600" color="#1F2937" mb={1}>
                  Course allocation data to use:
                </Text>
                <Select
                  value={annexureYear}
                  onChange={(e) => setAnnexureYear(e.target.value)}
                  size="sm"
                  borderRadius="8px"
                >
                  {ledgerYears.map((ly) => (
                    <option key={ly.academic_year} value={ly.academic_year}>
                      {ly.academic_year} ({ly.students.toLocaleString()} students · {ly.rows.toLocaleString()} course allocations)
                    </option>
                  ))}
                </Select>
                <Text fontSize="xs" color="#6B7280" mt={1}>
                  Students must be allocated in Course Allocation to calculate course demand.
                </Text>
              </Box>

              {hasIncompleteSourceType && (
                <Alert status="warning" borderRadius="8px" fontSize="xs">
                  <AlertIcon />
                  <Box>
                    <Text fontWeight="600">Allocation source data is missing Major/Minor labels.</Text>
                    <Text>
                      We recommend re-running Course Allocation for {annexureYear} before proceeding.
                    </Text>
                  </Box>
                </Alert>
              )}
            </VStack>
          )}

          {step === 2 && (
            <VStack spacing={4} align="stretch">
              <Box>
                <Text fontSize="sm" fontWeight="600" color="#1F2937" mb={1}>
                  2. Reuse last year's plan?
                </Text>
                <Text fontSize="xs" color="#6B7280" mb={3}>
                  Second-, third- and fourth-year classes are always calculated from students' Major/Minor choices, never copied.
                </Text>

                <RadioGroup value={copySource} onChange={setCopySource}>
                  <VStack align="stretch" spacing={2.5}>
                    <Radio value="PRIOR_CYCLE" isDisabled={!priorCycleId}>
                      <Box fontSize="xs">
                        <Text fontWeight="600">
                          Copy first-year, postgraduate and Foundation Core classes from prior plan (recommended)
                        </Text>
                        <Text color="#6B7280">
                          {suggested.prior_reason || (priorCycleId ? `From Cycle #${priorCycleId}` : 'No prior cycle available')}
                        </Text>
                      </Box>
                    </Radio>

                    <Radio value="FOUNDATION_CORE_PLANNING">
                      <Box fontSize="xs">
                        <Text fontWeight="600">Copy from Foundation Core Records only</Text>
                        <Text color="#6B7280">Re-uses Foundation Core courses without copying from a prior cycle.</Text>
                      </Box>
                    </Radio>

                    <Radio value="NONE">
                      <Box fontSize="xs">
                        <Text fontWeight="600">Start empty</Text>
                        <Text color="#6B7280">All classes will be generated purely from demand.</Text>
                      </Box>
                    </Radio>
                  </VStack>
                </RadioGroup>
              </Box>

              {copySource !== 'NONE' && (
                <Box pl={4} borderLeft="2px solid #E2E8F0">
                  <Text fontSize="xs" fontWeight="600" color="#374151" mb={2}>
                    Faculty assignments to bring forward:
                  </Text>
                  <RadioGroup value={copyFaculty} onChange={setCopyFaculty}>
                    <VStack align="stretch" spacing={1.5} fontSize="xs">
                      <Radio value="REGULAR_ONLY">Keep Regular faculty names only (recommended)</Radio>
                      <Radio value="NONE">No faculty (leave sections unassigned)</Radio>
                      <Radio value="ALL">All faculty (including visiting)</Radio>
                    </VStack>
                  </RadioGroup>
                </Box>
              )}
            </VStack>
          )}

          {step === 3 && (
            <VStack spacing={4} align="stretch">
              <Box>
                <Text fontSize="sm" fontWeight="600" color="#1F2937" mb={1}>
                  3. Default class size (capacity)
                </Text>
                <HStack maxW="180px">
                  <NumberInput
                    size="sm"
                    value={defaultCapacity}
                    min={10}
                    max={200}
                    onChange={(val) => setDefaultCapacity(val)}
                  >
                    <NumberInputField borderRadius="8px" />
                    <NumberInputStepper>
                      <NumberIncrementStepper />
                      <NumberDecrementStepper />
                    </NumberInputStepper>
                  </NumberInput>
                  <Text fontSize="xs" color="#6B7280">
                    seats / section
                  </Text>
                </HStack>
                <Text fontSize="xs" color="#6B7280" mt={1}>
                  You can change it per course later (Planning Console → Capacity Policies or in the Grid).
                </Text>
              </Box>

              <Divider />

              {/* Summary box */}
              <Box p={3} bg="#F8FAFC" borderRadius="8px" fontSize="xs">
                <Text fontWeight="700" color="#1F2937" mb={1.5}>
                  Plan Summary:
                </Text>
                <VStack align="stretch" spacing={1} color="#4B5563">
                  <Text>• Planning year: <strong>{academicYear}</strong></Text>
                  <Text>• Course allocation source: <strong>{annexureYear}</strong></Text>
                  <Text>• Prior plan copy: <strong>{copySource}</strong></Text>
                  <Text>• Default capacity: <strong>{defaultCapacity} seats</strong></Text>
                </VStack>
              </Box>
            </VStack>
          )}
        </ModalBody>

        <ModalFooter borderTop="1px solid" borderColor="#E2E8F0" pt={3}>
          <HStack justify="space-between" w="full">
            {step > 1 ? (
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<ArrowLeftIcon className="h-4 w-4" />}
                onClick={() => setStep((s) => s - 1)}
                isDisabled={isSubmitting}
              >
                Back
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={onClose} isDisabled={isSubmitting}>
                Cancel
              </Button>
            )}

            <HStack spacing={2}>
              {step < 3 ? (
                <Button
                  size="sm"
                  colorScheme="blue"
                  rightIcon={<ArrowRightIcon className="h-4 w-4" />}
                  onClick={() => setStep((s) => s + 1)}
                  isDisabled={!academicYear.trim()}
                >
                  Next
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleCreate(false)}
                    isLoading={isSubmitting}
                  >
                    Create plan
                  </Button>
                  <Button
                    size="sm"
                    colorScheme="purple"
                    leftIcon={<SparklesIcon className="h-4 w-4" />}
                    onClick={() => handleCreate(true)}
                    isLoading={isSubmitting}
                  >
                    Create and run planning
                  </Button>
                </>
              )}
            </HStack>
          </HStack>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
