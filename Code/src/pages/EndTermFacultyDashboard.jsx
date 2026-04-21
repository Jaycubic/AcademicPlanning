// src/pages/EndTermFacultyDashboard.jsx
// Per-faculty end-term feedback dashboard.
// Faculty: filter panel lets them pick term + course offering to view their feedback.
// Admin: faculty selector first, then same filter panel.
// NO DATA is shown until at least one term AND one course offering are both selected.

import React, { useState, useEffect, useMemo } from 'react';
import {
  Box, Flex, Text, VStack, HStack, Badge, Avatar,
  Tabs, TabList, Tab, TabPanels, TabPanel,
  CircularProgress, CircularProgressLabel,
  Skeleton, Select, Input, InputGroup, InputLeftElement,
  Button, SimpleGrid, Tooltip, useColorModeValue,
  useBreakpointValue, useToast,
  Checkbox, Table, Thead, Tbody, Tr, Th, Td,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon, UserCircleIcon, FunnelIcon, XMarkIcon,
} from '@heroicons/react/24/outline';
import { authService } from '../services/authService';
import { endTermSemFacultyFeedbackService } from '../services/endTermSemFacultyFeedbackService';

// ─── Question labels (22 end-term questions) ─────────────────────────────────
const Q_LABELS = [
  'Helped students to interpret subject matter from diverse perspectives and/or using different analyses.',
  'Demonstrated the importance and significance of the subject matter.',
  "Provided in-time and meaningful feedback on students' academic performance.",
  'Stimulated students to intellectual effort beyond that required by most courses.',
  'Explained course material clearly and concisely.',
  'Introduced motivating/inspiring ideas about the subject.',
  'Engaged students with real-world examples such as research, case studies or real-life situations.',
  'Inspired students to set and achieve goals which challenged them.',
  'Gave projects, tests, or assignments that required original or creative thinking.',
  'Encouraged student-faculty interaction outside of class.',
  'The amount of coursework was much more than other courses.',
  'The difficulty of subject matter was much higher than other courses.',
  'In general, I put forth more academic effort than other students in this course.',
  'Overall, I rate this instructor as an excellent teacher.',
  'Overall, I rate this course as excellent.',
  'Learn to analyse and critically evaluate information, ideas, arguments, and points of view.',
  'Gain a basic understanding of the subject (e.g., factual knowledge, methods, principles, generalisations, theories).',
  'Develop oral and written communication skills.',
  'Learn to find, evaluate and use resources to explore a topic in depth.',
  'Learn to apply course material to solve problems and take decisions in real life situations.',
  'Develop creative capacities (inventing, designing, writing, performing in art, music, drama, etc.,).',
  'Develop specific skills, competencies, and points of view needed by professionals working in the field most closely related to this course.',
];

// Scale key for tooltip
const SCALE_KEY = {
  1: 'Strongly Disagree',
  2: 'Disagree',
  3: 'Neither Disagree nor Agree',
  4: 'Agree',
  5: 'Strongly Agree',
};

const SLOT_COLORS = { primary: 'blue', secondary: 'purple', third: 'teal', fourth: 'orange' };

// ─── Helpers ─────────────────────────────────────────────────────────────────
function detectSlot(row, name) {
  if (!name) return null;
  const n = name.toLowerCase().trim();
  if (row.primary_faculty_full_name?.toLowerCase().includes(n)) return 'primary';
  if (row.secondary_faculty_full_name?.toLowerCase().includes(n)) return 'secondary';
  if (row.third_faculty_full_name?.toLowerCase().includes(n)) return 'third';
  if (row.fourth_faculty_full_name?.toLowerCase().includes(n)) return 'fourth';
  return null;
}

function getSlotMetrics(row, slot) {
  const slotMap = {
    primary: {
      fullName: row.primary_faculty_full_name,
      instructorAvg: row.primary_endterm_instructor_average,
      courseAvg: row.primary_endterm_course_average,
      responseCount: row.primary_endterm_response_count,
      credits: row.primary_faculty_credits,
      weightedAvg: row.primary_instructor_weighted_average,
      slotLabel: 'Primary Faculty',
    },
    secondary: {
      fullName: row.secondary_faculty_full_name,
      instructorAvg: row.secondary_endterm_instructor_average,
      courseAvg: row.secondary_endterm_course_average,
      responseCount: row.secondary_endterm_response_count,
      credits: row.secondary_faculty_credits,
      weightedAvg: row.secondary_instructor_weighted_average,
      slotLabel: 'Secondary Faculty',
    },
    third: {
      fullName: row.third_faculty_full_name,
      instructorAvg: row.third_endterm_instructor_average,
      courseAvg: row.third_endterm_course_average,
      responseCount: row.third_endterm_response_count,
      credits: row.third_faculty_credits,
      weightedAvg: row.third_instructor_weighted_average,
      slotLabel: 'Third Faculty',
    },
    fourth: {
      fullName: row.fourth_faculty_full_name,
      instructorAvg: row.fourth_endterm_instructor_average,
      courseAvg: row.fourth_endterm_course_average,
      responseCount: row.fourth_endterm_response_count,
      credits: row.fourth_faculty_credits,
      weightedAvg: row.fourth_instructor_weighted_average,
      slotLabel: 'Fourth Faculty',
    },
  };
  return slotMap[slot] || null;
}

function fmt(val) {
  return val != null && !isNaN(Number(val)) ? Number(val).toFixed(2) : '—';
}

// Score badge + tooltip helper
function ScoreBadge({ score }) {
  const MAX = 5;
  if (score == null || isNaN(Number(score))) {
    return <Badge colorScheme="gray" fontSize="11px" px={2} py={0.5} borderRadius="full">N/A</Badge>;
  }
  const v = Number(score);
  const pct = Math.min((v / MAX) * 100, 100);
  const scheme = pct >= 75 ? 'green' : pct >= 55 ? 'yellow' : 'red';
  const rounded = Math.round(v);
  const keyLabel = SCALE_KEY[rounded] || '';

  return (
    <Tooltip
      label={`${v.toFixed(2)} / ${MAX}${keyLabel ? ` — ${rounded} = ${keyLabel}` : ''}`}
      hasArrow
      placement="top"
      bg="gray.700"
      color="white"
      fontSize="xs"
      borderRadius="md"
      px={3}
      py={2}
    >
      <Badge
        colorScheme={scheme}
        fontSize="11px"
        px={2}
        py={0.5}
        borderRadius="full"
        cursor="help"
        userSelect="none"
      >
        {v.toFixed(2)}
      </Badge>
    </Tooltip>
  );
}

// ─── Empty / Prompt State ─────────────────────────────────────────────────────
function EmptyState({ message, icon }) {
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  return (
    <Card bg={bgCard} border="1px solid" borderColor={borderColor} p={12} textAlign="center" borderRadius="xl">
      <VStack spacing={3}>
        {icon || <FunnelIcon style={{ width: 48, height: 48, color: '#9ca3af' }} />}
        <Text color={textMuted} fontSize="md">{message}</Text>
      </VStack>
    </Card>
  );
}

// ─── Filter Panel ─────────────────────────────────────────────────────────────
function FilterPanel({ terms, courseOfferings, selectedTerms, setSelectedTerms, selectedCourseOfferings, setSelectedCourseOfferings, isLoadingFilters }) {
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const gradBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const toggleTerm = t => setSelectedTerms(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);
  const toggleCourse = c => setSelectedCourseOfferings(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]);
  const clearAll = () => { setSelectedTerms([]); setSelectedCourseOfferings([]); };
  const hasAny = selectedTerms.length > 0 || selectedCourseOfferings.length > 0;

  return (
    <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" overflow="hidden" mb={4}>
      <Box bg={gradBg} px={5} py={3}>
        <HStack spacing={3} justify="space-between">
          <HStack spacing={2}>
            <FunnelIcon style={{ width: 16, height: 16, color: 'white' }} />
            <Text color="white" fontWeight="700" fontSize="sm">Filter Feedback</Text>
            <Badge colorScheme="whiteAlpha" fontSize="10px" px={2} py={0.5} borderRadius="full" bg="whiteAlpha.200" color="white">
              Select term + course offering to display data
            </Badge>
          </HStack>
          {hasAny && (
            <Button size="xs" variant="ghost" color="whiteAlpha.800" _hover={{ color: 'white' }} onClick={clearAll} leftIcon={<XMarkIcon style={{ width: 12, height: 12 }} />}>
              Clear all
            </Button>
          )}
        </HStack>
      </Box>

      <Flex p={5} gap={6} flexWrap="wrap" align="flex-start">
        {/* Term */}
        <Box flex="1" minW="180px">
          <Text fontSize="11px" fontWeight="700" textTransform="uppercase" letterSpacing="wider" color={textMuted} mb={3}>
            Term
          </Text>
          {isLoadingFilters ? (
            <VStack align="start" spacing={2}>{[...Array(3)].map((_, i) => <Skeleton key={i} h="18px" w="120px" />)}</VStack>
          ) : terms.length === 0 ? (
            <Text color={textMuted} fontSize="sm" fontStyle="italic">No terms available</Text>
          ) : (
            <VStack align="start" spacing={2} maxH="180px" overflowY="auto">
              {terms.map(t => (
                <Checkbox key={t} isChecked={selectedTerms.includes(t)} onChange={() => toggleTerm(t)} colorScheme="blue" size="sm">
                  <Text fontSize="sm">{t}</Text>
                </Checkbox>
              ))}
            </VStack>
          )}
        </Box>

        {/* Course Offering */}
        {selectedTerms.length > 0 && (
          <Box flex="3" minW="260px">
            <Text fontSize="11px" fontWeight="700" textTransform="uppercase" letterSpacing="wider" color={textMuted} mb={3}>
              Course Offering ID
            </Text>
            {isLoadingFilters ? (
              <VStack align="start" spacing={2}>{[...Array(5)].map((_, i) => <Skeleton key={i} h="18px" w="260px" />)}</VStack>
            ) : courseOfferings.length === 0 ? (
              <Text color={textMuted} fontSize="sm" fontStyle="italic">No course offerings available</Text>
            ) : (
              <SimpleGrid columns={[1, 2, 3]} spacing={1.5} maxH="180px" overflowY="auto">
                {courseOfferings.map(co => (
                  <Checkbox key={co} isChecked={selectedCourseOfferings.includes(co)} onChange={() => toggleCourse(co)} colorScheme="blue" size="sm">
                    <Text fontSize="12px" fontFamily="mono">{co}</Text>
                  </Checkbox>
                ))}
              </SimpleGrid>
            )}
          </Box>
        )}

        {/* Selection badges */}
        <Box flexShrink={0} alignSelf="flex-end">
          <VStack align="start" spacing={1.5}>
            {selectedTerms.length > 0 && (
              <Badge colorScheme="blue" fontSize="xs" px={2} py={1} borderRadius="full">
                ✓ {selectedTerms.length} term{selectedTerms.length !== 1 ? 's' : ''}
              </Badge>
            )}
            {selectedCourseOfferings.length > 0 && (
              <Badge colorScheme="green" fontSize="xs" px={2} py={1} borderRadius="full">
                ✓ {selectedCourseOfferings.length} course{selectedCourseOfferings.length !== 1 ? 's' : ''}
              </Badge>
            )}
          </VStack>
        </Box>
      </Flex>
    </Box>
  );
}

// ─── Faculty Summary Table ────────────────────────────────────────────────────
function FacultyTable({ rows, facultyName }) {
  const textColor = useColorModeValue('gray.700', 'gray.200');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const bgCard = useColorModeValue('white', 'gray.800');
  const hoverBg = useColorModeValue('gray.50', 'gray.750');
  const headBg = useColorModeValue('gray.50', 'gray.700');
  const gradBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  return (
    <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" overflow="hidden" mb={4}>
      <Box bg={gradBg} px={5} py={3}>
        <Text color="white" fontWeight="700" fontSize="sm">Faculty Feedback Summary</Text>
      </Box>
      <Box overflowX="auto">
        <Table size="sm">
          <Thead bg={headBg}>
            <Tr>
              <Th fontSize="10px" py={3} color="gray.500">Course Offering</Th>
              <Th fontSize="10px" py={3} color="gray.500">Term</Th>
              <Th fontSize="10px" py={3} color="gray.500">Role</Th>
              <Th fontSize="10px" py={3} color="gray.500">Full Name</Th>
              <Th fontSize="10px" py={3} color="gray.500" textAlign="center">Instructor Avg</Th>
              <Th fontSize="10px" py={3} color="gray.500" textAlign="center">Course Avg</Th>
              <Th fontSize="10px" py={3} color="gray.500" textAlign="center">Responses</Th>
              <Th fontSize="10px" py={3} color="gray.500" textAlign="center">Credits</Th>
            </Tr>
          </Thead>
          <Tbody>
            {rows.map((row, i) => {
              const slot = detectSlot(row, facultyName);
              const m = slot ? getSlotMetrics(row, slot) : null;
              if (!m) return null;
              return (
                <Tr key={row.id || i} _hover={{ bg: hoverBg }} transition="background 0.12s">
                  <Td py={2} fontSize="12px" fontFamily="mono" color={textColor} fontWeight="600">{row.course_offering}</Td>
                  <Td py={2} fontSize="12px" color={textColor}>{row.term}</Td>
                  <Td py={2}>
                    <Badge colorScheme={SLOT_COLORS[slot] || 'gray'} fontSize="10px" px={2} py={0.5}>{m.slotLabel}</Badge>
                  </Td>
                  <Td py={2} fontSize="12px" color={textColor}>{m.fullName || '—'}</Td>
                  <Td py={2} fontSize="12px" color={textColor} textAlign="center" fontWeight="700">{fmt(m.instructorAvg)}</Td>
                  <Td py={2} fontSize="12px" color={textColor} textAlign="center" fontWeight="700">{fmt(m.courseAvg)}</Td>
                  <Td py={2} fontSize="12px" color={textColor} textAlign="center">{m.responseCount ?? '—'}</Td>
                  <Td py={2} fontSize="12px" color={textColor} textAlign="center">{m.credits ?? '—'}</Td>
                </Tr>
              );
            })}
          </Tbody>
        </Table>
      </Box>
    </Box>
  );
}

// ─── Question Scores Table (Q1–Q15) ──────────────────────────────────────────
function QuestionScoresTable({ rows, questionRange = [0, 15], title = 'Question Scores' }) {
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const headBg = useColorModeValue('gray.50', 'gray.700');
  const hoverBg = useColorModeValue('blue.50', 'gray.700');
  const textColor = useColorModeValue('gray.700', 'gray.200');
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const gradBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const [search, setSearch] = useState('');
  const [scoreFilter, setScoreFilter] = useState('all'); // all | high | mid | low | na

  const [start, end] = questionRange;
  const qLabels = Q_LABELS.slice(start, end);

  // Build table data: one row per question
  const tableData = useMemo(() => {
    return qLabels.map((label, i) => {
      const qIdx = start + i;
      const key = `q${qIdx + 1}`;
      // Collect per-course scores
      const courseScores = rows.map(r => {
        const val = r[key];
        return { course: r.course_offering, score: (val != null && val !== '' && !isNaN(Number(val))) ? Number(val) : null };
      });
      const validScores = courseScores.map(c => c.score).filter(s => s != null);
      const avg = validScores.length > 0 ? validScores.reduce((a, b) => a + b, 0) / validScores.length : null;
      return { qNum: qIdx + 1, label, courseScores, avg };
    });
  }, [rows, start, end]);

  const filtered = useMemo(() => {
    return tableData.filter(row => {
      const matchSearch = search === '' || row.label.toLowerCase().includes(search.toLowerCase()) || `Q${row.qNum}`.toLowerCase().includes(search.toLowerCase());
      const matchScore = (() => {
        if (scoreFilter === 'all') return true;
        if (scoreFilter === 'na') return row.avg == null;
        if (row.avg == null) return false;
        const pct = (row.avg / 5) * 100;
        if (scoreFilter === 'high') return pct >= 75;
        if (scoreFilter === 'mid') return pct >= 55 && pct < 75;
        if (scoreFilter === 'low') return pct < 55;
        return true;
      })();
      return matchSearch && matchScore;
    });
  }, [tableData, search, scoreFilter]);

  // Column headers: Q# | Question | [course columns...] | Avg Score
  const courseHeaders = rows.map(r => r.course_offering);

  return (
    <Box>
      {/* Filters */}
      <Flex gap={3} mb={4} flexWrap="wrap" align="center">
        <InputGroup size="sm" maxW="260px">
          <InputLeftElement pointerEvents="none">
            <MagnifyingGlassIcon style={{ width: 13, height: 13, color: '#9ca3af' }} />
          </InputLeftElement>
          <Input
            placeholder="Search question…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            variant="filled"
            fontSize="12px"
            borderRadius="lg"
          />
        </InputGroup>
        <Select
          size="sm"
          maxW="170px"
          value={scoreFilter}
          onChange={e => setScoreFilter(e.target.value)}
          fontSize="12px"
          borderRadius="lg"
          variant="filled"
        >
          <option value="all">All Scores</option>
          <option value="high">High (≥ 75%)</option>
          <option value="mid">Mid (55–74%)</option>
          <option value="low">Low (&lt; 55%)</option>
          <option value="na">N/A Only</option>
        </Select>
        <Text fontSize="11px" color={textMuted} ml="auto">
          {filtered.length} of {tableData.length} questions
        </Text>
      </Flex>

      {/* Table */}
      <Box overflowX="auto">
        <Table size="sm" variant="simple">
          <Thead bg={headBg}>
            <Tr>
              <Th fontSize="10px" py={3} color="gray.500" whiteSpace="nowrap" w="40px">#</Th>
              <Th fontSize="10px" py={3} color="gray.500" minW="300px">Question</Th>
              {courseHeaders.map(co => (
                <Th key={co} fontSize="10px" py={3} color="gray.500" textAlign="center" whiteSpace="nowrap" minW="90px">
                  {co}
                </Th>
              ))}
              <Th fontSize="10px" py={3} color="gray.500" textAlign="center" whiteSpace="nowrap" minW="90px">
                Avg Score
              </Th>
            </Tr>
          </Thead>
          <Tbody>
            {filtered.length === 0 ? (
              <Tr>
                <Td colSpan={3 + courseHeaders.length} textAlign="center" py={8} color={textMuted} fontSize="sm" fontStyle="italic">
                  No questions match the current filters.
                </Td>
              </Tr>
            ) : (
              filtered.map(row => (
                <Tr key={row.qNum} _hover={{ bg: hoverBg }} transition="background 0.12s">
                  <Td py={2.5}>
                    <Badge colorScheme="blue" fontSize="10px" px={1.5} py={0.5} borderRadius="sm">
                      Q{row.qNum}
                    </Badge>
                  </Td>
                  <Td py={2.5} fontSize="12px" color={textColor} lineHeight="1.5">
                    {row.label}
                  </Td>
                  {row.courseScores.map((cs, i) => (
                    <Td key={i} py={2.5} textAlign="center">
                      <ScoreBadge score={cs.score} />
                    </Td>
                  ))}
                  <Td py={2.5} textAlign="center">
                    <ScoreBadge score={row.avg} />
                  </Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
      </Box>
    </Box>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
function EndTermFacultyDashboard() {
  const user = authService.getCurrentUser();
  const isAdmin = user?.role === 'admin';
  const toast = useToast();
  const isMobile = useBreakpointValue({ base: true, lg: false });

  const bgPage = useColorModeValue('gray.50', 'gray.900');
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const trackColor = useColorModeValue('gray.100', 'gray.700');
  const gradBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const headBg = useColorModeValue('gray.50', 'gray.700');
  const hoverBg = useColorModeValue('blue.50', 'gray.700');
  // Comment card colors (must be outside map)
  const commentCardBg = useColorModeValue('blue.50', 'gray.750');
  const commentTextColor = useColorModeValue('gray.700', 'gray.200');

  // Admin: faculty selector
  const [adminFacultyName, setAdminFacultyName] = useState('');
  const [facultyList, setFacultyList] = useState([]);
  const [adminSearch, setAdminSearch] = useState('');

  // Filters
  const [filterValues, setFilterValues] = useState({ terms: [], courseOfferings: [] });
  const [isLoadingFilters, setIsLoadingFilters] = useState(false);
  const [selectedTerms, setSelectedTerms] = useState([]);
  const [selectedCourseOfferings, setSelectedCourseOfferings] = useState([]);

  // Data
  const [allData, setAllData] = useState({ data: [], questions: [], facultyName: '' });
  const [isLoading, setIsLoading] = useState(false);

  // Load faculty list (admin only)
  useEffect(() => {
    if (!isAdmin) return;
    endTermSemFacultyFeedbackService.getFacultyList()
      .then(list => setFacultyList(list ?? []))
      .catch(err => console.error('faculty list error:', err));
  }, [isAdmin]);

  // Load filter values when faculty is resolved
  useEffect(() => {
    if (isAdmin && !adminFacultyName) {
      setFilterValues({ terms: [], courseOfferings: [] });
      setSelectedTerms([]);
      setSelectedCourseOfferings([]);
      return;
    }
    setIsLoadingFilters(true);
    setSelectedTerms([]);
    setSelectedCourseOfferings([]);
    endTermSemFacultyFeedbackService.getFilterValues(isAdmin ? adminFacultyName : '')
      .then(vals => setFilterValues(vals ?? { terms: [], courseOfferings: [] }))
      .catch(err => console.error('filter values error:', err))
      .finally(() => setIsLoadingFilters(false));
  }, [isAdmin, adminFacultyName]);

  // Derived: whether filters are complete enough to load data
  const hasFiltersComplete = isAdmin
    ? !!adminFacultyName && selectedTerms.length > 0 && selectedCourseOfferings.length > 0
    : selectedTerms.length > 0 && selectedCourseOfferings.length > 0;

  // Fetch data when filters are complete
  useEffect(() => {
    if (!hasFiltersComplete) {
      setAllData({ data: [], questions: [], facultyName: '' });
      return;
    }
    const load = async () => {
      setIsLoading(true);
      try {
        const filters = {
          terms: selectedTerms.join(','),
          course_offerings: selectedCourseOfferings.join(','),
        };
        const result = isAdmin
          ? await endTermSemFacultyFeedbackService.getAdminFeedback(adminFacultyName, filters)
          : await endTermSemFacultyFeedbackService.getMyFeedback(filters);
        setAllData(result ?? { data: [], questions: [], facultyName: '' });
      } catch (err) {
        toast({ title: 'Error loading feedback', description: err.message, status: 'error', duration: 4000, isClosable: true });
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [isAdmin, adminFacultyName, selectedTerms, selectedCourseOfferings]);

  // Derived values
  // De-duplicate by course_offering for the summary table and metrics
  const activeRows = useMemo(() => {
    const raw = allData.data ?? [];
    const seen = new Set();
    const unique = [];
    for (const r of raw) {
      if (!seen.has(r.course_offering)) {
        seen.add(r.course_offering);
        unique.push(r);
      }
    }
    return unique;
  }, [allData.data]);

  // ALL rows (not de-duplicated) for comments — to catch all comment entries
  const allRows = allData.data ?? [];

  const facultyName = allData.facultyName || (isAdmin ? adminFacultyName : user?.username || '');

  // Aggregate slot-specific metrics across all active rows
  const agg = useMemo(() => {
    let instrTotal = 0, courseTotal = 0, responseTotal = 0, count = 0, credits = null;
    let bookedTotal = 0, weightedTotal = 0, weightedCount = 0;
    for (const row of activeRows) {
      const slot = detectSlot(row, facultyName);
      const m = slot ? getSlotMetrics(row, slot) : null;
      if (!m) continue;
      if (m.instructorAvg != null) { instrTotal += Number(m.instructorAvg); count++; }
      if (m.courseAvg != null) courseTotal += Number(m.courseAvg);

      let bookedAdded = false;
      if (m.responseCount != null) {
        responseTotal += Number(m.responseCount);
        bookedTotal += Number(row.booked_places || 0);
        bookedAdded = true;
      }
      if (!bookedAdded && row.booked_places) {
        bookedTotal += Number(row.booked_places);
      }

      if (m.weightedAvg != null && !isNaN(Number(m.weightedAvg))) {
        weightedTotal += Number(m.weightedAvg);
        weightedCount++;
      }
      if (credits == null && m.credits != null) credits = m.credits;
    }
    return {
      avgInstructor: count > 0 ? (instrTotal / count) : null,
      avgCourse: count > 0 ? (courseTotal / count) : null,
      totalResponses: responseTotal,
      totalBooked: bookedTotal,
      weightedAvg: weightedCount > 0 ? (weightedTotal / weightedCount) : null,
      credits,
    };
  }, [activeRows, facultyName]);

  // Overall label (for header badge)
  const nonNullAvgScores = useMemo(() => {
    return Q_LABELS.slice(0, 15).map((_, i) => {
      const key = `q${i + 1}`;
      const vals = activeRows.map(r => Number(r[key])).filter(v => !isNaN(v) && v > 0);
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }).filter(s => s != null);
  }, [activeRows]);

  const overallScore = nonNullAvgScores.length > 0 ? nonNullAvgScores.reduce((a, b) => a + b, 0) / nonNullAvgScores.length : null;
  const overallPct = overallScore != null ? Math.min((overallScore / 5) * 100, 100) : 0;
  const overallStatus = overallPct >= 75 ? 'green' : overallPct >= 55 ? 'yellow' : 'red';
  const overallLabel = overallPct >= 75 ? 'Excellent' : overallPct >= 55 ? 'Good' : 'Needs Improvement';

  const filteredFacultyList = adminSearch
    ? facultyList.filter(n => n.toLowerCase().includes(adminSearch.toLowerCase()))
    : facultyList;

  const showFilters = !isAdmin || !!adminFacultyName;

  // Comments: collect from ALL rows (not de-duplicated)
  const commentsRows = allRows.filter(r => r.comments && r.comments.trim().length > 0);

  return (
    <Box minH="100vh" bg={bgPage} p={[3, 4, 6]}>
      {/* Admin faculty selector */}
      {isAdmin && (
        <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" p={4} mb={4}>
          <HStack spacing={4} flexWrap="wrap">
            <Text fontWeight="600" fontSize="sm" whiteSpace="nowrap" color={textMuted}>View End-Term Feedback for:</Text>
            <InputGroup size="sm" maxW="240px" flex="1">
              <InputLeftElement pointerEvents="none">
                <MagnifyingGlassIcon style={{ width: 13, height: 13, color: '#9ca3af' }} />
              </InputLeftElement>
              <Input
                placeholder="Search faculty name…"
                value={adminSearch}
                onChange={e => setAdminSearch(e.target.value)}
                variant="filled" fontSize="12px"
              />
            </InputGroup>
            <Select placeholder="Select faculty…" value={adminFacultyName} onChange={e => setAdminFacultyName(e.target.value)} maxW="380px" size="sm" flex="1">
              {filteredFacultyList.map(name => <option key={name} value={name}>{name}</option>)}
            </Select>
            {adminFacultyName && (
              <Button size="sm" variant="ghost" colorScheme="red" onClick={() => { setAdminFacultyName(''); setAdminSearch(''); }}>Clear</Button>
            )}
          </HStack>
        </Box>
      )}

      {/* Filter panel (shown once faculty is resolved / is non-admin) */}
      {showFilters && (
        <FilterPanel
          terms={filterValues.terms}
          courseOfferings={filterValues.courseOfferings}
          selectedTerms={selectedTerms}
          setSelectedTerms={setSelectedTerms}
          selectedCourseOfferings={selectedCourseOfferings}
          setSelectedCourseOfferings={setSelectedCourseOfferings}
          isLoadingFilters={isLoadingFilters}
        />
      )}

      {/* Prompt: select faculty (admin) */}
      {isAdmin && !adminFacultyName && (
        <EmptyState
          message="Select a faculty member above to begin."
          icon={<UserCircleIcon style={{ width: 48, height: 48, color: '#9ca3af' }} />}
        />
      )}

      {/* Prompt: select filters */}
      {showFilters && !hasFiltersComplete && !isLoading && (
        <EmptyState
          message={
            selectedTerms.length === 0
              ? 'Please select at least one term to continue.'
              : 'Please select at least one course offering ID to view feedback data.'
          }
        />
      )}

      {/* Loading state */}
      {isLoading && (
        <VStack spacing={4} align="stretch">
          <Skeleton h="90px" borderRadius="xl" />
          <SimpleGrid columns={[1, 2, 4]} spacing={3}>
            {[...Array(4)].map((_, i) => <Skeleton key={i} h="100px" borderRadius="lg" />)}
          </SimpleGrid>
          <Skeleton h="500px" borderRadius="xl" />
        </VStack>
      )}

      {/* No data after filter */}
      {!isLoading && hasFiltersComplete && activeRows.length === 0 && (
        <EmptyState message="No end-term feedback records found for the selected filters." />
      )}

      {/* ═══════════════ DATA DISPLAY ═══════════════ */}
      {!isLoading && hasFiltersComplete && activeRows.length > 0 && (
        <VStack align="stretch" spacing={4}>

          {/* Header card */}
          <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" px={5} py={4}>
            <Flex justify="space-between" align="flex-start" wrap="wrap" gap={3}>
              <HStack spacing={3}>
                <Avatar size="md" name={facultyName} bgGradient={gradBg} color="white" />
                <Box>
                  <Text fontSize="xl" fontWeight="700" lineHeight="1.2">{facultyName}</Text>
                  <HStack mt={1} spacing={2} flexWrap="wrap">
                    {selectedTerms.map(t => (
                      <Badge key={t} colorScheme="blue" fontSize="xs" px={2} py={0.5}>{t}</Badge>
                    ))}
                    <Badge colorScheme={overallStatus} fontSize="xs" px={2} py={0.5}>{overallLabel}</Badge>
                    <Badge colorScheme="gray" fontSize="xs" px={2} py={0.5}>{activeRows.length} record{activeRows.length !== 1 ? 's' : ''}</Badge>
                  </HStack>
                </Box>
              </HStack>
            </Flex>
          </Box>

          {/* Metric cards — 4 cards (Avg Question Score REMOVED) */}
          <SimpleGrid columns={{ base: 1, md: 2, xl: 4 }} spacing={3}>
            {/* Instructor Average */}
            <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
              <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>Instructor Average</Text>
              <HStack spacing={3} align="center">
                <CircularProgress
                  value={agg.avgInstructor != null ? Math.min((agg.avgInstructor / 5) * 100, 100) : 0}
                  color={agg.avgInstructor != null && agg.avgInstructor / 5 >= 0.75 ? 'green.400' : agg.avgInstructor != null && agg.avgInstructor / 5 >= 0.55 ? 'yellow.400' : 'red.400'}
                  trackColor={trackColor} size="60px" thickness="10px"
                >
                  <CircularProgressLabel fontSize="13px" fontWeight="700">
                    {agg.avgInstructor != null ? agg.avgInstructor.toFixed(2) : '—'}
                  </CircularProgressLabel>
                </CircularProgress>
                <Box>
                  <Text fontSize="22px" fontWeight="700" lineHeight="1">{fmt(agg.avgInstructor)}</Text>
                  <Text fontSize="11px" color={textMuted} mt={0.5}>out of 5.00</Text>
                </Box>
              </HStack>
            </Box>

            {/* Weighted Average */}
            <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
              <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>Weighted Average</Text>
              <HStack spacing={3} align="center">
                <CircularProgress
                  value={agg.weightedAvg != null ? Math.min((agg.weightedAvg / 5) * 100, 100) : 0}
                  color={agg.weightedAvg != null && agg.weightedAvg / 5 >= 0.75 ? 'green.400' : agg.weightedAvg != null && agg.weightedAvg / 5 >= 0.55 ? 'yellow.400' : 'red.400'}
                  trackColor={trackColor} size="60px" thickness="10px"
                >
                  <CircularProgressLabel fontSize="13px" fontWeight="700">
                    {agg.weightedAvg != null ? agg.weightedAvg.toFixed(2) : '—'}
                  </CircularProgressLabel>
                </CircularProgress>
                <Box>
                  <Text fontSize="22px" fontWeight="700" lineHeight="1">{fmt(agg.weightedAvg)}</Text>
                  <Text fontSize="11px" color={textMuted} mt={0.5}>out of 5.00</Text>
                </Box>
              </HStack>
            </Box>

            {/* Course Average */}
            <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
              <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>Course Average</Text>
              <HStack spacing={3} align="center">
                <CircularProgress
                  value={agg.avgCourse != null ? Math.min((agg.avgCourse / 5) * 100, 100) : 0}
                  color={agg.avgCourse != null && agg.avgCourse / 5 >= 0.75 ? 'green.400' : agg.avgCourse != null && agg.avgCourse / 5 >= 0.55 ? 'yellow.400' : 'red.400'}
                  trackColor={trackColor} size="60px" thickness="10px"
                >
                  <CircularProgressLabel fontSize="13px" fontWeight="700">
                    {agg.avgCourse != null ? agg.avgCourse.toFixed(2) : '—'}
                  </CircularProgressLabel>
                </CircularProgress>
                <Box>
                  <Text fontSize="22px" fontWeight="700" lineHeight="1">{fmt(agg.avgCourse)}</Text>
                  <Text fontSize="11px" color={textMuted} mt={0.5}>out of 5.00</Text>
                </Box>
              </HStack>
            </Box>

            {/* Response Count */}
            <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
              <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>Total Responses</Text>
              <Text fontSize="36px" fontWeight="700" lineHeight="1">{agg.totalResponses || '—'}</Text>
              <Text fontSize="11px" color={textMuted} mt={1}>
                {agg.totalResponses || 0} student response{(agg.totalResponses || 0) !== 1 ? 's' : ''} out of {agg.totalBooked || 0} booked
              </Text>
            </Box>
          </SimpleGrid>

          {/* Faculty summary table */}
          <FacultyTable rows={activeRows} facultyName={facultyName} />

          {/* Question Scores & Learning Outcomes Tabs */}
          <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" overflow="hidden">
            {/* Rating key banner */}
            <Box px={5} py={2} bg={headBg} borderBottom="1px solid" borderBottomColor={borderColor}>
              <HStack spacing={4} flexWrap="wrap">
                <Text fontSize="10px" color={textMuted} fontWeight="bold" whiteSpace="nowrap">
                  RATING KEY:
                </Text>
                {Object.entries(SCALE_KEY).map(([num, label]) => {
                  const pct = (Number(num) / 5) * 100;
                  const scheme = pct >= 75 ? 'green' : pct >= 55 ? 'yellow' : 'red';
                  return (
                    <HStack key={num} spacing={1}>
                      <Badge colorScheme={scheme} fontSize="9px" px={1.5} py={0.5} borderRadius="full">{num}</Badge>
                      <Text fontSize="10px" color={textMuted}>{label}</Text>
                    </HStack>
                  );
                })}
              </HStack>
            </Box>

            <Tabs colorScheme="blue" isLazy>
              <Box px={4} pt={4} borderBottom="1px solid" borderBottomColor={borderColor}>
                <TabList>
                  <Tab fontSize="sm">Question Scores (Q1–Q15)</Tab>
                  <Tab fontSize="sm">Learning Outcomes (Q16–Q22)</Tab>
                  <Tab fontSize="sm">Comments {commentsRows.length > 0 && <Badge ml={1} colorScheme="blue" borderRadius="full" fontSize="10px">{commentsRows.length}</Badge>}</Tab>
                </TabList>
              </Box>

              <TabPanels>
                {/* Q1–Q15 */}
                <TabPanel p={5}>
                  <QuestionScoresTable
                    rows={activeRows}
                    questionRange={[0, 15]}
                    title="Question Scores (Q1–Q15)"
                  />
                </TabPanel>

                {/* Q16–Q22 Learning Outcomes */}
                <TabPanel p={5}>
                  <QuestionScoresTable
                    rows={activeRows}
                    questionRange={[15, 22]}
                    title="Learning Outcomes (Q16–Q22)"
                  />
                </TabPanel>

                {/* Comments */}
                <TabPanel p={5}>
                  {commentsRows.length === 0 ? (
                    <Text fontSize="sm" color={textMuted} fontStyle="italic">No comments available for the selected filters.</Text>
                  ) : (
                    <VStack align="stretch" spacing={3}>
                      <Text fontSize="11px" color={textMuted} fontWeight="700" textTransform="uppercase" letterSpacing="wider">
                        {commentsRows.length} comment{commentsRows.length !== 1 ? 's' : ''} found
                      </Text>
                      {commentsRows.map((r, i) => (
                        <Box
                          key={`${r.id || i}-${r.course_offering}`}
                          p={4}
                          bg={commentCardBg}
                          borderRadius="lg"
                          borderLeft="4px solid"
                          borderLeftColor="blue.400"
                          position="relative"
                        >
                          <Text fontSize="sm" color={commentTextColor} lineHeight="1.7">
                            {r.comments}
                          </Text>
                          <HStack mt={2} spacing={3}>
                            <Badge colorScheme="blue" fontSize="10px" px={2} py={0.5} borderRadius="full" fontFamily="mono">
                              {r.course_offering}
                            </Badge>
                            {r.term && (
                              <Badge colorScheme="gray" fontSize="10px" px={2} py={0.5} borderRadius="full">
                                {r.term}
                              </Badge>
                            )}
                          </HStack>
                        </Box>
                      ))}
                    </VStack>
                  )}
                </TabPanel>
              </TabPanels>
            </Tabs>
          </Box>

        </VStack>
      )}
    </Box>
  );
}

export default EndTermFacultyDashboard;
