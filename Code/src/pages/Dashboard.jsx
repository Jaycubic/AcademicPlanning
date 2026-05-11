// src/pages/Dashboard.jsx
import { useState, useEffect } from 'react';
import { io } from "socket.io-client";
import { motion } from 'framer-motion';
import {
  Box,
  SimpleGrid,
  Card,
  CardBody,
  CardHeader,
  IconButton,
  Table as ChakraTable,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  Button,
  Icon,
  Text,
  VStack,
  HStack,
  useDisclosure,
  useColorModeValue,
  Skeleton,
  SkeletonText,
  SkeletonCircle,
  ButtonGroup,
  Flex,
  Select,
} from '@chakra-ui/react';
import {
  UserGroupIcon,
  BookOpenIcon, // For Major
  AcademicCapIcon, // For Minor
  CheckCircleIcon,
  ArrowsPointingOutIcon,
  BanknotesIcon,
} from '@heroicons/react/24/outline';
import { lazy, Suspense } from 'react';
const Line = lazy(() => import('react-chartjs-2').then(m => ({ default: m.Line })));
// import { Line } from 'react-chartjs-2'; // Lazy loaded below
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import PageHeader from '../components/layout/PageHeader';
import DashboardService from '../services/DashboardService';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend
);

const MotionCard = motion(Card);

function StatCard({ title, stat, icon, color, isLoading }) {
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue(color, color);

  if (isLoading) {
    return (
      <MotionCard
        bg={bgColor}
        border="1px solid"
        borderColor="#304945"
        whileHover={{ y: -5 }}
        transition={{ duration: 0.2 }}
      >
        <CardBody>
          <HStack spacing={4}>
            <SkeletonCircle size="12" />
            <Box flex={1}>
              <SkeletonText mt="2" noOfLines={2} spacing="2" width="120px" />
            </Box>
          </HStack>
        </CardBody>
      </MotionCard>
    );
  }

  return (
    <MotionCard
      bg={bgColor}
      border="1px solid"
      borderColor="#304945"
      whileHover={{ y: -5 }}
      transition={{ duration: 0.2 }}
    >
      <CardBody>
        <HStack spacing={4}>
          <Box p={3} bg="gray.100" borderRadius="lg">
            <Icon as={icon} boxSize={6} color={color} />
          </Box>
          <Box flex={1}>
            <Text fontSize="sm" color={textColor}>{title}</Text>
            <Text fontSize="2xl" fontWeight="bold" color={textColor}>{stat}</Text>
          </Box>
        </HStack>
      </CardBody>
    </MotionCard>
  );
}

function SkeletonTable({ rows = 4, cols = 4 }) {
  return (
    <Box overflowX="auto">
      <ChakraTable size="sm" width="100%">
        <Thead>
          <Tr>
            {[...Array(cols)].map((_, i) => (
              <Th key={i} bg="gray.200">
                <Skeleton height="20px" width="80%" />
              </Th>
            ))}
          </Tr>
        </Thead>
        <Tbody>
          {[...Array(rows)].map((_, rowIdx) => (
            <Tr key={rowIdx}>
              {[...Array(cols)].map((_, colIdx) => (
                <Td key={colIdx}>
                  <Skeleton height="16px" width={`${70 + (colIdx * 10)}%`} />
                </Td>
              ))}
            </Tr>
          ))}
        </Tbody>
      </ChakraTable>
    </Box>
  );
}

function SkeletonChart({ height = '400px' }) {
  return (
    <Box height={height} position="relative">
      <Box
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        bg="gray.50"
        borderRadius="md"
        overflow="hidden"
      >
        <Skeleton height="100%" width="100%" />
      </Box>
    </Box>
  );
}

function Dashboard() {
  const user = JSON.parse(localStorage.getItem('user'));
  const [isLoading, setIsLoading] = useState(true);

  // Existing Data
  const [totalStudents, setTotalStudents] = useState(0);
  const [genderBatchCount, setGenderBatchCount] = useState({ data: [], grandTotal: {} });
  const [inOutCount, setInOutCount] = useState([]);
  const [inOutBatchCount, setInOutBatchCount] = useState({ data: [], grandTotal: {} });

  // New Data
  const [majorCount, setMajorCount] = useState(0);
  const [minorCount, setMinorCount] = useState(0);
  const [majorDistribution, setMajorDistribution] = useState([]);
  const [minorDistribution, setMinorDistribution] = useState([]);
  const [totalCredited, setTotalCredited] = useState(0);

  // Graph Data
  const [trendsData, setTrendsData] = useState(null);
  const [trendsLoading, setTrendsLoading] = useState(false);
  const [batchPrefix, setBatchPrefix] = useState('UG');
  const [dataMode, setDataMode] = useState('major'); // 'major' | 'minor'

  // Modals
  const genderModal = useDisclosure();
  const inOutModal = useDisclosure();
  const majorModal = useDisclosure();
  const minorModal = useDisclosure();
  const trendsModal = useDisclosure();

  const COLORS = {
    primary: '#2563eb', // Blue
    secondary: '#10b981', // Green
    accent: '#8b5cf6', // Violet (New for Major)
    minor: '#f59e0b', // Amber (New for Minor)
    warning: '#f97316', // Orange
    lightBg: '#f9fafb',
    textPrimary: '#111827',
    textSecondary: '#6b7280',
    white: '#ffffff',
    border: '#e5e7eb',
  };

  const MotionTr = motion(Tr);

  const formatLabel = (label) => {
    const typeLabel = dataMode === 'minor' ? 'Minor' : 'Major';
    if (!label) return `Undeclared ${typeLabel}`;
    const strLabel = String(label).trim();
    if (strLabel === 'N/A' || strLabel === '#N/A' || strLabel === 'null' || strLabel === 'NULL' || strLabel === '') return `Undeclared ${typeLabel}`;
    // If backend already formatted it as "Undeclared Major/Minor", return it
    if (strLabel.includes('Undeclared')) return strLabel;
    return strLabel;
  };

  const CustomLegend = ({ datasets }) => {
    if (!datasets) return null;
    return (
      <VStack
        align="start"
        spacing={2}
        maxH="600px"
        overflowY="auto"
        pl={10} // Space between chart and legend
        pr={2}
        width="220px"
        css={{
          '&::-webkit-scrollbar': { width: '4px' },
          '&::-webkit-scrollbar-track': { background: 'transparent' },
          '&::-webkit-scrollbar-thumb': { background: '#CBD5E0', borderRadius: '24px' },
        }}
      >
        {datasets.map((ds, i) => (
          <HStack key={i} spacing={2} width="100%">
            <Box boxSize="8px" borderRadius="full" bg={getLineColor(i)} flexShrink={0} />
            <Text fontSize="9px" color={COLORS.textSecondary} isTruncated title={formatLabel(ds.label)}>
              {formatLabel(ds.label)}
            </Text>
          </HStack>
        ))}
      </VStack>
    );
  };

  // Initial Data Fetch
  useEffect(() => {
    // 1. Load from cache immediately for instant paint
    const cachedData = localStorage.getItem('dashboard_cache');
    if (cachedData) {
      try {
        const data = JSON.parse(cachedData);
        if (data.totalStudentCount) setTotalStudents(data.totalStudentCount?.total ?? data.totalStudentCount ?? 0);
        if (data.genderBatchCount) setGenderBatchCount(data.genderBatchCount);
        if (data.inOutCount) setInOutCount(data.inOutCount);
        if (data.inOutBatchCount) setInOutBatchCount(data.inOutBatchCount);
        if (data.majorCount) setMajorCount(data.majorCount?.total ?? data.majorCount ?? 0);
        if (data.minorCount) setMinorCount(data.minorCount?.total ?? data.minorCount ?? 0);
        if (data.majorDistribution) setMajorDistribution(data.majorDistribution);
        if (data.minorDistribution) setMinorDistribution(data.minorDistribution);
        setIsLoading(false);
      } catch (e) {
        console.warn('Failed to parse dashboard cache', e);
      }
    }

    const socket = io({
      path: "/socket.io",
      transports: ['websocket']
    });

    // Fetch socket data
    socket.on("connect", () => {
      console.log("Connected to Socket.IO server");
      socket.emit("requestData");
    });

    socket.on("updateData", (data) => {
      console.log("Socket Data Received:", data);

      // Update states
      setTotalStudents(data.totalStudentCount?.total ?? data.totalStudentCount ?? 0);
      setGenderBatchCount(data.genderBatchCount);
      setInOutCount(data.inOutCount);
      setInOutBatchCount(data.inOutBatchCount);

      if (data.majorCount !== undefined) setMajorCount(data.majorCount?.total ?? data.majorCount ?? 0);
      if (data.minorCount !== undefined) setMinorCount(data.minorCount?.total ?? data.minorCount ?? 0);
      if (data.majorDistribution) setMajorDistribution(data.majorDistribution);
      if (data.minorDistribution) setMinorDistribution(data.minorDistribution);

      setIsLoading(false);

      // Save to cache
      const currentCache = JSON.parse(localStorage.getItem('dashboard_cache') || '{}');
      const updatedCache = { ...currentCache, ...data };
      localStorage.setItem('dashboard_cache', JSON.stringify(updatedCache));
    });

    // Fetch new HTTP data
    const fetchNewData = async () => {
      try {
        const [mCount, miCount, mDist, miDist, credited] = await Promise.all([
          DashboardService.getMajorCount(),
          DashboardService.getMinorCount(),
          DashboardService.getMajorDistribution(),
          DashboardService.getMinorDistribution(),
          DashboardService.getTotalCreditedToBank(),
        ]);
        console.log("Fetched Analytics Data:", { mCount, miCount, mDist, miDist, credited });
        setMajorCount(mCount);
        setMinorCount(miCount);
        setMajorDistribution(mDist);
        setMinorDistribution(miDist);
        setTotalCredited(credited);

        // Update cache with HTTP results
        const currentCache = JSON.parse(localStorage.getItem('dashboard_cache') || '{}');
        const updatedCache = {
          ...currentCache,
          majorCount: mCount,
          minorCount: miCount,
          majorDistribution: mDist,
          minorDistribution: miDist,
          totalCredited: credited,
        };
        localStorage.setItem('dashboard_cache', JSON.stringify(updatedCache));
      } catch (err) {
        console.error("Error fetching new analytics:", err);
      }
    };

    fetchNewData();

    return () => socket.disconnect();
  }, []);

  // Fetch Trends Data when controls change
  useEffect(() => {
    const fetchTrends = async () => {
      setTrendsLoading(true);
      try {
        const data = await DashboardService.getTrendsData(dataMode, batchPrefix);
        setTrendsData(data);
      } catch (err) {
        console.error("Error fetching trends:", err);
      } finally {
        setTrendsLoading(false);
      }
    };
    fetchTrends();
  }, [batchPrefix, dataMode]);

  const renderSmallTable = (data, columns, maxRows = 5, headerColor) => (
    <Box overflowX="auto">
      <ChakraTable size="sm" width="100%">
        <Thead>
          <Tr>
            {columns.map((col, index) => (
              <Th
                key={index}
                bg={headerColor}
                color={COLORS.white}
                textAlign="center"
                whiteSpace="nowrap"
                px={2}
              >
                {col}
              </Th>
            ))}
          </Tr>
        </Thead>
        <Tbody>
          {data.slice(0, maxRows).map((row, rowIndex) => (
            <MotionTr
              key={rowIndex}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.2 }}
            >
              {Object.entries(row).map(([key, cell], cellIndex) => {
                const isLabel = key.toLowerCase().includes('major') || key.toLowerCase().includes('minor');
                const formattedCell = isLabel ? formatLabel(cell) : cell;
                return (
                  <Td key={cellIndex} textAlign="center" whiteSpace="nowrap" fontSize="xs">
                    {formattedCell}
                  </Td>
                );
              })}
            </MotionTr>
          ))}
        </Tbody>
      </ChakraTable>
    </Box>
  );

  const renderFullTable = (data, columns, grandTotal = null, headerColor) => (
    <ChakraTable>
      <Thead position="sticky" top={0} bg={COLORS.white} zIndex={1}>
        <Tr>
          {columns.map((col, index) => (
            <Th
              key={index}
              bg={headerColor}
              color={COLORS.white}
              textAlign="center"
              whiteSpace="nowrap"
            >
              {col}
            </Th>
          ))}
        </Tr>
      </Thead>
      <Tbody>
        {data.map((row, rowIndex) => (
          <Tr key={rowIndex}>
            {Object.entries(row).map(([key, cell], cellIndex) => {
              const isLabel = key.toLowerCase().includes('major') || key.toLowerCase().includes('minor');
              const formattedCell = isLabel ? formatLabel(cell) : cell;
              return (
                <Td key={cellIndex} textAlign="center" whiteSpace="nowrap" fontSize="sm">
                  {formattedCell}
                </Td>
              );
            })}
          </Tr>
        ))}
        {grandTotal && (
          <Tr bg={COLORS.lightBg}>
            <Td textAlign="center"><strong>Grand Total</strong></Td>
            {Object.values(grandTotal).map((total, index) => (
              <Td key={index} textAlign="center"><strong>{total}</strong></Td>
            ))}
          </Tr>
        )}
      </Tbody>
    </ChakraTable>
  );

  // Line Chart Configuration
  const lineChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false // Use custom legend instead
      },
      title: {
        display: true,
        text: `${dataMode === 'major' ? 'Major' : 'Minor'} Distribution over Batches (${batchPrefix})`,
        font: { size: 14, weight: 'bold' },
        padding: { bottom: 20 }
      },
      tooltip: {
        backgroundColor: 'rgba(255, 255, 255, 0.9)',
        titleColor: COLORS.textPrimary,
        bodyColor: COLORS.textSecondary,
        borderColor: COLORS.border,
        borderWidth: 1,
        padding: 10,
        boxPadding: 5,
        usePointStyle: true,
      }
    },
    scales: {
      y: {
        beginAtZero: true,
        grid: { color: 'rgba(0, 0, 0, 0.05)' },
        title: { display: true, text: 'Student Count', font: { size: 10, weight: '600' } },
        ticks: { font: { size: 9 }, color: COLORS.textSecondary }
      },
      x: {
        grid: { display: false },
        title: { display: true, text: 'Batch', font: { size: 10, weight: '600' } },
        ticks: { font: { size: 9 }, color: COLORS.textSecondary }
      }
    },
    interaction: {
      mode: 'index',
      intersect: false,
    },
    layout: {
      padding: {
        right: 0
      }
    }
  };

  // Generate distinct colors for lines
  const getLineColor = (index) => {
    const hues = [0, 60, 120, 180, 240, 300, 30, 90, 150, 210, 270, 330];
    const hue = hues[index % hues.length];
    return `hsl(${hue}, 70%, 50%)`;
  };

  const getChartData = () => {
    if (!trendsData) return { labels: [], datasets: [] };

    return {
      labels: trendsData.labels,
      datasets: trendsData.datasets.map((ds, i) => ({
        label: formatLabel(ds.label),
        data: ds.data,
        borderColor: getLineColor(i),
        backgroundColor: getLineColor(i),
        tension: 0.4, // Smooth curve
        pointRadius: 4,
        pointHoverRadius: 6,
      }))
    };
  };

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <PageHeader
        title={`Welcome back, ${user?.username || 'Admin'}`}
        description="Here's an overview of the Academic Management System"
      />

      {/* Row 1: Stat Cards */}
      <SimpleGrid columns={{ base: 1, md: 2, lg: 4 }} spacing={6} mb={6}>
        <StatCard title="Total Students" stat={totalStudents} icon={UserGroupIcon} color={COLORS.primary} isLoading={isLoading} />
        <StatCard title="Major Count" stat={majorCount} icon={BookOpenIcon} color={COLORS.accent} isLoading={isLoading} />
        <StatCard title="Minor Count" stat={minorCount} icon={AcademicCapIcon} color={COLORS.minor} isLoading={isLoading} />
        <StatCard title="Students Present" stat={inOutCount.find((item) => item.inOut === 'IN')?.count || 0} icon={CheckCircleIcon} color={COLORS.warning} isLoading={isLoading} />
      </SimpleGrid>

      {/* VF Payment Stat */}
      <SimpleGrid columns={{ base: 1, md: 1, lg: 1 }} spacing={6} mb={6}>
        <StatCard
          title="Total Amount Credited to Bank (VF Payments)"
          stat={totalCredited > 0 ? `₹ ${Number(totalCredited).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}
          icon={BanknotesIcon}
          color="#059669"
          isLoading={isLoading}
        />
      </SimpleGrid>

      {/* Row 2: Data Cards (Tables) */}
      <SimpleGrid columns={{ base: 1, md: 2, lg: 4 }} spacing={6}>
        {/* Gender Card */}
        <MotionCard bg={COLORS.white} border="1px solid" borderColor={COLORS.border} whileHover={{ y: -5 }} transition={{ duration: 0.2 }}>
          <CardHeader position="relative" pb={0}>
            <HStack>
              <Icon as={UserGroupIcon} boxSize={8} color={COLORS.primary} />
              <VStack align="start">
                <Text fontSize="lg" fontWeight="bold" color={COLORS.textPrimary}>Gender-wise Count</Text>
              </VStack>
            </HStack>
            <IconButton aria-label="View more" icon={<Icon as={ArrowsPointingOutIcon} />} position="absolute" top={2} right={2} onClick={genderModal.onOpen} />
          </CardHeader>
          <CardBody>
            {isLoading ? <SkeletonTable rows={4} cols={4} /> : renderSmallTable(
              genderBatchCount.data.map(({ batch, female, male, total }) => ({ batch, female, male, total })),
              ['Batch', 'Female', 'Male', 'Total'],
              5,
              COLORS.primary
            )}
          </CardBody>
        </MotionCard>

        {/* Major Card */}
        <MotionCard bg={COLORS.white} border="1px solid" borderColor={COLORS.border} whileHover={{ y: -5 }} transition={{ duration: 0.2 }}>
          <CardHeader position="relative" pb={0}>
            <HStack>
              <Icon as={BookOpenIcon} boxSize={8} color={COLORS.accent} />
              <VStack align="start">
                <Text fontSize="lg" fontWeight="bold" color={COLORS.textPrimary}>Major-wise Count</Text>
              </VStack>
            </HStack>
            <IconButton aria-label="View more" icon={<Icon as={ArrowsPointingOutIcon} />} position="absolute" top={2} right={2} onClick={majorModal.onOpen} />
          </CardHeader>
          <CardBody>
            {isLoading ? <SkeletonTable rows={4} cols={2} /> : renderSmallTable(
              majorDistribution,
              ['Major', 'Count'],
              5,
              COLORS.accent
            )}
          </CardBody>
        </MotionCard>

        {/* Minor Card */}
        <MotionCard bg={COLORS.white} border="1px solid" borderColor={COLORS.border} whileHover={{ y: -5 }} transition={{ duration: 0.2 }}>
          <CardHeader position="relative" pb={0}>
            <HStack>
              <Icon as={AcademicCapIcon} boxSize={8} color={COLORS.minor} />
              <VStack align="start">
                <Text fontSize="lg" fontWeight="bold" color={COLORS.textPrimary}>Minor-wise Count</Text>
              </VStack>
            </HStack>
            <IconButton aria-label="View more" icon={<Icon as={ArrowsPointingOutIcon} />} position="absolute" top={2} right={2} onClick={minorModal.onOpen} />
          </CardHeader>
          <CardBody>
            {isLoading ? <SkeletonTable rows={4} cols={2} /> : renderSmallTable(
              minorDistribution,
              ['Minor', 'Count'],
              5,
              COLORS.minor
            )}
          </CardBody>
        </MotionCard>

        {/* IN/OUT Card */}
        <MotionCard bg={COLORS.white} border="1px solid" borderColor={COLORS.border} whileHover={{ y: -5 }} transition={{ duration: 0.2 }}>
          <CardHeader position="relative" pb={0}>
            <HStack>
              <Icon as={CheckCircleIcon} boxSize={8} color={COLORS.warning} />
              <VStack align="start">
                <Text fontSize="lg" fontWeight="bold" color={COLORS.textPrimary}>IN/OUT Count</Text>
              </VStack>
            </HStack>
            <IconButton aria-label="View more" icon={<Icon as={ArrowsPointingOutIcon} />} position="absolute" top={2} right={2} onClick={inOutModal.onOpen} />
          </CardHeader>
          <CardBody>
            {isLoading ? <SkeletonTable rows={4} cols={4} /> : renderSmallTable(
              inOutBatchCount.data.map(({ batch, in: inCount, out, total }) => ({ batch, in: inCount, out, total })),
              ['Batch', 'IN', 'OUT', 'Total'],
              5,
              COLORS.warning
            )}
          </CardBody>
        </MotionCard>
      </SimpleGrid>

      {/* Row 3: Interactive Line Graph */}
      <MotionCard mt={6} bg={COLORS.white} border="1px solid" borderColor={COLORS.border} whileHover={{ y: -5 }} transition={{ duration: 0.2 }}>
        <CardHeader display="flex" justifyContent="space-between" alignItems="center" pb={2}>
          <HStack spacing={4}>
            <Text fontSize="lg" fontWeight="bold" color={COLORS.textPrimary}>Trend Analytics</Text>
            <ButtonGroup isAttached size="xs" variant="outline">
              <Button
                onClick={() => setBatchPrefix('UG')}
                bg={batchPrefix === 'UG' ? 'gray.100' : 'transparent'}
              >
                UG
              </Button>
              <Button
                onClick={() => setBatchPrefix('PG')}
                bg={batchPrefix === 'PG' ? 'gray.100' : 'transparent'}
              >
                PG
              </Button>
            </ButtonGroup>
            <Select
              size="xs"
              width="130px"
              value={dataMode}
              onChange={(e) => setDataMode(e.target.value)}
              borderRadius="md"
            >
              <option value="major">Major</option>
              <option value="minor">Minor</option>
            </Select>
          </HStack>
          <IconButton size="sm" aria-label="Expand graph" icon={<Icon as={ArrowsPointingOutIcon} />} onClick={trendsModal.onOpen} />
        </CardHeader>
        <CardBody pt={0}>
          {trendsLoading ? <SkeletonChart height="600px" /> : (
            <Flex height="600px" align="start">
              <Box flex={1} height="100%">
                <Suspense fallback={<SkeletonChart height="600px" />}>
                  <Line data={getChartData()} options={lineChartOptions} />
                </Suspense>
              </Box>
              <CustomLegend datasets={trendsData?.datasets} />
            </Flex>
          )}
        </CardBody>
      </MotionCard>

      {/* Modals */}

      {/* Gender Modal */}
      <Modal isOpen={genderModal.isOpen} onClose={genderModal.onClose} size="xl">
        <ModalOverlay />
        <ModalContent maxHeight="80vh" overflowY="auto">
          <ModalHeader color={COLORS.primary}>Gender-wise Student Count</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {renderFullTable(
              genderBatchCount.data.map(({ batch, female, male, total }) => ({ batch, female, male, total })),
              ['Batch', 'Female', 'Male', 'Total'],
              genderBatchCount.grandTotal,
              COLORS.primary
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={genderModal.onClose}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Major Modal */}
      <Modal isOpen={majorModal.isOpen} onClose={majorModal.onClose} size="xl">
        <ModalOverlay />
        <ModalContent maxHeight="80vh" overflowY="auto">
          <ModalHeader color={COLORS.accent}>Major-wise Student Count</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {renderFullTable(
              majorDistribution,
              ['Major', 'Count'],
              null,
              COLORS.accent
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={majorModal.onClose}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Minor Modal */}
      <Modal isOpen={minorModal.isOpen} onClose={minorModal.onClose} size="xl">
        <ModalOverlay />
        <ModalContent maxHeight="80vh" overflowY="auto">
          <ModalHeader color={COLORS.minor}>Minor-wise Student Count</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {renderFullTable(
              minorDistribution,
              ['Minor', 'Count'],
              null,
              COLORS.minor
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={minorModal.onClose}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* IN/OUT Modal */}
      <Modal isOpen={inOutModal.isOpen} onClose={inOutModal.onClose} size="xl">
        <ModalOverlay />
        <ModalContent maxHeight="80vh" overflowY="auto">
          <ModalHeader color={COLORS.warning}>Batch-wise IN/OUT Count</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {renderFullTable(
              inOutBatchCount.data.map((item) => ({
                batch: item.batch,
                in: item.in || 0,
                out: item.out || 0,
                noPunch: item.noPunch || 0,
                total: item.total || 0,
              })),
              ['Batch', 'IN', 'OUT', 'NO PUNCH', 'Total'],
              inOutBatchCount.grandTotal,
              COLORS.warning
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={inOutModal.onClose}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Trends Graph Modal */}
      <Modal isOpen={trendsModal.isOpen} onClose={trendsModal.onClose} size="full">
        <ModalOverlay />
        <ModalContent maxHeight="95vh">
          <ModalHeader borderBottom="1px solid" borderColor="gray.100">
            <Flex justifyContent="space-between" alignItems="center" pr={10}>
              <HStack spacing={8}>
                <Text fontSize="xl" fontWeight="bold">{dataMode === 'major' ? 'Major' : 'Minor'} Trends</Text>
                <ButtonGroup isAttached size="sm" variant="outline">
                  <Button
                    onClick={() => setBatchPrefix('UG')}
                    bg={batchPrefix === 'UG' ? 'gray.100' : 'transparent'}
                  >
                    UG
                  </Button>
                  <Button
                    onClick={() => setBatchPrefix('PG')}
                    bg={batchPrefix === 'PG' ? 'gray.100' : 'transparent'}
                  >
                    PG
                  </Button>
                </ButtonGroup>
                <Select
                  size="sm"
                  width="180px"
                  value={dataMode}
                  onChange={(e) => setDataMode(e.target.value)}
                >
                  <option value="major">Major Distribution</option>
                  <option value="minor">Minor Distribution</option>
                </Select>
              </HStack>
            </Flex>
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody pb={6} pt={2}>
            {trendsLoading ? <SkeletonChart height="calc(95vh - 150px)" /> : (
              <Flex height="calc(95vh - 150px)" minHeight="600px" align="start">
                <Box flex={1} height="100%">
                  <Suspense fallback={<SkeletonChart height="400px" />}>
                    <Line
                      data={getChartData()}
                      options={{
                        ...lineChartOptions,
                        maintainAspectRatio: false,
                      }}
                    />
                  </Suspense>
                </Box>
                <CustomLegend datasets={trendsData?.datasets} />
              </Flex>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>

    </Box>
  );
}

export default Dashboard;
