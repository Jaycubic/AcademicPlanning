// Code/src/pages/planning/workflow/stages/SetupStage.jsx
import React, { useState, useEffect } from 'react';
import {
  Box,
  Heading,
  Text,
  VStack,
  HStack,
  SimpleGrid,
  Checkbox,
  Button,
  Badge,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Divider,
  Switch,
  FormControl,
  FormLabel,
  FormHelperText,
  Spinner,
  Center,
  useToast,
  Tag,
  TagLabel,
  TagCloseButton,
  Icon,
  Tooltip,
} from '@chakra-ui/react';
import {
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  CheckCircleIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { setupService } from '../../../../services/planning/setupService';

const SEVERITY_BADGES = {
  BLOCKER: { colorScheme: 'red', icon: ExclamationCircleIcon, label: 'BLOCKER' },
  WARNING: { colorScheme: 'orange', icon: ExclamationTriangleIcon, label: 'WARNING' },
  INFO:    { colorScheme: 'blue', icon: InformationCircleIcon, label: 'INFO' },
};

export default function SetupStage({ cycle, stage, onDataMutated }) {
  const toast = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [setupData, setSetupData] = useState(null);

  // Editable local state
  const [selectedBatches, setSelectedBatches] = useState([]);
  const [mandatoryAttributes, setMandatoryAttributes] = useState([]);
  const [electiveAttributes, setElectiveAttributes] = useState([]);
  const [excludeCompleted, setExcludeCompleted] = useState(true);

  const cycleId = cycle?.id || cycle?.cycle_id;

  const loadSetup = async () => {
    if (!cycleId) return;
    setIsLoading(true);
    try {
      const res = await setupService.getSetup(cycleId);
      const data = res.data || res;
      setSetupData(data);

      setSelectedBatches(data.scope?.selected_batches || []);
      setMandatoryAttributes(data.attributeRules?.mandatory || ['Core', 'Capstone', 'Foundation Core']);
      setElectiveAttributes(data.attributeRules?.elective || ['Elective', 'Liberal Education', 'Value Added Courses', 'Experiential Learning']);
      setExcludeCompleted(data.excludeCompleted ?? true);
    } catch (err) {
      toast({
        title: 'Failed to load Setup data',
        description: err.message,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSetup();
  }, [cycleId]);

  const handleToggleBatch = (batch) => {
    setSelectedBatches(prev =>
      prev.includes(batch) ? prev.filter(b => b !== batch) : [...prev, batch]
    );
  };

  const handleSelectAllBatches = () => {
    const all = (setupData?.scope?.in_scope || []).map(b => b.batch);
    setSelectedBatches(all);
  };

  const handleDeselectAllBatches = () => {
    setSelectedBatches([]);
  };

  // Move attribute between mandatory and elective
  const moveToElective = (attr) => {
    setMandatoryAttributes(prev => prev.filter(a => a !== attr));
    if (!electiveAttributes.includes(attr)) {
      setElectiveAttributes(prev => [...prev, attr]);
    }
  };

  const moveToMandatory = (attr) => {
    setElectiveAttributes(prev => prev.filter(a => a !== attr));
    if (!mandatoryAttributes.includes(attr)) {
      setMandatoryAttributes(prev => [...prev, attr]);
    }
  };

  const handleSave = async () => {
    if (!cycleId) return;
    setIsSaving(true);
    try {
      const payload = {
        batches: selectedBatches,
        attributeRules: {
          mandatory: mandatoryAttributes,
          elective: electiveAttributes,
        },
        excludeCompleted,
      };

      const res = await setupService.updateSetup(cycleId, payload);
      setSetupData(res.data || res);
      toast({
        title: 'Setup Saved',
        description: 'Planning scope and attribute rules updated successfully.',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
      if (onDataMutated) {
        await onDataMutated();
      }
    } catch (err) {
      toast({
        title: 'Save Failed',
        description: err.message,
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <Center py={16}>
        <Spinner size="lg" color="blue.500" />
      </Center>
    );
  }

  const scope = setupData?.scope || {};
  const inScopeBatches = scope.in_scope || [];
  const missingAnnexure = scope.missing_annexure || [];
  const missingStudents = scope.missing_students || [];
  const readiness = setupData?.readiness || [];

  const blockerCount = readiness.filter(r => r.severity === 'BLOCKER').length;
  const warningCount = readiness.filter(r => r.severity === 'WARNING').length;

  const totalStudentsSelected = inScopeBatches
    .filter(b => selectedBatches.includes(b.batch))
    .reduce((acc, b) => acc + (b.total_students || 0), 0);

  return (
    <VStack align="stretch" spacing={6}>
      {/* 1. Summary Line (Phase 3 spec: No stat-card wall; one summary line) */}
      <Box
        p={4}
        bg="gray.50"
        borderRadius="12px"
        border="1px solid"
        borderColor="gray.200"
      >
        <HStack justify="space-between" wrap="wrap" spacing={4}>
          <HStack spacing={3}>
            <Text fontSize="sm" fontWeight="700" color="gray.800">
              Academic Year: <Badge colorScheme="purple">{setupData?.academic_year || cycle?.academic_year}</Badge>
            </Text>
            <Text fontSize="sm" color="gray.600">
              Selected: <strong>{selectedBatches.length}</strong> of {inScopeBatches.length} cohorts
              ({totalStudentsSelected.toLocaleString()} students)
            </Text>
          </HStack>

          <HStack spacing={2}>
            {blockerCount > 0 ? (
              <Badge colorScheme="red" px={2} py={0.5} borderRadius="full">
                {blockerCount} Blocker{blockerCount > 1 ? 's' : ''}
              </Badge>
            ) : (
              <Badge colorScheme="green" px={2} py={0.5} borderRadius="full">
                0 Blockers
              </Badge>
            )}
            {warningCount > 0 && (
              <Badge colorScheme="orange" px={2} py={0.5} borderRadius="full">
                {warningCount} Warning{warningCount > 1 ? 's' : ''}
              </Badge>
            )}
            {setupData?.prior_cycle && (
              <Badge colorScheme="blue" px={2} py={0.5} borderRadius="full">
                Prior: {setupData.prior_cycle.name}
              </Badge>
            )}
          </HStack>
        </HStack>
      </Box>

      {/* 2. Planning Scope (Cohort Selection) */}
      <Box
        p={5}
        bg="white"
        borderRadius="14px"
        border="1px solid"
        borderColor="gray.200"
      >
        <HStack justify="space-between" mb={3}>
          <Box>
            <Heading size="xs" textTransform="uppercase" letterSpacing="wider" color="gray.700">
              Cohort / Batch Scope
            </Heading>
            <Text fontSize="xs" color="gray.500">
              Select which student batches are included in this planning cycle.
            </Text>
          </Box>
          <HStack spacing={2}>
            <Button size="xs" variant="outline" onClick={handleSelectAllBatches}>
              Select All
            </Button>
            <Button size="xs" variant="ghost" onClick={handleDeselectAllBatches}>
              Clear
            </Button>
          </HStack>
        </HStack>

        <SimpleGrid columns={{ base: 1, sm: 2, md: 3, lg: 4 }} spacing={3} mt={3}>
          {inScopeBatches.map(b => {
            const isChecked = selectedBatches.includes(b.batch);
            return (
              <Box
                key={b.batch}
                p={3}
                borderRadius="10px"
                border="1px solid"
                borderColor={isChecked ? 'blue.300' : 'gray.200'}
                bg={isChecked ? 'blue.50' : 'white'}
                transition="all 0.15s"
                cursor="pointer"
                onClick={() => handleToggleBatch(b.batch)}
              >
                <HStack justify="space-between" align="center">
                  <Checkbox
                    isChecked={isChecked}
                    onChange={() => handleToggleBatch(b.batch)}
                    colorScheme="blue"
                    onClick={e => e.stopPropagation()}
                  >
                    <Text fontSize="sm" fontWeight="600" color="gray.800">
                      {b.batch}
                    </Text>
                  </Checkbox>
                  <Badge colorScheme="gray" fontSize="xs">
                    {b.total_students} sts
                  </Badge>
                </HStack>
                <HStack spacing={1} mt={1} pl={6} fontSize="11px" color="gray.500">
                  <Text>{b.with_major} with major</Text>
                  {b.without_major > 0 && (
                    <Text color="orange.600">({b.without_major} undeclared)</Text>
                  )}
                </HStack>
              </Box>
            );
          })}
        </SimpleGrid>

        {/* Scope Anomalies (if batches missing Annexure or students) */}
        {(missingAnnexure.length > 0 || missingStudents.length > 0) && (
          <Box mt={4} p={3} bg="amber.50" borderRadius="8px" border="1px dashed" borderColor="amber.300">
            <Text fontSize="xs" fontWeight="700" color="amber.900" mb={1}>
              Scope Discrepancies (Not Silently Dropped):
            </Text>
            {missingAnnexure.map(m => (
              <Text key={m.batch} fontSize="xs" color="amber.800">
                • <strong>{m.batch}</strong>: Has {m.total_students} students in StudentsMajorMinor, but NO courses in Annexure.
              </Text>
            ))}
            {missingStudents.map(m => (
              <Text key={m.batch} fontSize="xs" color="amber.800">
                • <strong>{m.batch}</strong>: Has course offerings in Annexure, but 0 enrolled students.
              </Text>
            ))}
          </Box>
        )}
      </Box>

      {/* 3. Course Attribute Rules Configuration */}
      <Box
        p={5}
        bg="white"
        borderRadius="14px"
        border="1px solid"
        borderColor="gray.200"
      >
        <Heading size="xs" textTransform="uppercase" letterSpacing="wider" color="gray.700" mb={1}>
          Course Attribute Rules
        </Heading>
        <Text fontSize="xs" color="gray.500" mb={4}>
          Classify course attributes into Mandatory (auto-allocated to all qualifying students) vs Elective (allocated via preference imports). Click an attribute tag to move it between categories.
        </Text>

        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={6}>
          {/* Mandatory Attributes */}
          <Box p={4} borderRadius="10px" bg="blue.50" border="1px solid" borderColor="blue.200">
            <HStack justify="space-between" mb={3}>
              <Text fontSize="sm" fontWeight="700" color="blue.900">
                Mandatory Allocation Attributes
              </Text>
              <Badge colorScheme="blue">{mandatoryAttributes.length}</Badge>
            </HStack>
            <HStack wrap="wrap" spacing={2}>
              {mandatoryAttributes.map(attr => (
                <Tooltip key={attr} label="Click to move to Elective" placement="top">
                  <Tag
                    size="md"
                    colorScheme="blue"
                    borderRadius="full"
                    cursor="pointer"
                    _hover={{ opacity: 0.8 }}
                    onClick={() => moveToElective(attr)}
                  >
                    <TagLabel>{attr}</TagLabel>
                    <TagCloseButton onClick={(e) => { e.stopPropagation(); moveToElective(attr); }} />
                  </Tag>
                </Tooltip>
              ))}
            </HStack>
          </Box>

          {/* Elective Attributes */}
          <Box p={4} borderRadius="10px" bg="purple.50" border="1px solid" borderColor="purple.200">
            <HStack justify="space-between" mb={3}>
              <Text fontSize="sm" fontWeight="700" color="purple.900">
                Elective / Preference Attributes
              </Text>
              <Badge colorScheme="purple">{electiveAttributes.length}</Badge>
            </HStack>
            <HStack wrap="wrap" spacing={2}>
              {electiveAttributes.map(attr => (
                <Tooltip key={attr} label="Click to move to Mandatory" placement="top">
                  <Tag
                    size="md"
                    colorScheme="purple"
                    borderRadius="full"
                    cursor="pointer"
                    _hover={{ opacity: 0.8 }}
                    onClick={() => moveToMandatory(attr)}
                  >
                    <TagLabel>{attr}</TagLabel>
                    <TagCloseButton onClick={(e) => { e.stopPropagation(); moveToMandatory(attr); }} />
                  </Tag>
                </Tooltip>
              ))}
            </HStack>
          </Box>
        </SimpleGrid>

        <HStack spacing={6} mt={5} pt={4} borderTop="1px solid" borderColor="gray.100">
          <FormControl display="flex" alignItems="center">
            <Switch
              id="exclude-completed"
              isChecked={excludeCompleted}
              onChange={e => setExcludeCompleted(e.target.checked)}
              colorScheme="blue"
              mr={3}
            />
            <Box>
              <FormLabel htmlFor="exclude-completed" mb="0" fontSize="sm" fontWeight="600">
                Exclude Completed Courses
              </FormLabel>
              <FormHelperText fontSize="xs">
                Students will not be re-allocated courses they have already passed in prior terms.
              </FormHelperText>
            </Box>
          </FormControl>
        </HStack>
      </Box>

      {/* 4. Data Readiness Checks */}
      <Box
        p={5}
        bg="white"
        borderRadius="14px"
        border="1px solid"
        borderColor="gray.200"
      >
        <Heading size="xs" textTransform="uppercase" letterSpacing="wider" color="gray.700" mb={1}>
          Data Readiness Findings
        </Heading>
        <Text fontSize="xs" color="gray.500" mb={4}>
          System checks verifying whether Annexure and student records can support allocation.
        </Text>

        <VStack align="stretch" spacing={3}>
          {readiness.map(finding => {
            const badgeMeta = SEVERITY_BADGES[finding.severity] || SEVERITY_BADGES.INFO;
            return (
              <Box
                key={finding.code}
                p={4}
                borderRadius="10px"
                border="1px solid"
                borderColor={
                  finding.severity === 'BLOCKER'
                    ? 'red.200'
                    : finding.severity === 'WARNING'
                    ? 'orange.200'
                    : 'blue.200'
                }
                bg={
                  finding.severity === 'BLOCKER'
                    ? 'red.50'
                    : finding.severity === 'WARNING'
                    ? 'orange.50'
                    : 'blue.50'
                }
              >
                <HStack justify="space-between" align="flex-start" mb={1}>
                  <HStack spacing={2}>
                    <Icon
                      as={badgeMeta.icon}
                      boxSize={5}
                      color={
                        finding.severity === 'BLOCKER'
                          ? 'red.600'
                          : finding.severity === 'WARNING'
                          ? 'orange.600'
                          : 'blue.600'
                      }
                    />
                    <Text fontSize="sm" fontWeight="700" color="gray.800">
                      {finding.title}
                    </Text>
                  </HStack>
                  <Badge colorScheme={badgeMeta.colorScheme}>{badgeMeta.label}</Badge>
                </HStack>
                <Text fontSize="xs" color="gray.700" pl={7} mb={2}>
                  {finding.message}
                </Text>

                {finding.sample && finding.sample.length > 0 && (
                  <Box pl={7} mt={1}>
                    <Text fontSize="11px" fontWeight="600" color="gray.500">
                      Sample ({finding.sample.length}):
                    </Text>
                    <HStack wrap="wrap" spacing={1} mt={1}>
                      {finding.sample.map((item, idx) => (
                        <Badge key={idx} variant="outline" fontSize="10px" colorScheme="gray">
                          {item}
                        </Badge>
                      ))}
                    </HStack>
                  </Box>
                )}
              </Box>
            );
          })}
        </VStack>
      </Box>

      {/* Save Action Bar */}
      <HStack justify="flex-end" pt={2}>
        <Button
          colorScheme="blue"
          onClick={handleSave}
          isLoading={isSaving}
          loadingText="Saving Setup..."
          px={6}
        >
          Save Setup Configuration
        </Button>
      </HStack>
    </VStack>
  );
}
