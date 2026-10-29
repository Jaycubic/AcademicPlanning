// Code/src/pages/planning/workflow/stages/SetupStage.jsx
import { useCallback, useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import {
  Box,
  Heading,
  Text,
  VStack,
  HStack,
  Stack,
  SimpleGrid,
  Checkbox,
  Button,
  Badge,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Spinner,
  Center,
  useToast,
  Tag,
  TagLabel,
  Icon,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  Input,
  InputGroup,
  InputLeftElement,
  Accordion,
  AccordionItem,
  AccordionButton,
  AccordionPanel,
  AccordionIcon,
} from '@chakra-ui/react';
import {
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  CheckCircleIcon,
  MagnifyingGlassIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { setupService } from '../../../../services/planning/setupService';
import { notifyPlanningError } from '../../../../utils/planningToast';

const SEVERITY_BADGES = {
  BLOCKER: { colorScheme: 'red', icon: ExclamationCircleIcon, label: 'BLOCKER' },
  WARNING: { colorScheme: 'orange', icon: ExclamationTriangleIcon, label: 'WARNING' },
  INFO:    { colorScheme: 'blue', icon: InformationCircleIcon, label: 'INFO' },
};

export default function SetupStage({ cycle, onDataMutated }) {
  const toast = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [setupData, setSetupData] = useState(null);
  const [validatedAt, setValidatedAt] = useState(null);

  // Editable local state
  const [selectedBatches, setSelectedBatches] = useState([]);
  const [mandatoryAttributes, setMandatoryAttributes] = useState([]);
  const [electiveAttributes, setElectiveAttributes] = useState([]);
  const [batchSearch, setBatchSearch] = useState('');

  const cycleId = cycle?.id || cycle?.cycle_id;

  const loadSetup = useCallback(async () => {
    if (!cycleId) return;
    setIsLoading(true);
    try {
      const res = await setupService.getSetup(cycleId);
      const data = res.data || res;
      setSetupData(data);

      setSelectedBatches(data.scope?.selected_batches || []);
      setMandatoryAttributes(data.attributeRules?.mandatory || ['Core', 'Capstone', 'Foundation Core']);
      setElectiveAttributes(data.attributeRules?.elective || ['Elective', 'Liberal Education', 'Value Added Courses', 'Experiential Learning']);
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
  }, [cycleId, toast]);

  useEffect(() => {
    loadSetup();
  }, [loadSetup]);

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
        excludeCompleted: true,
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
      notifyPlanningError(toast, err, 'Save Failed', { stageName: 'SETUP' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleValidate = async () => {
    if (!cycleId) return;
    setIsValidating(true);
    try {
      const res = await setupService.getSetup(cycleId);
      const data = res.data || res;
      setSetupData(data);
      setValidatedAt(new Date());
      toast({
        title: 'Data validation complete',
        description: `${data.readiness?.length || 0} readiness finding(s) returned from the latest source data.`,
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (err) {
      notifyPlanningError(toast, err, 'Validation Failed', { stageName: 'SETUP' });
    } finally {
      setIsValidating(false);
    }
  };

  if (isLoading) {
    return (
      <Center py={16}>
        <Spinner size="lg" color="blue.500" />
      </Center>
    );
  }

  SetupStage.propTypes = {
    cycle: PropTypes.shape({
      id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
      cycle_id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
      academic_year: PropTypes.string,
    }).isRequired,
    onDataMutated: PropTypes.func,
  };

  const scope = setupData?.scope || {};
  const inScopeBatches = scope.in_scope || [];
  const missingAnnexure = scope.missing_annexure || [];
  const missingStudents = scope.missing_students || [];
  const readiness = setupData?.readiness || [];

  const blockerCount = readiness.filter(r => r.severity === 'BLOCKER').length;
  const warningCount = readiness.filter(r => r.severity === 'WARNING').length;

  const totalStudentsSelected = inScopeBatches
    .filter(b => selectedBatches.includes(b.batch))
    .reduce((acc, b) => acc + (Number(b.total_students) || 0), 0);
  const filteredBatches = inScopeBatches.filter(b =>
    b.batch.toLowerCase().includes(batchSearch.trim().toLowerCase())
  );
  const discrepancyCount = missingAnnexure.length + missingStudents.length;

  return (
    <VStack align="stretch" spacing={4}>
      {/* 1. Summary Line (Phase 3 spec: No stat-card wall; one summary line) */}
      <Box
        position="sticky"
        top={0}
        zIndex={2}
        p={3}
        bg="white"
        borderRadius="12px"
        border="1px solid"
        borderColor="gray.200"
        boxShadow="sm"
      >
        <HStack justify="space-between" wrap="wrap" spacing={4}>
          <HStack spacing={3}>
            <Text fontSize="sm" fontWeight="700" color="gray.800">
              Academic Year: <Badge colorScheme="purple">{setupData?.academic_year || cycle?.academic_year}</Badge>
            </Text>
            <Text fontSize="sm" color="gray.600">
              {selectedBatches.length} of {inScopeBatches.length} eligible cohorts
              <Text as="span" color="gray.400"> · </Text>
              {totalStudentsSelected.toLocaleString()} students
            </Text>
          </HStack>

          <HStack spacing={2} wrap="wrap">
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
            <Button
              size="sm"
              colorScheme="blue"
              onClick={handleSave}
              isLoading={isSaving}
              loadingText="Saving..."
            >
              Save setup
            </Button>
          </HStack>
        </HStack>
      </Box>

      <Tabs colorScheme="blue" variant="enclosed">
        <TabList overflowX="auto" whiteSpace="nowrap">
          <Tab>
            Cohort scope <Badge ml={2} colorScheme="blue">{selectedBatches.length}/{inScopeBatches.length}</Badge>
          </Tab>
          <Tab>
            Course rules <Badge ml={2} colorScheme="gray">{mandatoryAttributes.length + electiveAttributes.length}</Badge>
          </Tab>
          <Tab>
            Data readiness
            {blockerCount > 0 && <Badge ml={2} colorScheme="red">{blockerCount}</Badge>}
            {warningCount > 0 && <Badge ml={1} colorScheme="orange">{warningCount}</Badge>}
          </Tab>
        </TabList>

        <TabPanels>
          <TabPanel px={0}>
            <Box p={5} bg="white" borderRadius="0 0 14px 14px" border="1px solid" borderTop="0" borderColor="gray.200">
              <HStack justify="space-between" align="flex-start" mb={4} wrap="wrap">
                <Box>
                  <Heading size="sm" color="gray.800">Choose cohorts for this planning cycle</Heading>
                  <Text fontSize="sm" color="gray.500" mt={1}>
                    Only cohorts with both Annexure courses and student records can be included.
                  </Text>
                </Box>
                <HStack spacing={2}>
                  <Button size="sm" variant="outline" onClick={handleSelectAllBatches} isDisabled={!inScopeBatches.length}>
                    Select all eligible
                  </Button>
                  <Button size="sm" variant="ghost" onClick={handleDeselectAllBatches} isDisabled={!selectedBatches.length}>
                    Clear selection
                  </Button>
                </HStack>
              </HStack>

              {inScopeBatches.length > 0 ? (
                <>
                  <InputGroup size="sm" mb={3} maxW="sm">
                    <InputLeftElement pointerEvents="none">
                      <Icon as={MagnifyingGlassIcon} color="gray.400" />
                    </InputLeftElement>
                    <Input
                      aria-label="Search eligible cohorts"
                      placeholder="Find a cohort"
                      value={batchSearch}
                      onChange={e => setBatchSearch(e.target.value)}
                    />
                  </InputGroup>
                  <Box maxH="420px" overflowY="auto" pr={2}>
                    {filteredBatches.length ? (
                      <SimpleGrid columns={{ base: 1, sm: 2, md: 3 }} spacing={2}>
                        {filteredBatches.map(b => {
                          const isChecked = selectedBatches.includes(b.batch);
                          return (
                            <Box
                              key={b.batch}
                              p={3}
                              borderRadius="10px"
                              border="1px solid"
                              borderColor={isChecked ? 'blue.300' : 'gray.200'}
                              bg={isChecked ? 'blue.50' : 'white'}
                              cursor="pointer"
                              _hover={{ borderColor: 'blue.300', bg: 'blue.50' }}
                              onClick={() => handleToggleBatch(b.batch)}
                            >
                              <HStack justify="space-between">
                                <Checkbox
                                  isChecked={isChecked}
                                  onChange={() => handleToggleBatch(b.batch)}
                                  colorScheme="blue"
                                  onClick={e => e.stopPropagation()}
                                >
                                  <Text fontSize="sm" fontWeight="600" color="gray.800">{b.batch}</Text>
                                </Checkbox>
                                <Badge colorScheme="gray">{b.total_students.toLocaleString()} students</Badge>
                              </HStack>
                              <Text mt={1} pl={6} fontSize="xs" color="gray.500">
                                {b.with_major.toLocaleString()} declared majors
                                {b.without_major > 0 ? ` · ${b.without_major.toLocaleString()} undeclared` : ''}
                              </Text>
                            </Box>
                          );
                        })}
                      </SimpleGrid>
                    ) : (
                      <Text py={6} textAlign="center" color="gray.500" fontSize="sm">
                        No eligible cohorts match “{batchSearch}”.
                      </Text>
                    )}
                  </Box>
                </>
              ) : (
                <Alert status="warning" borderRadius="md">
                  <AlertIcon />
                  <Box>
                    <AlertTitle>No eligible cohorts found</AlertTitle>
                    <AlertDescription fontSize="sm">
                      There are no cohorts with both student records and Annexure courses for this academic year.
                      Select-all is unavailable until the source data is corrected.
                    </AlertDescription>
                  </Box>
                </Alert>
              )}

              {discrepancyCount > 0 && (
                <Accordion allowToggle mt={4}>
                  <AccordionItem border="1px solid" borderColor="orange.200" borderRadius="md">
                    <AccordionButton px={3} py={2}>
                      <HStack flex="1" textAlign="left">
                        <Text fontSize="sm" fontWeight="semibold" color="orange.800">Cohorts excluded from selection</Text>
                        <Badge colorScheme="orange">{discrepancyCount}</Badge>
                      </HStack>
                      <AccordionIcon />
                    </AccordionButton>
                    <AccordionPanel pt={2}>
                      <Text fontSize="xs" color="gray.600" mb={3}>
                        These records are shown for investigation but are not selectable until both sources are available.
                      </Text>
                      <Box maxH="260px" overflowY="auto">
                        <Stack spacing={2}>
                          {missingAnnexure.map(m => (
                            <HStack key={`annexure-${m.batch}`} justify="space-between" align="flex-start" fontSize="sm">
                              <Text fontWeight="semibold">{m.batch}</Text>
                              <Text color="orange.700" textAlign="right">
                                {m.total_students.toLocaleString()} students · no Annexure courses
                              </Text>
                            </HStack>
                          ))}
                          {missingStudents.map(m => (
                            <HStack key={`students-${m.batch}`} justify="space-between" align="flex-start" fontSize="sm">
                              <Text fontWeight="semibold">{m.batch}</Text>
                              <Text color="orange.700" textAlign="right">Annexure courses · no student records</Text>
                            </HStack>
                          ))}
                        </Stack>
                      </Box>
                    </AccordionPanel>
                  </AccordionItem>
                </Accordion>
              )}
            </Box>
          </TabPanel>

          <TabPanel px={0}>
            <Box p={5} bg="white" borderRadius="0 0 14px 14px" border="1px solid" borderTop="0" borderColor="gray.200">
              <Heading size="sm" color="gray.800">How course attributes are classified</Heading>
              <Text fontSize="sm" color="gray.600" mt={1} mb={4}>
                These lists classify Annexure attribute labels as CORE or ELECTIVE for allocation.
                They do not select cohorts or courses. CORE matches take precedence; labels that match neither list default to ELECTIVE.
              </Text>

              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                <Box p={4} borderRadius="10px" bg="blue.50" border="1px solid" borderColor="blue.200">
                  <HStack justify="space-between" mb={2}>
                    <Box>
                      <Text fontSize="sm" fontWeight="700" color="blue.900">Classified as CORE</Text>
                      <Text fontSize="xs" color="blue.800">Courses matching any label in this list</Text>
                    </Box>
                    <Badge colorScheme="blue">{mandatoryAttributes.length}</Badge>
                  </HStack>
                  <VStack align="stretch" spacing={1}>
                    {mandatoryAttributes.map(attr => (
                      <HStack key={attr} justify="space-between" p={2} bg="white" borderRadius="md">
                        <Tag size="sm" colorScheme="blue"><TagLabel>{attr}</TagLabel></Tag>
                        <Button
                          size="xs"
                          variant="ghost"
                          rightIcon={<Icon as={ArrowRightIcon} />}
                          aria-label={`Move ${attr} to elective`}
                          onClick={() => moveToElective(attr)}
                        >
                          Move to elective
                        </Button>
                      </HStack>
                    ))}
                    {!mandatoryAttributes.length && <Text fontSize="sm" color="gray.500">No CORE labels configured.</Text>}
                  </VStack>
                </Box>

                <Box p={4} borderRadius="10px" bg="purple.50" border="1px solid" borderColor="purple.200">
                  <HStack justify="space-between" mb={2}>
                    <Box>
                      <Text fontSize="sm" fontWeight="700" color="purple.900">Classified as ELECTIVE</Text>
                      <Text fontSize="xs" color="purple.800">Courses matching any label in this list</Text>
                    </Box>
                    <Badge colorScheme="purple">{electiveAttributes.length}</Badge>
                  </HStack>
                  <VStack align="stretch" spacing={1}>
                    {electiveAttributes.map(attr => (
                      <HStack key={attr} justify="space-between" p={2} bg="white" borderRadius="md">
                        <Tag size="sm" colorScheme="purple"><TagLabel>{attr}</TagLabel></Tag>
                        <Button
                          size="xs"
                          variant="ghost"
                          leftIcon={<Icon as={ArrowLeftIcon} />}
                          aria-label={`Move ${attr} to core`}
                          onClick={() => moveToMandatory(attr)}
                        >
                          Move to CORE
                        </Button>
                      </HStack>
                    ))}
                    {!electiveAttributes.length && <Text fontSize="sm" color="gray.500">No ELECTIVE labels configured.</Text>}
                  </VStack>
                </Box>
              </SimpleGrid>

              <Alert status="info" mt={5} borderRadius="md">
                <AlertIcon />
                <Box>
                  <AlertTitle>Enrollment history is always checked</AlertTitle>
                  <AlertDescription fontSize="sm">
                    Courses marked Enrolled or Completed in undergraduate or postgraduate degree audits
                    are excluded from allocation for that student.
                  </AlertDescription>
                </Box>
              </Alert>
            </Box>
          </TabPanel>

          <TabPanel px={0}>
            <Box p={5} bg="white" borderRadius="0 0 14px 14px" border="1px solid" borderTop="0" borderColor="gray.200">
              <HStack justify="space-between" align="flex-start" mb={4} wrap="wrap">
                <Box>
                  <Heading size="sm" color="gray.800">Data readiness findings</Heading>
                  <Text fontSize="sm" color="gray.500" mt={1}>
                    Checks on the latest Annexure offerings and student records for this planning cycle.
                  </Text>
                  {validatedAt && (
                    <Text fontSize="xs" color="gray.500" mt={1}>
                      Last validated: {validatedAt.toLocaleString()}
                    </Text>
                  )}
                </Box>
                <HStack spacing={2} wrap="wrap">
                  <Badge colorScheme="red">{blockerCount} blockers</Badge>
                  <Badge colorScheme="orange">{warningCount} warnings</Badge>
                  <Badge colorScheme="blue">{readiness.filter(r => r.severity === 'INFO').length} info</Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    colorScheme="blue"
                    leftIcon={<Icon as={ArrowPathIcon} />}
                    onClick={handleValidate}
                    isLoading={isValidating}
                    loadingText="Validating..."
                    isDisabled={isSaving}
                  >
                    Validate latest data
                  </Button>
                </HStack>
              </HStack>

              {readiness.length ? (
                <SimpleGrid columns={{ base: 1, xl: 2 }} spacing={3}>
                  {readiness.map(finding => {
                    const badgeMeta = SEVERITY_BADGES[finding.severity] || SEVERITY_BADGES.INFO;
                    const color = finding.severity === 'BLOCKER'
                      ? { border: 'red.200', bg: 'red.50', icon: 'red.600' }
                      : finding.severity === 'WARNING'
                        ? { border: 'orange.200', bg: 'orange.50', icon: 'orange.600' }
                        : { border: 'blue.200', bg: 'blue.50', icon: 'blue.600' };
                    return (
                      <Box
                        key={finding.code}
                        p={4}
                        borderRadius="10px"
                        border="1px solid"
                        borderColor={color.border}
                        bg={color.bg}
                      >
                        <HStack justify="space-between" align="flex-start" mb={2}>
                          <HStack spacing={2}>
                            <Icon as={badgeMeta.icon} boxSize={5} color={color.icon} />
                            <Text fontSize="sm" fontWeight="700" color="gray.800">{finding.title}</Text>
                          </HStack>
                          <Badge colorScheme={badgeMeta.colorScheme}>{badgeMeta.label}</Badge>
                        </HStack>
                        <Text fontSize="sm" color="gray.700">{finding.message}</Text>
                        {(finding.items?.length > 0 || finding.sample?.length > 0) && (
                          <Accordion allowToggle mt={3}>
                            <AccordionItem border="0">
                              <AccordionButton px={0} py={1}>
                                <Text flex="1" textAlign="left" fontSize="xs" fontWeight="semibold">
                                  {finding.items?.length
                                    ? `Preview all records (${finding.items.length})`
                                    : `View examples (${finding.sample.length})`}
                                </Text>
                                <AccordionIcon />
                              </AccordionButton>
                              <AccordionPanel px={0} pb={0}>
                                <Box maxH="320px" overflowY="auto" pr={2}>
                                  <Stack spacing={1}>
                                    {(finding.items?.length ? finding.items : finding.sample).map((item, idx) => (
                                      <Badge
                                        key={`${finding.code}-${idx}`}
                                        variant="outline"
                                        fontSize="10px"
                                        colorScheme="gray"
                                        whiteSpace="normal"
                                        textAlign="left"
                                        py={1}
                                      >
                                        {item}
                                      </Badge>
                                    ))}
                                  </Stack>
                                </Box>
                              </AccordionPanel>
                            </AccordionItem>
                          </Accordion>
                        )}
                      </Box>
                    );
                  })}
                </SimpleGrid>
              ) : (
                <Alert status="success" borderRadius="md">
                  <Icon as={CheckCircleIcon} mr={3} />
                  <Box>
                    <AlertTitle>No readiness findings</AlertTitle>
                    <AlertDescription fontSize="sm">No data issues were reported for this cycle.</AlertDescription>
                  </Box>
                </Alert>
              )}
            </Box>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </VStack>
  );
}
