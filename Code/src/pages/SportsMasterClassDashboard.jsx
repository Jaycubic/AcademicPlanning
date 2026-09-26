/// src/pages/SportsMasterClassDashboard.jsx
// Admin screen: per-event registration counts by batch, search/list registrations
import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Flex, Text, Card,
  useToast, useColorModeValue, Input, InputGroup, InputLeftElement,
  Stack, Spinner, HStack, VStack, Button, ButtonGroup, Badge,
  Heading, Select, SimpleGrid, Stat, StatLabel, StatNumber,
  StatHelpText, IconButton, Tooltip, Tabs, TabList, TabPanels,
  Tab, TabPanel, Divider, Modal, ModalOverlay, ModalContent,
  ModalHeader, ModalFooter, ModalBody, ModalCloseButton, Image, Link,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon, ArrowPathIcon, ChevronLeftIcon, ChevronRightIcon,
  ArrowTopRightOnSquareIcon, CloudArrowUpIcon, ClockIcon,
} from '@heroicons/react/24/outline';
import { sportsMasterClassService } from '../services/sportsMasterClassService';

const MASTERCLASS_TERMS = [
  { label: 'Term-1', value: 1 },
  { label: 'Term-2', value: 2 },
  { label: 'Term-3', value: 3 },
  { label: 'Term-4', value: 4 },
];

export default function SportsMasterClassDashboard() {
  // Summary data
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);

  // Registration list
  const [registrations, setRegistrations] = useState([]);
  const [regLoading, setRegLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [eventFilter, setEventFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [needsReviewFilter, setNeedsReviewFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRegs, setTotalRegs] = useState(0);

  // Recalculate
  const [recalculating, setRecalculating] = useState(false);

  // Payment Proof Modal & Retries
  const [selectedReg, setSelectedReg] = useState(null);
  const [processingData, setProcessingData] = useState(null);
  const [processingLoading, setProcessingLoading] = useState(false);
  const [retryingOcr, setRetryingOcr] = useState(false);
  const [retryingDrive, setRetryingDrive] = useState(false);

  const toast = useToast();
  const cardBg = useColorModeValue('white', 'gray.800');
  const headerBg = useColorModeValue('gray.50', 'gray.700');

  const fetchSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const res = await sportsMasterClassService.getRegistrationSummary();
      setSummary(res.data || null);
    } catch (error) {
      toast({ title: 'Error loading summary', description: error.message, status: 'error', duration: 4000 });
    } finally {
      setSummaryLoading(false);
    }
  }, [toast]);

  const fetchRegistrations = useCallback(async () => {
    setRegLoading(true);
    try {
      const params = { page, limit: 30, search };
      if (eventFilter) params.event_uid = eventFilter;
      if (batchFilter) params.batch = batchFilter;
      if (needsReviewFilter) params.needs_review = true;
      const data = await sportsMasterClassService.getRegistrations(params);
      setRegistrations(data.data || []);
      setTotalPages(data.pages || 1);
      setTotalRegs(data.total || 0);
    } catch (error) {
      toast({ title: 'Error loading registrations', description: error.message, status: 'error', duration: 4000 });
    } finally {
      setRegLoading(false);
    }
  }, [page, search, eventFilter, batchFilter, needsReviewFilter, toast]);

  useEffect(() => { fetchSummary(); }, [fetchSummary]);
  useEffect(() => { fetchRegistrations(); }, [fetchRegistrations]);

  const handleRecalculateAll = async () => {
    setRecalculating(true);
    try {
      await sportsMasterClassService.recalculateAllBoosts();
      toast({ title: 'All boosts recalculated', status: 'success', duration: 3000 });
      fetchSummary();
      fetchRegistrations();
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    } finally {
      setRecalculating(false);
    }
  };

  const handleOpenProcessing = async (reg) => {
    setSelectedReg(reg);
    setProcessingData(null);
    setProcessingLoading(true);
    try {
      const data = await sportsMasterClassService.getPaymentProcessing(reg.id);
      setProcessingData(data);
    } catch (error) {
      toast({
        title: 'Error loading processing details',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setProcessingLoading(false);
    }
  };

  const handleCloseModal = () => {
    setSelectedReg(null);
    setProcessingData(null);
  };

  const handleRetryOcr = async () => {
    if (!selectedReg) return;
    setRetryingOcr(true);
    try {
      const res = await sportsMasterClassService.retryOcr(selectedReg.id);
      toast({ title: 'OCR retry scheduled successfully', status: 'success', duration: 3000 });
      if (res.data) setProcessingData(res.data);
      fetchRegistrations();
    } catch (error) {
      toast({
        title: 'Failed to schedule OCR retry',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setRetryingOcr(false);
    }
  };

  const handleRetryDrive = async () => {
    if (!selectedReg) return;
    setRetryingDrive(true);
    try {
      const res = await sportsMasterClassService.retryDriveUpload(selectedReg.id);
      toast({ title: 'Drive upload retry scheduled successfully', status: 'success', duration: 3000 });
      if (res.data) setProcessingData(res.data);
      fetchRegistrations();
    } catch (error) {
      toast({
        title: 'Failed to schedule Drive upload retry',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setRetryingDrive(false);
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const formatDateTime = (dateStr) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
    });
  };

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <Flex justify="space-between" align="center" mb={6} flexWrap="wrap" gap={3}>
        <Box>
          <Heading size="lg" color="vrv.500">MasterClass Dashboard</Heading>
          <Text fontSize="sm" color="gray.500" mt={1}>
            Registration overview and attendance boost tracking
          </Text>
        </Box>
        <Button
          leftIcon={<Box as={ArrowPathIcon} w={4} h={4} />}
          colorScheme="blue" size="sm" variant="outline"
          onClick={handleRecalculateAll}
          isLoading={recalculating}
          loadingText="Recalculating…"
        >
          Recalculate All Boosts
        </Button>
      </Flex>

      {/* Summary Cards */}
      {summaryLoading ? (
        <Flex justify="center" p={6}><Spinner size="lg" color="blue.500" /></Flex>
      ) : summary && (
        <>
          {/* Overall Totals */}
          <SimpleGrid columns={{ base: 2, md: 5 }} spacing={4} mb={6}>
            <Card bg={cardBg} p={4} shadow="sm" borderRadius="lg">
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Total Registrations</StatLabel>
                <StatNumber fontSize="2xl" color="blue.600">{summary.totals?.total_registrations || 0}</StatNumber>
              </Stat>
            </Card>
            <Card bg={cardBg} p={4} shadow="sm" borderRadius="lg">
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Unique Students</StatLabel>
                <StatNumber fontSize="2xl" color="blue.600">{summary.totals?.total_unique_students || 0}</StatNumber>
              </Stat>
            </Card>
            <Card bg={cardBg} p={4} shadow="sm" borderRadius="lg">
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Emergency Regs</StatLabel>
                <StatNumber fontSize="2xl" color="orange.500">{summary.totals?.total_emergency_registrations || 0}</StatNumber>
              </Stat>
            </Card>
            <Card bg={cardBg} p={4} shadow="sm" borderRadius="lg">
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Total Fees Collected</StatLabel>
                <StatNumber fontSize="2xl" color="green.600">₹{(summary.totals?.total_fees_collected || 0).toLocaleString()}</StatNumber>
              </Stat>
            </Card>
            <Card bg={cardBg} p={4} shadow="sm" borderRadius="lg">
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Attended Boosts</StatLabel>
                <StatNumber fontSize="2xl" color="purple.600">{summary.totals?.total_attended_boosts || 0}</StatNumber>
              </Stat>
            </Card>
          </SimpleGrid>

          {/* Per-Event and Per-Batch */}
          <Tabs variant="enclosed" size="sm" colorScheme="blue" mb={6}>
            <TabList>
              <Tab>By Event ({summary.perEvent?.length || 0})</Tab>
              <Tab>By Batch ({summary.perBatch?.length || 0})</Tab>
            </TabList>
            <TabPanels>
              <TabPanel p={0} pt={3}>
                <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} spacing={3}>
                  {(summary.perEvent || []).map(ev => (
                    <Card key={ev.event_uid} bg={cardBg} p={4} shadow="sm" borderRadius="lg" borderLeft="3px solid"
                      borderLeftColor={ev.status === 'ACTIVE' ? 'green.400' : ev.status === 'CANCELLED' ? 'red.400' : 'gray.400'}>
                      <HStack justify="space-between" mb={2}>
                        <Text fontWeight="bold" fontSize="sm" isTruncated maxW="200px">{ev.event_name}</Text>
                        <Badge colorScheme={ev.status === 'ACTIVE' ? 'green' : ev.status === 'CANCELLED' ? 'red' : 'gray'} fontSize="xs">
                          {ev.status}
                        </Badge>
                      </HStack>
                      <Text fontSize="xs" color="gray.500" mb={2}>
                        {formatDate(ev.event_date)} • {MASTERCLASS_TERMS.find(t => t.value === Number(ev.term))?.label || `Term ${ev.term}`}
                      </Text>
                      <HStack spacing={4} fontSize="xs">
                        <VStack spacing={0}>
                          <Text fontWeight="bold" color="blue.600">{ev.registration_count}</Text>
                          <Text color="gray.500">Registrations</Text>
                        </VStack>
                        <VStack spacing={0}>
                          <Text fontWeight="bold" color="blue.600">{ev.unique_students}</Text>
                          <Text color="gray.500">Students</Text>
                        </VStack>
                        <VStack spacing={0}>
                          <Text fontWeight="bold" color="green.600">₹{(ev.total_fees || 0).toLocaleString()}</Text>
                          <Text color="gray.500">Fees</Text>
                        </VStack>
                        {ev.emergency_count > 0 && (
                          <VStack spacing={0}>
                            <Text fontWeight="bold" color="orange.500">{ev.emergency_count}</Text>
                            <Text color="gray.500">Emergency</Text>
                          </VStack>
                        )}
                      </HStack>
                    </Card>
                  ))}
                </SimpleGrid>
              </TabPanel>
              <TabPanel p={0} pt={3}>
                <SimpleGrid columns={{ base: 2, md: 4, lg: 6 }} spacing={3}>
                  {(summary.perBatch || []).map(b => (
                    <Card key={b.batch} bg={cardBg} p={3} shadow="sm" borderRadius="lg" textAlign="center">
                      <Text fontWeight="bold" fontSize="sm" color="gray.700">{b.batch}</Text>
                      <Text fontSize="xl" fontWeight="bold" color="blue.600">{b.registration_count}</Text>
                      <Text fontSize="xs" color="gray.500">registrations</Text>
                    </Card>
                  ))}
                </SimpleGrid>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </>
      )}

      <Divider mb={5} />

      {/* Registration List */}
      <Heading size="md" mb={4} color="gray.700">All Registrations</Heading>

      <Card bg={cardBg} p={4} mb={4} shadow="sm" borderRadius="lg">
        <Stack direction={{ base: 'column', md: 'row' }} spacing={3}>
          <InputGroup maxW="300px">
            <InputLeftElement><Box as={MagnifyingGlassIcon} w={4} h={4} color="gray.400" /></InputLeftElement>
            <Input
              placeholder="Search by student, UTR, event…"
              value={search} size="sm"
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </InputGroup>
          {summary?.perEvent && (
            <Select placeholder="All Events" size="sm" maxW="200px" value={eventFilter}
              onChange={(e) => { setEventFilter(e.target.value); setPage(1); }}>
              {summary.perEvent.map(ev => (
                <option key={ev.event_uid} value={ev.event_uid}>{ev.event_name}</option>
              ))}
            </Select>
          )}
          <Button
            size="sm"
            variant={needsReviewFilter ? 'solid' : 'outline'}
            colorScheme="orange"
            onClick={() => { setNeedsReviewFilter(prev => !prev); setPage(1); }}
          >
            Needs Review
          </Button>
          <Text fontSize="xs" color="gray.500" alignSelf="center">{totalRegs} total</Text>
        </Stack>
      </Card>

      <Card bg={cardBg} shadow="sm" borderRadius="lg" overflow="hidden">
        {regLoading ? (
          <Flex justify="center" p={10}><Spinner size="lg" color="blue.500" /></Flex>
        ) : registrations.length === 0 ? (
          <Flex justify="center" p={10}><Text color="gray.500">No registrations found</Text></Flex>
        ) : (
          <Box overflowX="auto">
            <Table variant="simple" size="sm">
              <Thead bg={headerBg}>
                <Tr>
                  <Th>Student</Th>
                  <Th>Event</Th>
                  <Th>Boosted Course</Th>
                  <Th>Payment Proof</Th>
                  <Th>Backup</Th>
                  <Th>UTR</Th>
                  <Th>QR Account</Th>
                  <Th>Fee</Th>
                  <Th>Boost Status</Th>
                  <Th>Submitted</Th>
                </Tr>
              </Thead>
              <Tbody>
                {registrations.map(reg => (
                  <Tr key={reg.id} _hover={{ bg: useColorModeValue('gray.50', 'gray.700') }}>
                    <Td>
                      <VStack align="start" spacing={0}>
                        <Text fontWeight="medium" fontSize="sm">{reg.student_name}</Text>
                        <Text fontSize="xs" color="gray.500" fontFamily="mono">{reg.stu_num}</Text>
                        {reg.batch && <Badge fontSize="2xs" colorScheme="blue">{reg.batch}</Badge>}
                      </VStack>
                    </Td>
                    <Td>
                      <VStack align="start" spacing={0}>
                        <Text fontSize="sm" isTruncated maxW="150px">{reg.event?.event_name || reg.event_uid}</Text>
                        <Text fontSize="xs" color="gray.500">{formatDate(reg.event?.event_date)}</Text>
                      </VStack>
                    </Td>
                    <Td fontSize="xs" maxW="180px" isTruncated>{reg.boosted_sport_course}</Td>
                    <Td>
                      {(() => {
                        const pp = reg.paymentProcessing;
                        if (!pp) {
                          return <Badge colorScheme="gray" fontSize="xs">N/A</Badge>;
                        }
                        let color = 'gray';
                        let label = 'Processing…';
                        if (pp.ocr_status === 'COMPLETED') {
                          color = 'green';
                          label = 'Verified';
                        } else if (pp.ocr_status === 'FAILED') {
                          color = 'orange';
                          label = 'Needs Review';
                        } else if (pp.ocr_status === 'DUPLICATE_FLAGGED') {
                          color = 'red';
                          label = 'Duplicate UTR';
                        } else if (pp.ocr_status === 'PENDING' || pp.ocr_status === 'PROCESSING') {
                          color = 'gray';
                          label = 'Processing…';
                        }
                        return (
                          <Badge
                            colorScheme={color}
                            fontSize="xs"
                            cursor="pointer"
                            _hover={{ opacity: 0.8 }}
                            onClick={() => handleOpenProcessing(reg)}
                          >
                            {label}
                          </Badge>
                        );
                      })()}
                    </Td>
                    <Td>
                      {(() => {
                        const pp = reg.paymentProcessing;
                        if (pp?.drive_upload_status === 'COMPLETED' && pp?.google_drive_file_url) {
                          return (
                            <Tooltip label="View in Google Drive" fontSize="xs">
                              <Link
                                href={pp.google_drive_file_url}
                                isExternal
                                _hover={{ textDecoration: 'none' }}
                              >
                                <Badge
                                  colorScheme="blue"
                                  fontSize="xs"
                                  cursor="pointer"
                                  display="inline-flex"
                                  alignItems="center"
                                  gap={1}
                                >
                                  <Box as={CloudArrowUpIcon} w={3.5} h={3.5} />
                                  Drive
                                </Badge>
                              </Link>
                            </Tooltip>
                          );
                        }
                        return (
                          <Tooltip label={`Drive status: ${pp?.drive_upload_status || 'Pending'}`} fontSize="xs">
                            <Badge colorScheme="gray" fontSize="xs" display="inline-flex" alignItems="center" gap={1}>
                              <Box as={ClockIcon} w={3} h={3} />
                              Pending
                            </Badge>
                          </Tooltip>
                        );
                      })()}
                    </Td>
                    <Td fontFamily="mono" fontSize="xs">{reg.transaction_id || '—'}</Td>
                    <Td fontSize="xs">{reg.qr_account_name || '—'}</Td>
                    <Td>
                      <HStack spacing={1}>
                        <Text fontSize="xs">₹{reg.fee_charged || '—'}</Text>
                        {reg.is_emergency_registration && (
                          <Badge fontSize="2xs" colorScheme="orange">EMR</Badge>
                        )}
                      </HStack>
                    </Td>
                    <Td>
                      {reg.boost ? (
                        <Badge colorScheme={reg.boost.attended ? 'green' : 'gray'} fontSize="xs">
                          {reg.boost.attended ? `✓ +${reg.boost.boost_percentage}%` : 'Not attended'}
                        </Badge>
                      ) : (
                        <Badge colorScheme="yellow" fontSize="xs">Pending</Badge>
                      )}
                    </Td>
                    <Td fontSize="xs" color="gray.500">{formatDateTime(reg.submitted_at)}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </Box>
        )}

        {totalPages > 1 && (
          <Flex justify="space-between" align="center" p={3} borderTop="1px solid" borderColor="gray.100">
            <Text fontSize="xs" color="gray.500">Page {page} of {totalPages}</Text>
            <ButtonGroup size="xs" variant="outline">
              <IconButton icon={<Box as={ChevronLeftIcon} w={4} h={4} />} onClick={() => setPage(p => Math.max(1, p - 1))} isDisabled={page <= 1} aria-label="Previous" />
              <IconButton icon={<Box as={ChevronRightIcon} w={4} h={4} />} onClick={() => setPage(p => Math.min(totalPages, p + 1))} isDisabled={page >= totalPages} aria-label="Next" />
            </ButtonGroup>
          </Flex>
        )}
      </Card>

      {/* Payment Proof Detail Modal */}
      <Modal isOpen={Boolean(selectedReg)} onClose={handleCloseModal} size="xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader pb={2}>
            <Text fontSize="lg" fontWeight="bold">Payment Verification Details</Text>
            {selectedReg && (
              <Text fontSize="xs" color="gray.500" fontWeight="normal">
                {selectedReg.student_name} ({selectedReg.stu_num}) • {selectedReg.event?.event_name || selectedReg.event_uid}
              </Text>
            )}
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {processingLoading ? (
              <Flex justify="center" align="center" p={8}>
                <Spinner size="lg" color="blue.500" />
              </Flex>
            ) : processingData ? (
              <VStack spacing={4} align="stretch">
                {/* Status Badges & Metrics */}
                <SimpleGrid columns={{ base: 2, md: 4 }} spacing={3}>
                  <Card p={3} variant="outline">
                    <Text fontSize="2xs" color="gray.500" textTransform="uppercase">OCR Status</Text>
                    <Badge
                      mt={1}
                      colorScheme={
                        processingData.ocr_status === 'COMPLETED' ? 'green' :
                        processingData.ocr_status === 'FAILED' ? 'orange' :
                        processingData.ocr_status === 'DUPLICATE_FLAGGED' ? 'red' : 'gray'
                      }
                      fontSize="xs"
                    >
                      {processingData.ocr_status}
                    </Badge>
                  </Card>
                  <Card p={3} variant="outline">
                    <Text fontSize="2xs" color="gray.500" textTransform="uppercase">Extracted UTR</Text>
                    <Text mt={1} fontSize="xs" fontFamily="mono" fontWeight="bold">
                      {processingData.extracted_utr || '—'}
                    </Text>
                  </Card>
                  <Card p={3} variant="outline">
                    <Text fontSize="2xs" color="gray.500" textTransform="uppercase">Confidence</Text>
                    <Badge
                      mt={1}
                      colorScheme={
                        processingData.ocr_confidence === 'HIGH' ? 'green' :
                        processingData.ocr_confidence === 'MEDIUM' ? 'yellow' : 'gray'
                      }
                      fontSize="xs"
                    >
                      {processingData.ocr_confidence || '—'}
                    </Badge>
                  </Card>
                  <Card p={3} variant="outline">
                    <Text fontSize="2xs" color="gray.500" textTransform="uppercase">Drive Backup</Text>
                    <Badge
                      mt={1}
                      colorScheme={processingData.drive_upload_status === 'COMPLETED' ? 'blue' : 'gray'}
                      fontSize="xs"
                    >
                      {processingData.drive_upload_status || 'PENDING'}
                    </Badge>
                  </Card>
                </SimpleGrid>

                {/* Additional details */}
                <HStack spacing={4} fontSize="xs" color="gray.600" flexWrap="wrap">
                  <Text><Text as="span" fontWeight="medium">Label Matched:</Text> {processingData.ocr_matched_label || 'None'}</Text>
                  <Text><Text as="span" fontWeight="medium">OCR Attempts:</Text> {processingData.ocr_attempts ?? 0}</Text>
                  <Text><Text as="span" fontWeight="medium">Drive Attempts:</Text> {processingData.drive_attempts ?? 0}</Text>
                  {processingData.google_drive_file_url && (
                    <Link
                      href={processingData.google_drive_file_url}
                      isExternal
                      color="blue.500"
                      display="inline-flex"
                      alignItems="center"
                      gap={1}
                    >
                      Google Drive File <Box as={ArrowTopRightOnSquareIcon} w={3.5} h={3.5} />
                    </Link>
                  )}
                </HStack>

                {/* Errors if any */}
                {(processingData.ocr_last_error || processingData.drive_last_error) && (
                  <Box p={3} bg="red.50" border="1px solid" borderColor="red.200" borderRadius="md">
                    {processingData.ocr_last_error && (
                      <Text fontSize="xs" color="red.700">
                        <Text as="span" fontWeight="bold">OCR Error:</Text> {processingData.ocr_last_error}
                      </Text>
                    )}
                    {processingData.drive_last_error && (
                      <Text fontSize="xs" color="red.700" mt={1}>
                        <Text as="span" fontWeight="bold">Drive Error:</Text> {processingData.drive_last_error}
                      </Text>
                    )}
                  </Box>
                )}

                {/* Screenshot Thumbnail */}
                <Box>
                  <Text fontSize="xs" fontWeight="bold" color="gray.700" mb={1}>Payment Screenshot</Text>
                  <Box
                    border="1px solid"
                    borderColor="gray.200"
                    borderRadius="md"
                    overflow="hidden"
                    bg="gray.50"
                    p={2}
                    textAlign="center"
                  >
                    {(() => {
                      const screenshotUrl = `/api/sports-masterclass-registrations/${selectedReg?.id}/screenshot`;
                      return (
                        <VStack spacing={2}>
                          <Image
                            src={screenshotUrl}
                            alt="Payment screenshot proof"
                            maxH="280px"
                            objectFit="contain"
                            mx="auto"
                            fallback={
                              <Box p={6}>
                                <Text fontSize="xs" color="gray.400">
                                  {processingData.screenshot_path ? `Path: ${processingData.screenshot_path}` : 'No screenshot available'}
                                </Text>
                              </Box>
                            }
                          />
                          <Link href={screenshotUrl} isExternal fontSize="xs" color="blue.500">
                            Open screenshot in new tab
                          </Link>
                        </VStack>
                      );
                    })()}
                  </Box>
                </Box>

                {/* Raw OCR Text */}
                <Box>
                  <Text fontSize="xs" fontWeight="bold" color="gray.700" mb={1}>Raw OCR Extracted Text</Text>
                  <Box
                    as="pre"
                    fontSize="2xs"
                    fontFamily="mono"
                    p={3}
                    bg={useColorModeValue('gray.100', 'gray.900')}
                    color={useColorModeValue('gray.800', 'gray.100')}
                    borderRadius="md"
                    maxH="150px"
                    overflowY="auto"
                    whiteSpace="pre-wrap"
                    wordBreak="break-word"
                  >
                    {processingData.ocr_raw_text || '(No raw OCR text available)'}
                  </Box>
                </Box>
              </VStack>
            ) : (
              <Text fontSize="sm" color="gray.500" py={6} textAlign="center">
                No payment processing data found for this registration.
              </Text>
            )}
          </ModalBody>
          <ModalFooter>
            <HStack spacing={3}>
              <Button
                size="sm"
                colorScheme="blue"
                variant="outline"
                onClick={handleRetryOcr}
                isLoading={retryingOcr}
                loadingText="Retrying OCR…"
                isDisabled={!processingData || retryingOcr || retryingDrive}
              >
                Retry OCR
              </Button>
              <Button
                size="sm"
                colorScheme="purple"
                variant="outline"
                onClick={handleRetryDrive}
                isLoading={retryingDrive}
                loadingText="Retrying Drive…"
                isDisabled={!processingData || retryingOcr || retryingDrive}
              >
                Retry Drive Upload
              </Button>
              <Button size="sm" onClick={handleCloseModal}>
                Close
              </Button>
            </HStack>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}
