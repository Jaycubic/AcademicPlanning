// src/pages/EndTermFeedbackAdminDashboard.jsx
// Admin-only analytics dashboard for end-term faculty feedback.
// UI, colors and design match Dashboard.jsx exactly.

import React, { useState, useEffect } from 'react';
import {
  Box,
  SimpleGrid,
  Card,
  CardBody,
  CardHeader,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Text,
  VStack,
  HStack,
  Flex,
  Select,
  Skeleton,
  SkeletonText,
  SkeletonCircle,
  Icon,
  useColorModeValue,
  useToast,
} from '@chakra-ui/react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  RadialLinearScale,
  PointElement,
  LineElement,
  Filler,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar, Radar } from 'react-chartjs-2';
import {
  ChartBarIcon,
  AcademicCapIcon,
  UserGroupIcon,
  BookOpenIcon,
} from '@heroicons/react/24/outline';
import PageHeader from '../../../components/layout/PageHeader';
import { endTermFeedbackDashboardService } from '../services/endTermFeedbackDashboardService';
import { authService } from '../../../services/authService';
import { Navigate } from 'react-router-dom';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  RadialLinearScale,
  PointElement,
  LineElement,
  Filler,
  Title,
  Tooltip,
  Legend
);

// ── Color palette – exactly matches Dashboard.jsx ─────────────────────────────
const COLORS = {
  primary:       '#2563eb',   // Blue
  secondary:     '#10b981',   // Green
  accent:        '#8b5cf6',   // Violet
  warning:       '#f97316',   // Orange
  lightBg:       '#f9fafb',
  textPrimary:   '#111827',
  textSecondary: '#6b7280',
  white:         '#ffffff',
  border:        '#e5e7eb',
};

// ── Stat Card – same structure as Dashboard.jsx StatCard ─────────────────────
function StatCard({ title, stat, sub, icon, color, isLoading }) {
  const bgColor   = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue(color, color);

  if (isLoading) {
    return (
      <Card bg={bgColor} border="1px solid" borderColor="#304945">
        <CardBody>
          <HStack spacing={4}>
            <SkeletonCircle size="12" />
            <Box flex={1}>
              <SkeletonText mt="2" noOfLines={2} spacing="2" width="120px" />
            </Box>
          </HStack>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card bg={bgColor} border="1px solid" borderColor="#304945">
      <CardBody>
        <HStack spacing={4}>
          <Box p={3} bg="gray.100" borderRadius="lg">
            <Icon as={icon} boxSize={6} color={color} />
          </Box>
          <Box flex={1}>
            <Text fontSize="sm" color={textColor}>{title}</Text>
            <Text fontSize="2xl" fontWeight="bold" color={textColor}>{stat ?? '—'}</Text>
            {sub && <Text fontSize="xs" color={COLORS.textSecondary}>{sub}</Text>}
          </Box>
        </HStack>
      </CardBody>
    </Card>
  );
}

// ── Chart skeleton ────────────────────────────────────────────────────────────
function SkeletonChart({ height = '280px' }) {
  return (
    <Box height={height} position="relative">
      <Box
        position="absolute" top={0} left={0} right={0} bottom={0}
        bg="gray.50" borderRadius="md" overflow="hidden"
      >
        <Skeleton height="100%" width="100%" />
      </Box>
    </Box>
  );
}

// ── Chart legend label ────────────────────────────────────────────────────────
function LegendDot({ color, label }) {
  return (
    <HStack spacing={2}>
      <Box w="10px" h="10px" borderRadius="2px" bg={color} flexShrink={0} />
      <Text fontSize="xs" color={COLORS.textSecondary}>{label}</Text>
    </HStack>
  );
}

// ── Instructor rating colour ──────────────────────────────────────────────────
function instrColor(val) {
  if (val == null) return COLORS.textSecondary;
  if (val >= 4.0) return '#10b981';
  if (val >= 3.5) return '#f97316';
  return '#ef4444';
}

// ── Shared chart options helpers ──────────────────────────────────────────────
function makeBarOptions({ horizontal = false, max = 5 } = {}) {
  return {
    indexAxis: horizontal ? 'y' : 'x',
    responsive: true,
    maintainAspectRatio: false,
    animation: false,          // ← no chart animations
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: 'rgba(255,255,255,0.95)',
        titleColor: COLORS.textPrimary,
        bodyColor: COLORS.textSecondary,
        borderColor: COLORS.border,
        borderWidth: 1,
        padding: 10,
      },
    },
    scales: {
      x: {
        ...(horizontal ? {} : { min: 0, max }),
        ticks: { color: COLORS.textSecondary, font: { size: 10 } },
        grid: { color: 'rgba(0,0,0,0.05)', display: !horizontal },
      },
      y: {
        ...(horizontal ? { min: 0, max } : {}),
        ticks: { color: COLORS.textSecondary, font: { size: 10 } },
        grid: { color: 'rgba(0,0,0,0.05)', display: horizontal },
      },
    },
  };
}

const radarOptions = {
  responsive: true,
  maintainAspectRatio: false,
  animation: false,            // ← no chart animations
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: 'rgba(255,255,255,0.95)',
      titleColor: COLORS.textPrimary,
      bodyColor: COLORS.textSecondary,
      borderColor: COLORS.border,
      borderWidth: 1,
      padding: 10,
    },
  },
  scales: {
    r: {
      min: 0,
      max: 5,
      ticks: { stepSize: 1, color: COLORS.textSecondary, font: { size: 9 }, backdropColor: 'transparent' },
      grid: { color: 'rgba(0,0,0,0.08)' },
      pointLabels: { color: COLORS.textSecondary, font: { size: 10 } },
      angleLines: { color: 'rgba(0,0,0,0.08)' },
    },
  },
};

// ── Main Component ────────────────────────────────────────────────────────────
// Role guard as its own component so the page's hooks run in the same order on every render.
function EndTermFeedbackAdminDashboard() {
  const user = authService.getCurrentUser();
  if (user?.role !== 'admin') return <Navigate to="/" replace />;
  return <EndTermFeedbackAdminDashboardPage />;
}

function EndTermFeedbackAdminDashboardPage() {
  const user = authService.getCurrentUser();

  const toast        = useToast();
  const bgColor      = useColorModeValue('white', 'gray.800');
  const textColor    = useColorModeValue('gray.600', 'gray.300');
  const borderColor  = useColorModeValue('gray.200', 'gray.600');
  const titleColor   = useColorModeValue('gray.700', 'white');
  const subTextColor = useColorModeValue('gray.500', 'gray.400');
  const rowHoverBg   = useColorModeValue('gray.50', 'gray.700');


  // ── Filter state ──────────────────────────────────────────────────────────
  const [terms, setTerms]           = useState([]);
  const [departments, setDepts]     = useState([]);
  const [selectedTerm, setTerm]     = useState('');
  const [selectedDept, setDept]     = useState('All');

  // ── Data state ────────────────────────────────────────────────────────────
  const [kpis, setKpis]                     = useState(null);
  const [courses, setCourses]               = useState([]);
  const [questionData, setQuestionData]     = useState(null);
  const [deptData, setDeptData]             = useState([]);

  // ── Loading ───────────────────────────────────────────────────────────────
  const [loadingTerms,  setLoadingTerms]  = useState(true);
  const [loadingDepts,  setLoadingDepts]  = useState(false);
  const [loadingKpis,   setLoadingKpis]   = useState(false);
  const [loadingCharts, setLoadingCharts] = useState(false);

  // Fetch terms once
  useEffect(() => {
    (async () => {
      setLoadingTerms(true);
      try {
        const termList = await endTermFeedbackDashboardService.getTerms();
        setTerms(termList);
        if (termList.length > 0) setTerm(termList[0]);
      } catch (err) {
        toast({ title: 'Error loading terms', description: err.message, status: 'error', duration: 3000 });
      } finally {
        setLoadingTerms(false);
      }
    })();
  }, []);

  // Fetch departments when term changes
  useEffect(() => {
    if (!selectedTerm) return;
    (async () => {
      setLoadingDepts(true);
      setDept('All');
      try {
        const list = await endTermFeedbackDashboardService.getDepartments(selectedTerm);
        setDepts(list);
      } catch (err) {
        console.error('dept load error', err);
      } finally {
        setLoadingDepts(false);
      }
    })();
  }, [selectedTerm]);

  // Fetch all chart data when term or dept changes
  useEffect(() => {
    if (!selectedTerm) return;
    (async () => {
      setLoadingKpis(true);
      setLoadingCharts(true);
      try {
        const [kpiRes, courseRes, qRes, deptRes] = await Promise.all([
          endTermFeedbackDashboardService.getKpis(selectedTerm, selectedDept),
          endTermFeedbackDashboardService.getCourseRatings(selectedTerm, selectedDept),
          endTermFeedbackDashboardService.getQuestionAverages(selectedTerm, selectedDept),
          endTermFeedbackDashboardService.getDepartmentParticipation(selectedTerm),
        ]);
        setKpis(kpiRes);
        setCourses(courseRes?.courses ?? []);
        setQuestionData(qRes);
        setDeptData(deptRes?.departments ?? []);
      } catch (err) {
        toast({ title: 'Error loading dashboard', description: err.message, status: 'error', duration: 3000 });
      } finally {
        setLoadingKpis(false);
        setLoadingCharts(false);
      }
    })();
  }, [selectedTerm, selectedDept]);

  // ── Chart data ────────────────────────────────────────────────────────────

  const courseBarData = {
    labels: courses.map(c => c.courseId),
    datasets: [
      {
        label: 'Instructor avg',
        data: courses.map(c => c.instructorAvg),
        backgroundColor: COLORS.primary,
        borderRadius: 3,
        barPercentage: 0.5,
        categoryPercentage: 0.7,
      },
      {
        label: 'Course avg',
        data: courses.map(c => c.courseAvg),
        backgroundColor: COLORS.secondary,
        borderRadius: 3,
        barPercentage: 0.5,
        categoryPercentage: 0.7,
      },
    ],
  };

  const radarChartData = questionData ? {
    labels: questionData.radar.labels,
    datasets: [{
      label: 'Avg score',
      data: questionData.radar.data,
      backgroundColor: `${COLORS.primary}22`,
      borderColor: COLORS.primary,
      pointBackgroundColor: COLORS.primary,
      pointRadius: 4,
    }],
  } : null;

  const learningBarData = questionData ? {
    labels: questionData.learning.labels,
    datasets: [{
      label: 'Avg score',
      data: questionData.learning.data,
      backgroundColor: COLORS.secondary,
      borderRadius: 3,
      barThickness: 14,
    }],
  } : null;

  const shortDeptName = name => {
    const map = {
      'Physical & Natural Sciences': 'Phys & Nat Sci',
      'Business': 'Business',
      'Humanities': 'Humanities',
      'Engineering': 'Engineering',
    };
    return map[name] || name.split(' ').slice(0, 3).join(' ');
  };

  const deptBarData = {
    labels: deptData.map(d => shortDeptName(d.name)),
    datasets: [
      {
        label: 'Booked',
        data: deptData.map(d => d.booked),
        backgroundColor: COLORS.primary,
        borderRadius: 3,
        barPercentage: 0.5,
        categoryPercentage: 0.7,
      },
      {
        label: 'Responded',
        data: deptData.map(d => d.responded),
        backgroundColor: COLORS.warning,
        borderRadius: 3,
        barPercentage: 0.5,
        categoryPercentage: 0.7,
      },
    ],
  };

  const courseBarOpts  = makeBarOptions({ max: 5 });
  const learningOpts   = makeBarOptions({ horizontal: true, max: 5 });
  const deptBarOpts    = makeBarOptions({});

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <PageHeader
        title="Feedback Analytics"
        description="End-of-term faculty feedback summary across all departments"
      />

      {/* ── Filters ── */}
      <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4} mb={6}>
        <Box>
          <Text fontSize="xs" fontWeight="700" textTransform="uppercase" letterSpacing="wider" color={subTextColor} mb={1}>
            Term
          </Text>
          {loadingTerms ? (
            <Skeleton h="40px" borderRadius="md" />
          ) : (
            <Select
              value={selectedTerm}
              onChange={e => setTerm(e.target.value)}
              bg={bgColor}
              borderColor={borderColor}
              size="md"
            >
              {terms.map(t => <option key={t} value={t}>{t}</option>)}
            </Select>
          )}
        </Box>

        <Box>
          <Text fontSize="xs" fontWeight="700" textTransform="uppercase" letterSpacing="wider" color={subTextColor} mb={1}>
            Department
          </Text>
          {loadingDepts ? (
            <Skeleton h="40px" borderRadius="md" />
          ) : (
            <Select
              value={selectedDept}
              onChange={e => setDept(e.target.value)}
              bg={bgColor}
              borderColor={borderColor}
              size="md"
            >
              <option value="All">All Departments</option>
              {departments.map(d => <option key={d} value={d}>{d}</option>)}
            </Select>
          )}
        </Box>
      </SimpleGrid>

      {/* ── KPI Stat Cards ── */}
      <SimpleGrid columns={{ base: 2, md: 3, lg: 5 }} spacing={4} mb={6}>
        <StatCard
          title="Courses Offered"
          stat={kpis?.coursesOffered}
          icon={BookOpenIcon}
          color={COLORS.primary}
          isLoading={loadingKpis}
        />
        <StatCard
          title="Avg Instructor Rating"
          stat={kpis?.avgInstructor != null ? kpis.avgInstructor.toFixed(2) : null}
          sub="out of 5.00"
          icon={AcademicCapIcon}
          color={COLORS.secondary}
          isLoading={loadingKpis}
        />
        <StatCard
          title="Avg Course Rating"
          stat={kpis?.avgCourse != null ? kpis.avgCourse.toFixed(2) : null}
          sub="out of 5.00"
          icon={ChartBarIcon}
          color={COLORS.accent}
          isLoading={loadingKpis}
        />
        <StatCard
          title="Total Responses"
          stat={kpis?.totalResponses}
          icon={UserGroupIcon}
          color={COLORS.warning}
          isLoading={loadingKpis}
        />
        <StatCard
          title="Booked Places"
          stat={kpis?.totalBooked}
          icon={UserGroupIcon}
          color={COLORS.primary}
          isLoading={loadingKpis}
        />
      </SimpleGrid>

      {/* ── Row 2: Instructor vs Course bar + Radar ── */}
      <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={6} mb={6}>
        {/* Bar chart – Instructor vs Course */}
        <Card bg={bgColor} border="1px solid" borderColor="#304945">
          <CardHeader pb={2}>
            <Text fontSize="md" fontWeight="bold" color={titleColor}>Instructor vs course ratings</Text>
            <Text fontSize="xs" color={subTextColor}>Per course, end-of-term averages</Text>
            <HStack spacing={4} mt={2}>
              <LegendDot color={COLORS.primary}    label="Instructor avg" />
              <LegendDot color={COLORS.secondary}  label="Course avg" />
            </HStack>
          </CardHeader>
          <CardBody pt={0}>
            {loadingCharts ? (
              <SkeletonChart height="260px" />
            ) : courses.length === 0 ? (
              <Flex h="260px" align="center" justify="center">
                <Text color={subTextColor} fontSize="sm">No data for selected filters</Text>
              </Flex>
            ) : (
              <Box h="260px">
                <Bar data={courseBarData} options={courseBarOpts} />
              </Box>
            )}
          </CardBody>
        </Card>

        {/* Radar – Teaching effectiveness */}
        <Card bg={bgColor} border="1px solid" borderColor="#304945">
          <CardHeader pb={2}>
            <Text fontSize="md" fontWeight="bold" color={titleColor}>Teaching effectiveness</Text>
            <Text fontSize="xs" color={subTextColor}>Average survey scores across all courses (1–5)</Text>
          </CardHeader>
          <CardBody pt={0}>
            {loadingCharts ? (
              <SkeletonChart height="260px" />
            ) : radarChartData ? (
              <Box h="260px">
                <Radar data={radarChartData} options={radarOptions} />
              </Box>
            ) : (
              <Flex h="260px" align="center" justify="center">
                <Text color={subTextColor} fontSize="sm">No data for selected filters</Text>
              </Flex>
            )}
          </CardBody>
        </Card>
      </SimpleGrid>

      {/* ── Row 3: Learning outcomes + Dept participation ── */}
      <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={6} mb={6}>
        {/* Horizontal bar – Student learning outcomes */}
        <Card bg={bgColor} border="1px solid" borderColor="#304945">
          <CardHeader pb={2}>
            <Text fontSize="md" fontWeight="bold" color={titleColor}>Student learning outcomes</Text>
            <Text fontSize="xs" color={subTextColor}>Average scores across all courses (1–5)</Text>
            <HStack mt={2}>
              <LegendDot color={COLORS.secondary} label="Avg score" />
            </HStack>
          </CardHeader>
          <CardBody pt={0}>
            {loadingCharts ? (
              <SkeletonChart height="260px" />
            ) : learningBarData ? (
              <Box h="260px">
                <Bar data={learningBarData} options={learningOpts} />
              </Box>
            ) : (
              <Flex h="260px" align="center" justify="center">
                <Text color={subTextColor} fontSize="sm">No data for selected filters</Text>
              </Flex>
            )}
          </CardBody>
        </Card>

        {/* Grouped bar – Booked vs Responded per dept */}
        <Card bg={bgColor} border="1px solid" borderColor="#304945">
          <CardHeader pb={2}>
            <Text fontSize="md" fontWeight="bold" color={titleColor}>Booked vs responses by department</Text>
            <Text fontSize="xs" color={subTextColor}>Enrollment and survey participation</Text>
            <HStack spacing={4} mt={2}>
              <LegendDot color={COLORS.primary}  label="Booked" />
              <LegendDot color={COLORS.warning}  label="Responded" />
            </HStack>
          </CardHeader>
          <CardBody pt={0}>
            {loadingCharts ? (
              <SkeletonChart height="260px" />
            ) : deptData.length === 0 ? (
              <Flex h="260px" align="center" justify="center">
                <Text color={subTextColor} fontSize="sm">No data for selected term</Text>
              </Flex>
            ) : (
              <Box h="260px">
                <Bar data={deptBarData} options={deptBarOpts} />
              </Box>
            )}
          </CardBody>
        </Card>
      </SimpleGrid>

      {/* ── Course Detail Table ── */}
      <Card bg={bgColor} border="1px solid" borderColor="#304945">
        <CardHeader pb={2}>
          <Text fontSize="md" fontWeight="bold" color={titleColor}>Course detail</Text>
        </CardHeader>
        <CardBody pt={0}>
          {loadingCharts ? (
            <VStack align="stretch" spacing={2}>
              {[...Array(5)].map((_, i) => <Skeleton key={i} h="24px" borderRadius="md" />)}
            </VStack>
          ) : courses.length === 0 ? (
            <Text color={subTextColor} fontSize="sm">No data for selected filters</Text>
          ) : (
            <Box overflowX="auto">
              <Table size="sm" width="100%">
                <Thead>
                  <Tr>
                    <Th color={subTextColor} fontSize="10px">Course ID</Th>
                    <Th color={subTextColor} fontSize="10px">Instructor</Th>
                    <Th color={subTextColor} fontSize="10px">Department</Th>
                    <Th color={subTextColor} fontSize="10px" isNumeric>Instr. avg</Th>
                    <Th color={subTextColor} fontSize="10px" isNumeric>Course avg</Th>
                    <Th color={subTextColor} fontSize="10px" isNumeric>Responses</Th>
                    <Th color={subTextColor} fontSize="10px" isNumeric>Booked</Th>
                    <Th color={subTextColor} fontSize="10px" isNumeric>Credits</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {courses.map((c, i) => (
                    <Tr key={c.courseId + i} _hover={{ bg: rowHoverBg }}>
                      <Td fontWeight="700" fontSize="sm" fontFamily="mono" color={titleColor}>
                        {c.courseId}
                      </Td>
                      <Td fontSize="sm" color={textColor}>{c.instructor}</Td>
                      <Td fontSize="sm" color={textColor}>{c.department}</Td>
                      <Td isNumeric>
                        <Text
                          fontWeight="700"
                          fontSize="sm"
                          color={instrColor(c.instructorAvg)}
                        >
                          {c.instructorAvg != null ? c.instructorAvg.toFixed(2) : '—'}
                        </Text>
                      </Td>
                      <Td isNumeric fontSize="sm" color={textColor} fontWeight="600">
                        {c.courseAvg != null ? c.courseAvg.toFixed(2) : '—'}
                      </Td>
                      <Td isNumeric fontSize="sm" color={textColor}>{c.responses ?? '—'}</Td>
                      <Td isNumeric fontSize="sm" color={textColor}>{c.booked ?? '—'}</Td>
                      <Td isNumeric fontSize="sm" color={textColor}>{c.credits ?? '—'}</Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </Box>
          )}
        </CardBody>
      </Card>
    </Box>
  );
}

export default EndTermFeedbackAdminDashboard;
