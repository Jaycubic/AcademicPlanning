// src/pages/EndTermFeedbackAdminDashboard.jsx
// Admin-only analytics dashboard for end-term faculty feedback.
// Matches the design from the provided screenshots:
//   - KPI stat cards (courses offered, avg instructor rating, avg course rating, total responses, booked places)
//   - Instructor vs Course ratings bar chart (per course)
//   - Teaching effectiveness radar chart (per question)
//   - Student learning outcomes horizontal bar chart
//   - Booked vs Responded grouped bar chart (per department)
//   - Course detail table

import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import {
  Box,
  Flex,
  Text,
  VStack,
  HStack,
  SimpleGrid,
  Card,
  CardBody,
  CardHeader,
  Select,
  Skeleton,
  Spinner,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  useColorModeValue,
  useToast,
  Badge,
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
import { endTermFeedbackDashboardService } from '../services/endTermFeedbackDashboardService';
import { authService } from '../services/authService';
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

// ── Colour palette (dark theme matching screenshots) ──────────────────────────
const BLUE   = '#4a90d9';
const GREEN  = '#3db87a';
const ORANGE = '#e8960f';

// ── KPI Stat Card ─────────────────────────────────────────────────────────────
function StatCard({ label, value, sub, isLoading }) {
  const bg = useColorModeValue('gray.700', 'gray.750');
  const labelColor = useColorModeValue('gray.400', 'gray.400');
  const valColor   = useColorModeValue('white', 'white');
  const subColor   = useColorModeValue('gray.500', 'gray.500');

  return (
    <Box bg="gray.750" border="1px solid" borderColor="whiteAlpha.100" borderRadius="lg" p={5} minW="140px">
      <Text fontSize="10px" fontWeight="700" textTransform="uppercase" letterSpacing="wider" color="gray.400" mb={2}>
        {label}
      </Text>
      {isLoading ? (
        <Skeleton h="36px" w="80px" mt={1} />
      ) : (
        <>
          <Text fontSize="3xl" fontWeight="800" color="white" lineHeight="1">
            {value ?? '—'}
          </Text>
          {sub && (
            <Text fontSize="11px" color="gray.500" mt={1}>{sub}</Text>
          )}
        </>
      )}
    </Box>
  );
}

// ── Section wrapper ───────────────────────────────────────────────────────────
function Section({ title, sub, children }) {
  return (
    <Box bg="gray.800" border="1px solid" borderColor="whiteAlpha.100" borderRadius="xl" p={5} h="100%">
      <Text fontSize="md" fontWeight="700" color="white" mb={0}>{title}</Text>
      {sub && <Text fontSize="12px" color="gray.400" mb={4}>{sub}</Text>}
      {!sub && <Box mb={4} />}
      {children}
    </Box>
  );
}

// ── Instructor rating colour (green ≥ 4, yellow ≥ 3.5, red < 3.5) ────────────
function instrColor(val) {
  if (val == null) return 'gray.400';
  if (val >= 4.0) return 'green.300';
  if (val >= 3.5) return 'yellow.300';
  return 'red.400';
}

// ── Main Component ────────────────────────────────────────────────────────────
function EndTermFeedbackAdminDashboard() {
  const user = authService.getCurrentUser();
  // Guard: admin only
  if (user?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  const toast = useToast();

  // ── Filter state ────────────────────────────────────────────────────────────
  const [terms, setTerms] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedDept, setSelectedDept] = useState('All');

  // ── Data state ──────────────────────────────────────────────────────────────
  const [kpis, setKpis] = useState(null);
  const [courses, setCourses] = useState([]);
  const [questionData, setQuestionData] = useState(null);
  const [deptParticipation, setDeptParticipation] = useState([]);

  // ── Loading flags ───────────────────────────────────────────────────────────
  const [loadingTerms, setLoadingTerms] = useState(true);
  const [loadingDepts, setLoadingDepts] = useState(false);
  const [loadingKpis, setLoadingKpis] = useState(false);
  const [loadingCharts, setLoadingCharts] = useState(false);

  // ── Fetch terms on mount ────────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      setLoadingTerms(true);
      try {
        const termList = await endTermFeedbackDashboardService.getTerms();
        setTerms(termList);
        if (termList.length > 0) setSelectedTerm(termList[0]);
      } catch (err) {
        toast({ title: 'Error loading terms', description: err.message, status: 'error', duration: 3000 });
      } finally {
        setLoadingTerms(false);
      }
    })();
  }, []);

  // ── Fetch departments when term changes ─────────────────────────────────────
  useEffect(() => {
    if (!selectedTerm) return;
    (async () => {
      setLoadingDepts(true);
      setSelectedDept('All');
      try {
        const deptList = await endTermFeedbackDashboardService.getDepartments(selectedTerm);
        setDepartments(deptList);
      } catch (err) {
        console.error('Error loading departments', err);
      } finally {
        setLoadingDepts(false);
      }
    })();
  }, [selectedTerm]);

  // ── Fetch all dashboard data when term or dept changes ──────────────────────
  useEffect(() => {
    if (!selectedTerm) return;

    const fetchAll = async () => {
      setLoadingKpis(true);
      setLoadingCharts(true);
      try {
        const [kpiData, courseData, qData, deptData] = await Promise.all([
          endTermFeedbackDashboardService.getKpis(selectedTerm, selectedDept),
          endTermFeedbackDashboardService.getCourseRatings(selectedTerm, selectedDept),
          endTermFeedbackDashboardService.getQuestionAverages(selectedTerm, selectedDept),
          endTermFeedbackDashboardService.getDepartmentParticipation(selectedTerm),
        ]);
        setKpis(kpiData);
        setCourses(courseData?.courses ?? []);
        setQuestionData(qData);
        setDeptParticipation(deptData?.departments ?? []);
      } catch (err) {
        toast({ title: 'Error loading dashboard', description: err.message, status: 'error', duration: 3000 });
      } finally {
        setLoadingKpis(false);
        setLoadingCharts(false);
      }
    };

    fetchAll();
  }, [selectedTerm, selectedDept]);

  // ── Chart data builders ─────────────────────────────────────────────────────

  const courseBarData = {
    labels: courses.map(c => c.courseId),
    datasets: [
      {
        label: 'Instructor avg',
        data: courses.map(c => c.instructorAvg),
        backgroundColor: BLUE,
        borderRadius: 3,
        barPercentage: 0.5,
        categoryPercentage: 0.7,
      },
      {
        label: 'Course avg',
        data: courses.map(c => c.courseAvg),
        backgroundColor: GREEN,
        borderRadius: 3,
        barPercentage: 0.5,
        categoryPercentage: 0.7,
      },
    ],
  };

  const courseBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#1a202c',
        titleColor: '#e2e8f0',
        bodyColor: '#a0aec0',
        borderColor: '#2d3748',
        borderWidth: 1,
      },
    },
    scales: {
      x: {
        ticks: { color: '#a0aec0', font: { size: 10 } },
        grid: { color: 'rgba(255,255,255,0.05)' },
      },
      y: {
        min: 0,
        max: 5,
        ticks: { color: '#a0aec0', font: { size: 10 } },
        grid: { color: 'rgba(255,255,255,0.05)' },
      },
    },
  };

  const radarData = questionData ? {
    labels: questionData.radar.labels,
    datasets: [{
      label: 'Avg score',
      data: questionData.radar.data,
      backgroundColor: 'rgba(74,144,217,0.15)',
      borderColor: BLUE,
      pointBackgroundColor: BLUE,
      pointRadius: 4,
    }],
  } : null;

  const radarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#1a202c',
        titleColor: '#e2e8f0',
        bodyColor: '#a0aec0',
      },
    },
    scales: {
      r: {
        min: 0,
        max: 5,
        ticks: { color: '#718096', font: { size: 9 }, stepSize: 1 },
        grid: { color: 'rgba(255,255,255,0.1)' },
        pointLabels: { color: '#a0aec0', font: { size: 10 } },
        angleLines: { color: 'rgba(255,255,255,0.1)' },
      },
    },
  };

  // Horizontal bar for learning outcomes
  const learningBarData = questionData ? {
    labels: questionData.learning.labels,
    datasets: [{
      label: 'Avg score',
      data: questionData.learning.data,
      backgroundColor: GREEN,
      borderRadius: 3,
      barThickness: 14,
    }],
  } : null;

  const learningBarOptions = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#1a202c',
        titleColor: '#e2e8f0',
        bodyColor: '#a0aec0',
      },
    },
    scales: {
      x: {
        min: 0,
        max: 5,
        ticks: { color: '#a0aec0', font: { size: 10 } },
        grid: { color: 'rgba(255,255,255,0.05)' },
      },
      y: {
        ticks: { color: '#a0aec0', font: { size: 10 } },
        grid: { display: false },
      },
    },
  };

  // Dept booked vs responded
  const deptBarData = {
    labels: deptParticipation.map(d => {
      // Shorten long department names for the chart
      const map = {
        'Physical & Natural Sciences': 'Phys & Nat Sci',
        'Business': 'Business',
        'Humanities': 'Humanities',
        'Engineering': 'Engineering',
      };
      return map[d.name] || d.name.split(' ').slice(0, 3).join(' ');
    }),
    datasets: [
      {
        label: 'Booked',
        data: deptParticipation.map(d => d.booked),
        backgroundColor: BLUE,
        borderRadius: 3,
        barPercentage: 0.5,
        categoryPercentage: 0.7,
      },
      {
        label: 'Responded',
        data: deptParticipation.map(d => d.responded),
        backgroundColor: ORANGE,
        borderRadius: 3,
        barPercentage: 0.5,
        categoryPercentage: 0.7,
      },
    ],
  };

  const deptBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#1a202c',
        titleColor: '#e2e8f0',
        bodyColor: '#a0aec0',
      },
    },
    scales: {
      x: {
        ticks: { color: '#a0aec0', font: { size: 10 } },
        grid: { color: 'rgba(255,255,255,0.05)' },
      },
      y: {
        ticks: { color: '#a0aec0', font: { size: 10 } },
        grid: { color: 'rgba(255,255,255,0.05)' },
      },
    },
  };

  const isLoadingCharts = loadingCharts;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <Box
      minH="100vh"
      bg="gray.900"
      color="white"
      p={[3, 4, 6]}
      sx={{
        '&::-webkit-scrollbar': { width: '6px' },
        '&::-webkit-scrollbar-track': { bg: 'transparent' },
        '&::-webkit-scrollbar-thumb': { bg: 'whiteAlpha.200', borderRadius: '3px' },
      }}
    >
      {/* ── Filter row ── */}
      <Box mb={5} maxW="600px">
        <Text fontSize="11px" color="gray.400" mb={1} fontWeight="600" textTransform="uppercase" letterSpacing="wider">Term</Text>
        {loadingTerms ? (
          <Skeleton h="40px" borderRadius="md" mb={4} />
        ) : (
          <Select
            value={selectedTerm}
            onChange={e => setSelectedTerm(e.target.value)}
            bg="gray.800"
            borderColor="whiteAlpha.200"
            color="white"
            mb={4}
            size="md"
            _hover={{ borderColor: 'whiteAlpha.400' }}
            sx={{ option: { background: '#1a202c', color: 'white' } }}
          >
            {terms.map(t => <option key={t} value={t}>{t}</option>)}
          </Select>
        )}

        <Text fontSize="11px" color="gray.400" mb={1} fontWeight="600" textTransform="uppercase" letterSpacing="wider">Department</Text>
        {loadingDepts ? (
          <Skeleton h="40px" borderRadius="md" />
        ) : (
          <Select
            value={selectedDept}
            onChange={e => setSelectedDept(e.target.value)}
            bg="gray.800"
            borderColor="whiteAlpha.200"
            color="white"
            size="md"
            _hover={{ borderColor: 'whiteAlpha.400' }}
            sx={{ option: { background: '#1a202c', color: 'white' } }}
          >
            <option value="All">All Departments</option>
            {departments.map(d => <option key={d} value={d}>{d}</option>)}
          </Select>
        )}
      </Box>

      {/* ── KPI Cards ── */}
      <Flex gap={3} flexWrap="wrap" mb={5}>
        <StatCard label="Courses Offered"       value={kpis?.coursesOffered}  isLoading={loadingKpis} />
        <StatCard label="Avg Instructor Rating" value={kpis?.avgInstructor != null ? kpis.avgInstructor.toFixed(2) : null} sub="out of 5.00" isLoading={loadingKpis} />
        <StatCard label="Avg Course Rating"     value={kpis?.avgCourse != null ? kpis.avgCourse.toFixed(2) : null} sub="out of 5.00" isLoading={loadingKpis} />
        <StatCard label="Total Responses"       value={kpis?.totalResponses}  isLoading={loadingKpis} />
        <StatCard label="Booked Places"         value={kpis?.totalBooked}     isLoading={loadingKpis} />
      </Flex>

      {/* ── Row 2: Instructor vs Course rating bar chart + Radar ── */}
      <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={4} mb={4}>
        {/* Bar chart: Instructor vs Course */}
        <Section title="Instructor vs course ratings" sub="Per course, end-of-term averages">
          {/* Legend */}
          <HStack spacing={4} mb={3}>
            <HStack spacing={2}>
              <Box w="12px" h="12px" bg={BLUE} borderRadius="2px" />
              <Text fontSize="11px" color="gray.400">Instructor avg</Text>
            </HStack>
            <HStack spacing={2}>
              <Box w="12px" h="12px" bg={GREEN} borderRadius="2px" />
              <Text fontSize="11px" color="gray.400">Course avg</Text>
            </HStack>
          </HStack>
          {isLoadingCharts ? (
            <Skeleton h="260px" borderRadius="md" />
          ) : courses.length === 0 ? (
            <Flex h="260px" align="center" justify="center">
              <Text color="gray.500" fontSize="sm">No data for selected filters</Text>
            </Flex>
          ) : (
            <Box h="260px">
              <Bar data={courseBarData} options={courseBarOptions} />
            </Box>
          )}
        </Section>

        {/* Radar: Teaching effectiveness */}
        <Section title="Teaching effectiveness" sub="Average survey scores across all courses (1–5)">
          {isLoadingCharts ? (
            <Skeleton h="260px" borderRadius="md" />
          ) : radarData ? (
            <Box h="260px">
              <Radar data={radarData} options={radarOptions} />
            </Box>
          ) : (
            <Flex h="260px" align="center" justify="center">
              <Text color="gray.500" fontSize="sm">No data for selected filters</Text>
            </Flex>
          )}
        </Section>
      </SimpleGrid>

      {/* ── Row 3: Learning outcomes + Dept participation ── */}
      <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={4} mb={4}>
        {/* Horizontal bar: Student learning outcomes */}
        <Section title="Student learning outcomes" sub="Average scores across all courses (1–5)">
          <HStack spacing={2} mb={3}>
            <Box w="12px" h="12px" bg={GREEN} borderRadius="2px" />
            <Text fontSize="11px" color="gray.400">Avg score</Text>
          </HStack>
          {isLoadingCharts ? (
            <Skeleton h="240px" borderRadius="md" />
          ) : learningBarData ? (
            <Box h="240px">
              <Bar data={learningBarData} options={learningBarOptions} />
            </Box>
          ) : (
            <Flex h="240px" align="center" justify="center">
              <Text color="gray.500" fontSize="sm">No data for selected filters</Text>
            </Flex>
          )}
        </Section>

        {/* Bar chart: Booked vs Responded per dept */}
        <Section title="Booked vs responses by department" sub="Enrollment and survey participation">
          <HStack spacing={4} mb={3}>
            <HStack spacing={2}>
              <Box w="12px" h="12px" bg={BLUE} borderRadius="2px" />
              <Text fontSize="11px" color="gray.400">Booked</Text>
            </HStack>
            <HStack spacing={2}>
              <Box w="12px" h="12px" bg={ORANGE} borderRadius="2px" />
              <Text fontSize="11px" color="gray.400">Responded</Text>
            </HStack>
          </HStack>
          {isLoadingCharts ? (
            <Skeleton h="240px" borderRadius="md" />
          ) : deptParticipation.length === 0 ? (
            <Flex h="240px" align="center" justify="center">
              <Text color="gray.500" fontSize="sm">No data for selected term</Text>
            </Flex>
          ) : (
            <Box h="240px">
              <Bar data={deptBarData} options={deptBarOptions} />
            </Box>
          )}
        </Section>
      </SimpleGrid>

      {/* ── Row 4: Course Detail Table ── */}
      <Box bg="gray.800" border="1px solid" borderColor="whiteAlpha.100" borderRadius="xl" p={5} overflow="hidden">
        <Text fontSize="md" fontWeight="700" color="white" mb={4}>Course detail</Text>

        {isLoadingCharts ? (
          <VStack align="stretch" spacing={2}>
            {[...Array(5)].map((_, i) => <Skeleton key={i} h="24px" borderRadius="md" />)}
          </VStack>
        ) : courses.length === 0 ? (
          <Text color="gray.500" fontSize="sm">No data for selected filters</Text>
        ) : (
          <Box overflowX="auto">
            <Table size="sm" variant="unstyled">
              <Thead>
                <Tr borderBottom="1px solid" borderColor="whiteAlpha.100">
                  <Th color="gray.400" fontSize="11px" py={3} fontWeight="600">Course ID</Th>
                  <Th color="gray.400" fontSize="11px" py={3} fontWeight="600">Instructor</Th>
                  <Th color="gray.400" fontSize="11px" py={3} fontWeight="600">Department</Th>
                  <Th color="gray.400" fontSize="11px" py={3} fontWeight="600" isNumeric>Instr. avg</Th>
                  <Th color="gray.400" fontSize="11px" py={3} fontWeight="600" isNumeric>Course avg</Th>
                  <Th color="gray.400" fontSize="11px" py={3} fontWeight="600" isNumeric>Responses</Th>
                  <Th color="gray.400" fontSize="11px" py={3} fontWeight="600" isNumeric>Booked</Th>
                  <Th color="gray.400" fontSize="11px" py={3} fontWeight="600" isNumeric>Credits</Th>
                </Tr>
              </Thead>
              <Tbody>
                {courses.map((c, i) => (
                  <Tr
                    key={c.courseId + i}
                    borderBottom="1px solid"
                    borderColor="whiteAlpha.50"
                    _hover={{ bg: 'whiteAlpha.50' }}
                    transition="background 0.12s"
                  >
                    <Td py={3} fontWeight="700" color="white" fontFamily="mono" fontSize="13px">
                      {c.courseId}
                    </Td>
                    <Td py={3} color="gray.300" fontSize="12px">{c.instructor}</Td>
                    <Td py={3} color="gray.300" fontSize="12px">{c.department}</Td>
                    <Td py={3} isNumeric>
                      <Text
                        fontWeight="700"
                        fontSize="13px"
                        color={
                          c.instructorAvg == null ? 'gray.500'
                          : c.instructorAvg >= 4.0 ? 'green.300'
                          : c.instructorAvg >= 3.5 ? 'yellow.300'
                          : 'red.400'
                        }
                      >
                        {c.instructorAvg != null ? c.instructorAvg.toFixed(2) : '—'}
                      </Text>
                    </Td>
                    <Td py={3} color="gray.300" fontSize="13px" isNumeric fontWeight="600">
                      {c.courseAvg != null ? c.courseAvg.toFixed(2) : '—'}
                    </Td>
                    <Td py={3} color="gray.300" fontSize="13px" isNumeric>{c.responses ?? '—'}</Td>
                    <Td py={3} color="gray.300" fontSize="13px" isNumeric>{c.booked ?? '—'}</Td>
                    <Td py={3} color="gray.300" fontSize="13px" isNumeric>{c.credits ?? '—'}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </Box>
        )}
      </Box>
    </Box>
  );
}

export default EndTermFeedbackAdminDashboard;
