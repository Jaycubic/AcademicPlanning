// src/pages/SportsMasterClassDashboard.jsx
// Admin screen: per-event registration counts by batch, search/list registrations
import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Flex, Text, Card,
  useToast, useColorModeValue, Input, InputGroup, InputLeftElement,
  Stack, Spinner, HStack, VStack, Button, ButtonGroup, Badge,
  Heading, Select, SimpleGrid, Stat, StatLabel, StatNumber,
  StatHelpText, IconButton, Tooltip, Tabs, TabList, TabPanels,
  Tab, TabPanel, Divider,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon, ArrowPathIcon, ChevronLeftIcon, ChevronRightIcon,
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
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRegs, setTotalRegs] = useState(0);

  // Recalculate
  const [recalculating, setRecalculating] = useState(false);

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
      const data = await sportsMasterClassService.getRegistrations(params);
      setRegistrations(data.data || []);
      setTotalPages(data.pages || 1);
      setTotalRegs(data.total || 0);
    } catch (error) {
      toast({ title: 'Error loading registrations', description: error.message, status: 'error', duration: 4000 });
    } finally {
      setRegLoading(false);
    }
  }, [page, search, eventFilter, batchFilter, toast]);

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
    <Box p={{ base: 4, md: 6 }} maxW="1400px" mx="auto">
      <Flex justify="space-between" align="center" mb={6} flexWrap="wrap" gap={3}>
        <Box>
          <Heading size="lg" color="vrv.500">MasterClass Dashboard</Heading>
          <Text fontSize="sm" color="gray.500" mt={1}>
            Registration overview and attendance boost tracking
          </Text>
        </Box>
        <Button
          leftIcon={<Box as={ArrowPathIcon} w={4} h={4} />}
          colorScheme="purple" size="sm" variant="outline"
          onClick={handleRecalculateAll}
          isLoading={recalculating}
          loadingText="Recalculating…"
        >
          Recalculate All Boosts
        </Button>
      </Flex>

      {/* Summary Cards */}
      {summaryLoading ? (
        <Flex justify="center" p={6}><Spinner size="lg" color="teal.500" /></Flex>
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
                <StatNumber fontSize="2xl" color="teal.600">{summary.totals?.total_unique_students || 0}</StatNumber>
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
          <Tabs variant="enclosed" size="sm" colorScheme="teal" mb={6}>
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
                          <Text fontWeight="bold" color="teal.600">{ev.unique_students}</Text>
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
          <Text fontSize="xs" color="gray.500" alignSelf="center">{totalRegs} total</Text>
        </Stack>
      </Card>

      <Card bg={cardBg} shadow="sm" borderRadius="lg" overflow="hidden">
        {regLoading ? (
          <Flex justify="center" p={10}><Spinner size="lg" color="teal.500" /></Flex>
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
                    <Td fontFamily="mono" fontSize="xs">{reg.transaction_id}</Td>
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
    </Box>
  );
}
