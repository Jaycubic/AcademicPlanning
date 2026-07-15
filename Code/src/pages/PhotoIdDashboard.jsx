// Code/src/pages/PhotoIdDashboard.jsx
// Statistics dashboard for photo upload tracking and ID card generation status.

import { useState, useEffect, useCallback } from 'react';
import {
  Box, Flex, VStack, HStack, Text, Select, Input, Button,
  Card, CardBody, Heading,
  Table, Thead, Tbody, Tr, Th, Td,
  Badge, Progress, Spinner, Icon, Tooltip,
  useColorModeValue, useToast,
  SimpleGrid, InputGroup, InputLeftElement,
  Tabs, TabList, TabPanels, Tab, TabPanel,
  Stack,
} from '@chakra-ui/react';
import {
  CameraIcon, UserIcon, IdentificationIcon,
  CalendarDaysIcon, ArrowPathIcon,
  CheckCircleIcon, XCircleIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import studentInfoService from '../services/studentInfoService';
import { format } from 'date-fns';

// ── Stat Card Component ─────────────────────────────────────────────────────
function StatCard({ label, value, total, icon, colorScheme, helpText }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  const bgCard = useColorModeValue('white', 'gray.850');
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

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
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

  const formatDate = (date) => {
    try {
      return format(new Date(date), 'MMM dd, yyyy');
    } catch {
      return 'N/A';
    }
  };

  const formatDateTime = (dt) => {
    if (!dt) return '—';
    try {
      return format(new Date(dt), 'MMM dd, yyyy HH:mm');
    } catch {
      return dt;
    }
  };

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          {/* ── Title block ──────────────────────────────────────────────── */}
          <Flex justify="space-between" align="center" mb={6} wrap="wrap" gap={3}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color="gray.700">
                Photo & ID Card Dashboard
              </Text>
              <Text color={textColor} fontSize="sm">
                Track student profile photos uploaded via portal and generated ID cards
              </Text>
            </Box>
            <HStack spacing={2} flexWrap="wrap">
              <Button
                colorScheme="blue"
                leftIcon={<Icon as={ArrowPathIcon} boxSize={4} />}
                onClick={fetchStats}
                isLoading={isLoading}
                size="md"
              >
                Refresh
              </Button>
            </HStack>
          </Flex>

          {/* ── Filters Section ─────────────────────────────────────────── */}
          <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
            <Select
              placeholder="Filter by Batch"
              value={selectedBatch}
              onChange={(e) => setSelectedBatch(e.target.value)}
              maxW={{ md: '200px' }}
            >
              {batches.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </Select>
            <InputGroup maxW={{ md: '200px' }}>
              <InputLeftElement pointerEvents="none">
                <Icon as={CalendarDaysIcon} boxSize={5} color="gray.400" />
              </InputLeftElement>
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              />
            </InputGroup>
            {(selectedBatch || selectedDate) && (
              <Button
                variant="ghost"
                colorScheme="red"
                onClick={() => { setSelectedBatch(''); setSelectedDate(''); }}
              >
                Clear Filters
              </Button>
            )}
          </Stack>

          {/* ── Statistics Summary Cards ────────────────────────────────── */}
          {isLoading ? (
            <Flex justify="center" py={12}>
              <Spinner size="lg" color="blue.500" />
            </Flex>
          ) : totals ? (
            <VStack spacing={6} align="stretch">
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

              {/* ── Tabs Layout matching ID cards theme ────────────────────── */}
              <Tabs variant="enclosed" colorScheme="blue">
                <TabList mb={4}>
                  <Tab fontSize="sm" fontWeight="600">Per-Batch Breakdown</Tab>
                  <Tab fontSize="sm" fontWeight="600">
                    Student Details ({filteredStudents.length})
                  </Tab>
                </TabList>

                <TabPanels>
                  {/* ── Breakdown Panel ───────────────────────────────────── */}
                  <TabPanel px={0} py={2}>
                    <Box overflowX="auto" border="1px solid" borderColor={borderColor} borderRadius="lg">
                      <Table variant="simple" size="sm">
                        <Thead>
                          <Tr bg={gradientBg}>
                            <Th color="white" borderColor="white">Batch</Th>
                            <Th color="white" borderColor="white" isNumeric>Total Students</Th>
                            <Th color="white" borderColor="white" isNumeric>With Photo</Th>
                            <Th color="white" borderColor="white" isNumeric>No Photo</Th>
                            <Th color="white" borderColor="white" isNumeric>Uploaded</Th>
                            {selectedDate && <Th color="white" borderColor="white" isNumeric>On {selectedDate}</Th>}
                            <Th color="white" borderColor="white" isNumeric>ID Generated</Th>
                            <Th color="white" borderColor="white" isNumeric>ID Pending</Th>
                            <Th color="white" borderColor="white">Photo Coverage</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {stats.map((row) => {
                            const photoPct = row.totalStudents > 0
                              ? Math.round((row.withPhoto / row.totalStudents) * 100)
                              : 0;
                            return (
                              <Tr key={row.batch} _hover={{ bg: hoverBg }}>
                                <Td fontWeight="semibold" borderColor={borderColor}>{row.batch || 'N/A'}</Td>
                                <Td isNumeric borderColor={borderColor}>{row.totalStudents}</Td>
                                <Td isNumeric borderColor={borderColor}>
                                  <Badge colorScheme="green" variant="subtle">{row.withPhoto}</Badge>
                                </Td>
                                <Td isNumeric borderColor={borderColor}>
                                  <Badge colorScheme="red" variant="subtle">{row.withoutPhoto}</Badge>
                                </Td>
                                <Td isNumeric borderColor={borderColor}>{row.uploaded}</Td>
                                {selectedDate && <Td isNumeric borderColor={borderColor}>{row.uploadedOnDate}</Td>}
                                <Td isNumeric borderColor={borderColor}>
                                  <Badge colorScheme="purple" variant="subtle">{row.idCardGenerated}</Badge>
                                </Td>
                                <Td isNumeric borderColor={borderColor}>
                                  <Badge colorScheme="orange" variant="subtle">{row.idCardNotGenerated}</Badge>
                                </Td>
                                <Td borderColor={borderColor}>
                                  <HStack spacing={2}>
                                    <Progress
                                      value={photoPct}
                                      colorScheme={photoPct >= 80 ? 'green' : photoPct >= 50 ? 'yellow' : 'red'}
                                      size="sm"
                                      w="80px"
                                      borderRadius="full"
                                    />
                                    <Text fontSize="xs" fontWeight="bold" minW="30px">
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
                  </TabPanel>

                  {/* ── Student Details Panel ─────────────────────────────── */}
                  <TabPanel px={0} py={2}>
                    <VStack align="stretch" spacing={4}>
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

                      <Box overflowX="auto" maxH="550px" overflowY="auto" border="1px solid" borderColor={borderColor} borderRadius="lg">
                        <Table variant="simple" size="sm">
                          <Thead position="sticky" top={0} zIndex={1}>
                            <Tr bg={gradientBg}>
                              <Th color="white" borderColor="white">Student ID</Th>
                              <Th color="white" borderColor="white">Name</Th>
                              <Th color="white" borderColor="white">Batch</Th>
                              <Th color="white" borderColor="white">Photo Status</Th>
                              <Th color="white" borderColor="white">Uploaded At</Th>
                              <Th color="white" borderColor="white">ID Card</Th>
                              <Th color="white" borderColor="white">ID Generated At</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {filteredStudents.slice(0, 500).map((s) => (
                              <Tr key={s.studentId} _hover={{ bg: hoverBg }}>
                                <Td fontWeight="semibold" fontFamily="mono" borderColor={borderColor}>{s.studentId}</Td>
                                <Td borderColor={borderColor}>{s.studentName || '—'}</Td>
                                <Td borderColor={borderColor}>{s.batch || '—'}</Td>
                                <Td borderColor={borderColor}>
                                  {s.Photo ? (
                                    <Badge colorScheme="green" variant="subtle" fontSize="xs">
                                      <HStack spacing={1}>
                                        <Icon as={CheckCircleIcon} boxSize={3.5} />
                                        <Text>Yes</Text>
                                      </HStack>
                                    </Badge>
                                  ) : (
                                    <Badge colorScheme="red" variant="subtle" fontSize="xs">
                                      <HStack spacing={1}>
                                        <Icon as={XCircleIcon} boxSize={3.5} />
                                        <Text>Missing</Text>
                                      </HStack>
                                    </Badge>
                                  )}
                                </Td>
                                <Td fontSize="xs" color="gray.500" borderColor={borderColor}>{formatDateTime(s.photoUploadedAt)}</Td>
                                <Td borderColor={borderColor}>
                                  {s.idCardGenerated ? (
                                    <Badge colorScheme="purple" variant="subtle" fontSize="xs">Generated</Badge>
                                  ) : (
                                    <Badge colorScheme="orange" variant="subtle" fontSize="xs">Pending</Badge>
                                  )}
                                </Td>
                                <Td fontSize="xs" color="gray.500" borderColor={borderColor}>{formatDateTime(s.idCardGeneratedAt)}</Td>
                              </Tr>
                            ))}
                            {filteredStudents.length === 0 && (
                              <Tr>
                                <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor} color="gray.400">
                                  No students found matching filters
                                </Td>
                              </Tr>
                            )}
                          </Tbody>
                        </Table>
                      </Box>
                      {filteredStudents.length > 500 && (
                        <Text fontSize="xs" color="gray.400" textAlign="center" mt={2}>
                          Showing first 500 of {filteredStudents.length} students. Use batch or search filters to narrow down.
                        </Text>
                      )}
                    </VStack>
                  </TabPanel>
                </TabPanels>
              </Tabs>
            </VStack>
          ) : (
            <Flex justify="center" py={10}>
              <Text color="gray.400">No data available</Text>
            </Flex>
          )}
        </Box>
      </Card>
    </Box>
  );
}
