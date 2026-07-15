// Code/src/pages/PhotoIdDashboard.jsx
// Statistics dashboard for photo upload tracking and ID card generation status.

import { useState, useEffect, useCallback } from 'react';
import {
  Box, Flex, VStack, HStack, Text, Select, Input, Button,
  Card, CardBody, CardHeader, Heading,
  Table, Thead, Tbody, Tr, Th, Td,
  Badge, Progress, Spinner, Icon, Tooltip,
  useColorModeValue, useToast,
  SimpleGrid, InputGroup, InputLeftElement,
  Tabs, TabList, TabPanels, Tab, TabPanel,
} from '@chakra-ui/react';
import {
  CameraIcon, UserIcon, IdentificationIcon,
  CalendarDaysIcon, FunnelIcon, ArrowPathIcon,
  CheckCircleIcon, XCircleIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import studentInfoService from '../services/studentInfoService';
import { format } from 'date-fns';

// ── Stat Card Component ─────────────────────────────────────────────────────
function StatCard({ label, value, total, icon, colorScheme, helpText }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue(`${colorScheme}.100`, `${colorScheme}.700`);
  const progressBg = useColorModeValue('gray.100', 'gray.700');

  return (
    <Card
      bg={bgCard}
      borderLeft="4px solid"
      borderColor={borderColor}
      shadow="sm"
      _hover={{ shadow: 'md', transform: 'translateY(-1px)' }}
      transition="all 0.2s"
    >
      <CardBody py={4} px={5}>
        <Flex justify="space-between" align="flex-start">
          <Box>
            <Text fontSize="xs" color="gray.500" fontWeight="600" textTransform="uppercase" letterSpacing="wider">
              {label}
            </Text>
            <HStack spacing={2} mt={1} align="baseline">
              <Text fontSize="2xl" fontWeight="bold" color={`${colorScheme}.600`}>
                {value.toLocaleString()}
              </Text>
              {total > 0 && (
                <Text fontSize="sm" color="gray.400">
                  / {total.toLocaleString()}
                </Text>
              )}
            </HStack>
            {total > 0 && (
              <Progress
                value={pct}
                colorScheme={colorScheme}
                size="xs"
                borderRadius="full"
                mt={2}
                bg={progressBg}
              />
            )}
            {helpText && (
              <Text fontSize="xs" color="gray.400" mt={1}>{helpText}</Text>
            )}
          </Box>
          <Box p={2} bg={`${colorScheme}.50`} borderRadius="lg">
            <Icon as={icon} boxSize={5} color={`${colorScheme}.500`} />
          </Box>
        </Flex>
        {total > 0 && (
          <Text fontSize="xs" fontWeight="600" color={`${colorScheme}.500`} mt={1}>
            {pct}%
          </Text>
        )}
      </CardBody>
    </Card>
  );
}

// ── Main Dashboard ──────────────────────────────────────────────────────────
export default function PhotoIdDashboard() {
  const [batches, setBatches] = useState([]);
  const [selectedBatch, setSelectedBatch] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [stats, setStats] = useState([]);
  const [totals, setTotals] = useState(null);
  const [students, setStudents] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const toast = useToast();

  const bgPage = useColorModeValue('gray.50', 'gray.900');
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const headerBg = useColorModeValue('gray.50', 'gray.750');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  // Fetch batches on mount
  useEffect(() => {
    const loadBatches = async () => {
      try {
        const data = await studentInfoService.getBatches();
        setBatches(data || []);
      } catch (err) {
        console.error('Failed to load batches:', err);
      }
    };
    loadBatches();
  }, []);

  // Fetch stats whenever filters change
  const fetchStats = useCallback(async () => {
    setIsLoading(true);
    try {
      const filters = { detailed: 'true' };
      if (selectedBatch) filters.batch = selectedBatch;
      if (selectedDate) filters.date = selectedDate;

      const data = await studentInfoService.getPhotoIdStats(filters);
      setStats(data.stats || []);
      setTotals(data.totals || null);
      setStudents(data.students || []);
    } catch (err) {
      toast({
        title: 'Failed to load statistics',
        description: err.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsLoading(false);
    }
  }, [selectedBatch, selectedDate, toast]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  // Filter students by search text
  const filteredStudents = students.filter((s) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      String(s.studentId).includes(q) ||
      (s.studentName || '').toLowerCase().includes(q) ||
      (s.batch || '').toLowerCase().includes(q)
    );
  });

  const formatDateTime = (dt) => {
    if (!dt) return '—';
    try {
      return format(new Date(dt), 'dd MMM yyyy, HH:mm');
    } catch {
      return dt;
    }
  };

  return (
    <Box minH="100vh" bg={bgPage} p={{ base: 3, md: 6 }}>
      <VStack spacing={6} align="stretch" maxW="1400px" mx="auto">
        {/* ── Header ───────────────────────────────────────────────────── */}
        <Flex justify="space-between" align="center" wrap="wrap" gap={3}>
          <VStack align="flex-start" spacing={0}>
            <Heading size="lg" color={useColorModeValue('gray.800', 'white')}>
              Photo & ID Card Dashboard
            </Heading>
            <Text fontSize="sm" color="gray.500">
              Track photo uploads and ID card generation across batches
            </Text>
          </VStack>
          <Button
            leftIcon={<Icon as={ArrowPathIcon} boxSize={4} />}
            onClick={fetchStats}
            isLoading={isLoading}
            size="sm"
            variant="outline"
          >
            Refresh
          </Button>
        </Flex>

        {/* ── Filters ──────────────────────────────────────────────────── */}
        <Card bg={bgCard} shadow="sm">
          <CardBody py={3}>
            <Flex gap={4} align="center" wrap="wrap">
              <Icon as={FunnelIcon} boxSize={4} color="gray.400" />
              <Select
                placeholder="All Batches"
                value={selectedBatch}
                onChange={(e) => setSelectedBatch(e.target.value)}
                maxW="200px"
                size="sm"
              >
                {batches.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </Select>
              <InputGroup maxW="200px" size="sm">
                <InputLeftElement pointerEvents="none">
                  <Icon as={CalendarDaysIcon} boxSize={4} color="gray.400" />
                </InputLeftElement>
                <Input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  pl={9}
                />
              </InputGroup>
              {(selectedBatch || selectedDate) && (
                <Button
                  size="sm"
                  variant="ghost"
                  colorScheme="red"
                  onClick={() => { setSelectedBatch(''); setSelectedDate(''); }}
                >
                  Clear Filters
                </Button>
              )}
            </Flex>
          </CardBody>
        </Card>

        {/* ── Summary Stat Cards ───────────────────────────────────────── */}
        {isLoading ? (
          <Flex justify="center" py={10}>
            <Spinner size="lg" color="blue.500" />
          </Flex>
        ) : totals ? (
          <>
            <SimpleGrid columns={{ base: 1, sm: 2, lg: 4 }} spacing={4}>
              <StatCard
                label="Total Students"
                value={totals.totalStudents}
                total={0}
                icon={UserIcon}
                colorScheme="blue"
              />
              <StatCard
                label="With Photo"
                value={totals.withPhoto}
                total={totals.totalStudents}
                icon={CameraIcon}
                colorScheme="green"
                helpText={`${totals.withoutPhoto} missing`}
              />
              <StatCard
                label="Uploaded via Portal"
                value={totals.uploaded}
                total={totals.totalStudents}
                icon={CheckCircleIcon}
                colorScheme="teal"
                helpText={selectedDate ? `${totals.uploadedOnDate} on ${selectedDate}` : `${totals.notUploaded} not yet`}
              />
              <StatCard
                label="ID Cards Generated"
                value={totals.idCardGenerated}
                total={totals.totalStudents}
                icon={IdentificationIcon}
                colorScheme="purple"
                helpText={`${totals.idCardNotGenerated} pending`}
              />
            </SimpleGrid>

            {/* ── Tabs: Per-Batch Stats / Student Detail ────────────────── */}
            <Tabs variant="enclosed" colorScheme="blue">
              <TabList>
                <Tab fontSize="sm" fontWeight="600">Per-Batch Breakdown</Tab>
                <Tab fontSize="sm" fontWeight="600">
                  Student Details ({filteredStudents.length})
                </Tab>
              </TabList>

              <TabPanels>
                {/* ── Per-Batch Table ─────────────────────────────────────── */}
                <TabPanel px={0}>
                  <Card bg={bgCard} shadow="sm" overflow="hidden">
                    <Box overflowX="auto">
                      <Table size="sm" variant="simple">
                        <Thead bg={headerBg}>
                          <Tr>
                            <Th>Batch</Th>
                            <Th isNumeric>Total</Th>
                            <Th isNumeric>With Photo</Th>
                            <Th isNumeric>No Photo</Th>
                            <Th isNumeric>Uploaded</Th>
                            {selectedDate && <Th isNumeric>On {selectedDate}</Th>}
                            <Th isNumeric>ID Generated</Th>
                            <Th isNumeric>ID Pending</Th>
                            <Th>Photo %</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {stats.map((row) => {
                            const photoPct = row.totalStudents > 0
                              ? Math.round((row.withPhoto / row.totalStudents) * 100)
                              : 0;
                            return (
                              <Tr key={row.batch} _hover={{ bg: hoverBg }}>
                                <Td fontWeight="600">{row.batch || 'N/A'}</Td>
                                <Td isNumeric>{row.totalStudents}</Td>
                                <Td isNumeric>
                                  <Badge colorScheme="green" variant="subtle">{row.withPhoto}</Badge>
                                </Td>
                                <Td isNumeric>
                                  <Badge colorScheme="red" variant="subtle">{row.withoutPhoto}</Badge>
                                </Td>
                                <Td isNumeric>{row.uploaded}</Td>
                                {selectedDate && <Td isNumeric>{row.uploadedOnDate}</Td>}
                                <Td isNumeric>
                                  <Badge colorScheme="purple" variant="subtle">{row.idCardGenerated}</Badge>
                                </Td>
                                <Td isNumeric>
                                  <Badge colorScheme="orange" variant="subtle">{row.idCardNotGenerated}</Badge>
                                </Td>
                                <Td>
                                  <HStack spacing={2}>
                                    <Progress
                                      value={photoPct}
                                      colorScheme={photoPct >= 80 ? 'green' : photoPct >= 50 ? 'yellow' : 'red'}
                                      size="sm"
                                      w="80px"
                                      borderRadius="full"
                                    />
                                    <Text fontSize="xs" fontWeight="600" minW="30px">
                                      {photoPct}%
                                    </Text>
                                  </HStack>
                                </Td>
                              </Tr>
                            );
                          })}
                        </Tbody>
                      </Table>
                    </Box>
                  </Card>
                </TabPanel>

                {/* ── Student Detail Table ────────────────────────────────── */}
                <TabPanel px={0}>
                  <Card bg={bgCard} shadow="sm" overflow="hidden">
                    <CardHeader py={3} borderBottom="1px solid" borderColor={borderColor}>
                      <InputGroup maxW="300px" size="sm">
                        <InputLeftElement pointerEvents="none">
                          <Icon as={MagnifyingGlassIcon} boxSize={4} color="gray.400" />
                        </InputLeftElement>
                        <Input
                          placeholder="Search by ID, name, batch…"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                        />
                      </InputGroup>
                    </CardHeader>
                    <Box overflowX="auto" maxH="500px" overflowY="auto">
                      <Table size="sm" variant="simple">
                        <Thead bg={headerBg} position="sticky" top={0} zIndex={1}>
                          <Tr>
                            <Th>Student ID</Th>
                            <Th>Name</Th>
                            <Th>Batch</Th>
                            <Th>Photo</Th>
                            <Th>Uploaded At</Th>
                            <Th>ID Card</Th>
                            <Th>ID Generated At</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {filteredStudents.slice(0, 500).map((s) => (
                            <Tr key={s.studentId} _hover={{ bg: hoverBg }}>
                              <Td fontWeight="600">{s.studentId}</Td>
                              <Td>{s.studentName || '—'}</Td>
                              <Td>{s.batch || '—'}</Td>
                              <Td>
                                {s.Photo ? (
                                  <Badge colorScheme="green" variant="subtle" fontSize="xs">
                                    <HStack spacing={1}>
                                      <Icon as={CheckCircleIcon} boxSize={3} />
                                      <Text>Yes</Text>
                                    </HStack>
                                  </Badge>
                                ) : (
                                  <Badge colorScheme="red" variant="subtle" fontSize="xs">
                                    <HStack spacing={1}>
                                      <Icon as={XCircleIcon} boxSize={3} />
                                      <Text>Missing</Text>
                                    </HStack>
                                  </Badge>
                                )}
                              </Td>
                              <Td fontSize="xs" color="gray.500">{formatDateTime(s.photoUploadedAt)}</Td>
                              <Td>
                                {s.idCardGenerated ? (
                                  <Badge colorScheme="purple" variant="subtle" fontSize="xs">Generated</Badge>
                                ) : (
                                  <Badge colorScheme="orange" variant="subtle" fontSize="xs">Pending</Badge>
                                )}
                              </Td>
                              <Td fontSize="xs" color="gray.500">{formatDateTime(s.idCardGeneratedAt)}</Td>
                            </Tr>
                          ))}
                          {filteredStudents.length === 0 && (
                            <Tr>
                              <Td colSpan={7} textAlign="center" py={6} color="gray.400">
                                No students match the current filters
                              </Td>
                            </Tr>
                          )}
                        </Tbody>
                      </Table>
                    </Box>
                    {filteredStudents.length > 500 && (
                      <Box p={3} textAlign="center" borderTop="1px solid" borderColor={borderColor}>
                        <Text fontSize="xs" color="gray.400">
                          Showing first 500 of {filteredStudents.length} students. Use filters to narrow down.
                        </Text>
                      </Box>
                    )}
                  </Card>
                </TabPanel>
              </TabPanels>
            </Tabs>
          </>
        ) : (
          <Flex justify="center" py={10}>
            <Text color="gray.400">No data available</Text>
          </Flex>
        )}
      </VStack>
    </Box>
  );
}
