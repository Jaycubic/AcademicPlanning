// src/pages/VisitingFacultyMidTermFeedback.jsx
// Per-faculty mid-term feedback dashboard — AGGREGATED VIEW.
// Faculty: sidebar lists all their courses; clicking one filters the main panel.
// Default (no course selected) shows ALL courses aggregated together.
// Admin: pick a visiting faculty first, then the same aggregated dashboard.

import React, { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  Text,
  VStack,
  HStack,
  Badge,
  Avatar,
  Card,
  Tabs,
  TabList,
  Tab,
  TabPanels,
  TabPanel,
  CircularProgress,
  CircularProgressLabel,
  Skeleton,
  Select,
  Input,
  InputGroup,
  InputLeftElement,
  Button,
  SimpleGrid,
  Tooltip,
  useColorModeValue,
  useColorMode,
  useToast,
  useBreakpointValue,
} from '@chakra-ui/react';
import { MagnifyingGlassIcon, UserCircleIcon } from '@heroicons/react/24/outline';
import { authService } from '../../../services/authService';
import { visitingFacultyMidTermFeedbackService } from '../services/visitingFacultyMidTermFeedbackService';
import { formatMidTermQuestionText } from '../../../constants/midTermQuestions';

// ─── Constants ────────────────────────────────────────────────────────────────
const COMPLIANCE_KEYS = ['m1', 'm2', 'm3', 'm4', 'm5'];
const QUAL_KEYS = ['m6', 'm7', 'm8', 'm9'];

const QUAL_META = {
  m6: { label: 'KEEP', scheme: 'green' },
  m7: { label: 'STOP', scheme: 'red' },
  m8: { label: 'START', scheme: 'blue' },
  m9: { label: 'OTHER', scheme: 'gray' },
};

const DEPT_PALETTES = ['blue', 'purple', 'teal', 'orange', 'pink', 'cyan', 'green'];

// ─── Helpers ──────────────────────────────────────────────────────────────────
function courseCode(offeringId) {
  return offeringId?.split('-')[0] ?? offeringId ?? '—';
}
function courseSub(offeringId) {
  if (!offeringId) return '';
  return offeringId.split('-').slice(1, 3).join(' · ');
}

// Aggregate compliance stats across a set of rows.
// Returns array of 5: [{ yes, no, na, total }]
function buildComplianceStats(rows) {
  return COMPLIANCE_KEYS.map(key => {
    const yes = rows.filter(r => r[key]?.toLowerCase() === 'yes').length;
    const no = rows.filter(r => r[key]?.toLowerCase() === 'no').length;
    const na = rows.filter(r => r[key] && (r[key].toString().toLowerCase() === 'n/a' || r[key].toString().toLowerCase() === 'na')).length;
    const answeredTotal = yes + no + na;
    return { yes, no, na, total: answeredTotal };
  });
}

// Collect all non-empty qualitative answers per key, tagged with their course
function buildQualEntries(rows) {
  const result = {};
  QUAL_KEYS.forEach(key => {
    result[key] = rows
      .filter(r => r[key] && r[key].trim() !== '' && r[key].trim() !== '—')
      .map(r => ({
        course: courseCode(r.course_offering),
        dept: r.department_account_name,
        value: r[key],
      }));
  });
  return result;
}

// ─── Deduplicate rows by courseCode for sidebar display ───────────────────────
// Returns one representative row per unique course code.
function deduplicateByCourseCode(rows) {
  const seen = new Map();
  rows.forEach(row => {
    const code = courseCode(row.course_offering);
    if (!seen.has(code)) seen.set(code, row);
  });
  return [...seen.values()];
}

// ─── Sidebar: "All Courses" entry ────────────────────────────────────────────
function AllCoursesItem({ isSelected, totalCount, onClick, borderColor }) {
  const selectedBg = useColorModeValue('blue.50', 'blue.900');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');

  return (
    <Box
      px={4} py={3}
      cursor="pointer"
      bg={isSelected ? selectedBg : 'transparent'}
      borderLeft="3px solid"
      borderLeftColor={isSelected ? 'blue.500' : 'transparent'}
      borderBottom="1px solid"
      borderBottomColor={borderColor}
      _hover={{ bg: isSelected ? selectedBg : hoverBg }}
      onClick={onClick}
      transition="background 0.12s"
    >
      <Text fontSize="13px" fontWeight={isSelected ? '700' : '500'} color={isSelected ? 'blue.600' : undefined}>
        All Courses
      </Text>
      <Text fontSize="10px" color={textMuted} mt={0.5}>
        {totalCount} course{totalCount !== 1 ? 's' : ''} · aggregated view
      </Text>
    </Box>
  );
}

// ─── Sidebar: single course item ─────────────────────────────────────────────
// allDataRows: the full dataset so we can compute compliance across all
// duplicate records for the same courseCode.
function CourseItem({ row, isSelected, deptColor, allDataRows, onClick }) {
  const selectedBg = useColorModeValue('blue.50', 'blue.900');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');
  const borderColor = useColorModeValue('gray.100', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');

  // Compliance indicator aggregated across ALL rows sharing this courseCode
  const code = courseCode(row.course_offering);
  const codeRows = allDataRows.filter(r => courseCode(r.course_offering) === code);
  const totalYes = COMPLIANCE_KEYS.reduce(
    (sum, k) => sum + codeRows.filter(r => r[k]?.toLowerCase() === 'yes').length, 0
  );
  const totalPossible = codeRows.length * 5;
  const yesPct = totalPossible > 0 ? (totalYes / totalPossible) * 100 : 0;
  const dotColor = yesPct === 100 ? 'green.400' : yesPct >= 60 ? 'yellow.400' : 'red.400';

  return (
    <Box
      px={4} py={3}
      cursor="pointer"
      bg={isSelected ? selectedBg : 'transparent'}
      borderLeft="3px solid"
      borderLeftColor={isSelected ? 'blue.500' : 'transparent'}
      borderBottom="1px solid"
      borderBottomColor={borderColor}
      _hover={{ bg: isSelected ? selectedBg : hoverBg }}
      onClick={onClick}
      transition="background 0.12s"
    >
      <HStack justify="space-between">
        <Text fontSize="13px" fontWeight={isSelected ? '700' : '500'} color={isSelected ? 'blue.600' : undefined} noOfLines={1}>
          {code}
        </Text>
        <Tooltip label={`${Math.round(yesPct)}% compliance across ${codeRows.length} record${codeRows.length !== 1 ? 's' : ''}`} placement="right" hasArrow>
          <Box w="8px" h="8px" borderRadius="full" bg={dotColor} flexShrink={0} />
        </Tooltip>
      </HStack>
      <HStack mt={1} spacing={1}>
        <Badge colorScheme={deptColor} fontSize="10px" px={1.5} py={0.5} borderRadius="sm">
          {row.department_account_name ?? '—'}
        </Badge>
        {codeRows.length > 1 && (
          <Badge colorScheme="gray" fontSize="10px" px={1.5} py={0.5} borderRadius="sm">
            {codeRows.length} records
          </Badge>
        )}
      </HStack>
      <Text fontSize="10px" color={textMuted} mt={0.5} noOfLines={1}>
        {courseSub(row.course_offering)}
      </Text>
    </Box>
  );
}

// ─── Compliance aggregate row ────────────────────────────────────────────────
// Shows YES / NO / N/A counts + a proportional bar for one question.
function ComplianceAggRow({ questionText, stats, isLast }) {
  const borderColor = useColorModeValue('gray.100', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const trackBg = useColorModeValue('gray.100', 'gray.700');

  const { yes, no, na, total } = stats;
  const yesPct = total > 0 ? Math.round((yes / total) * 100) : 0;
  const noPct = total > 0 ? Math.round((no / total) * 100) : 0;
  const naPct = total > 0 ? Math.round((na / total) * 100) : 0;

  return (
    <Box
      px={5} py={4}
      borderBottom={isLast ? 'none' : '1px solid'}
      borderBottomColor={borderColor}
    >
      <Flex justify="space-between" align="flex-start" gap={4} mb={2}>
        <Text fontSize="sm" color={textMuted} flex={1} lineHeight="1.5">
          {questionText}
        </Text>
        <HStack spacing={2} flexShrink={0}>
          {yes > 0 && (
            <Badge colorScheme="green" fontSize="11px" px={2} py={0.5} borderRadius="full">
              ✓ {yes} Yes
            </Badge>
          )}
          {no > 0 && (
            <Badge colorScheme="red" fontSize="11px" px={2} py={0.5} borderRadius="full">
              ✗ {no} No
            </Badge>
          )}
          {na > 0 && (
            <Badge colorScheme="gray" fontSize="11px" px={2} py={0.5} borderRadius="full">
              — {na} N/A
            </Badge>
          )}
        </HStack>
      </Flex>

      {/* Proportional bar */}
      <Box h="6px" borderRadius="full" bg={trackBg} overflow="hidden">
        <Flex h="100%">
          {yesPct > 0 && <Box w={`${yesPct}%`} bg="green.400" transition="width 0.3s" />}
          {noPct > 0 && <Box w={`${noPct}%`} bg="red.400" transition="width 0.3s" />}
          {naPct > 0 && <Box w={`${naPct}%`} bg={trackBg} transition="width 0.3s" />}
        </Flex>
      </Box>

      {total > 1 && (
        <Text fontSize="10px" color={textMuted} mt={1}>
          {yesPct}% yes across {total} course{total !== 1 ? 's' : ''}
        </Text>
      )}
    </Box>
  );
}

// ─── Qualitative aggregated section ──────────────────────────────────────────
// Shows all non-empty responses for one QUAL key, each tagged with course.
function AggQualSection({ metaKey, questionText, entries, colorMode }) {
  const meta = QUAL_META[metaKey];

  const bgMap = { green: { light: 'green.50', dark: 'green.900' }, red: { light: 'red.50', dark: 'red.900' }, blue: { light: 'blue.50', dark: 'blue.900' }, gray: { light: 'gray.50', dark: 'gray.750' } };
  const borderMap = { green: 'green.400', red: 'red.400', blue: 'blue.400', gray: 'gray.300' };
  const textMap = { green: { light: 'green.800', dark: 'green.100' }, red: { light: 'red.800', dark: 'red.100' }, blue: { light: 'blue.800', dark: 'blue.100' }, gray: { light: 'gray.700', dark: 'gray.200' } };

  const mode = colorMode === 'dark' ? 'dark' : 'light';
  const bg = bgMap[meta.scheme][mode];
  const border = borderMap[meta.scheme];
  const txtClr = textMap[meta.scheme][mode];

  return (
    <Box>
      {entries.length === 0 ? (
        <Box bg={bg} borderRadius="md" px={4} py={3}>
          <Text fontSize="sm" color={txtClr} opacity={0.6} fontStyle="italic">No responses provided.</Text>
        </Box>
      ) : (
        <VStack align="stretch" spacing={2}>
          {entries.map((entry, idx) => (
            <Box key={idx} bg={bg} borderLeft="3px solid" borderLeftColor={border} borderRadius="md" p={3}>
              <HStack mb={1} spacing={2}>
                <Badge
                  colorScheme={meta.scheme}
                  variant="outline"
                  fontSize="10px"
                  px={1.5}
                  py={0.5}
                  borderRadius="sm"
                >
                  {entry.course}
                </Badge>
                {entry.dept && (
                  <Text fontSize="10px" color={txtClr} opacity={0.6}>{entry.dept}</Text>
                )}
              </HStack>
              <Text fontSize="sm" color={txtClr} whiteSpace="pre-wrap" lineHeight="1.6">
                {entry.value}
              </Text>
            </Box>
          ))}
        </VStack>
      )}
    </Box>
  );
}

// ─── Qualitative inner tabs panel ─────────────────────────────────────────────
// Replaces the previous scrollable VStack with tabbed KEEP / STOP / START / OTHER.
function QualTabsPanel({ qualEntries, qualQs, colorMode }) {
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');

  // Map each QUAL_KEY to its question text by index
  const qualQMap = {};
  QUAL_KEYS.forEach((key, idx) => {
    qualQMap[key] = qualQs[idx]?.question_text;
  });

  return (
    <Tabs colorScheme="blue" isLazy variant="soft-rounded" size="sm">
      <Box px={5} pt={4} pb={3} borderBottom="1px solid" borderBottomColor={borderColor}>
        <TabList gap={2} flexWrap="wrap">
          {QUAL_KEYS.map(key => {
            const meta = QUAL_META[key];
            const count = qualEntries[key]?.length ?? 0;
            return (
              <Tab
                key={key}
                fontSize="12px"
                fontWeight="600"
                px={3}
                py={1.5}
                _selected={{
                  bg: `${meta.scheme}.100`,
                  color: `${meta.scheme}.700`,
                }}
              >
                {meta.label}
                <Badge
                  ml={1.5}
                  colorScheme={meta.scheme}
                  fontSize="10px"
                  borderRadius="full"
                  px={1.5}
                  variant="solid"
                >
                  {count}
                </Badge>
              </Tab>
            );
          })}
        </TabList>
      </Box>

      <TabPanels>
        {QUAL_KEYS.map((key, idx) => {
          const meta = QUAL_META[key];
          const questionText = qualQMap[key];
          return (
            <TabPanel key={key} px={5} py={4}>
              {/* Question label */}
              {questionText && (
                <HStack mb={4} spacing={3} align="center">
                  <Box w="3px" h="20px" bg={`${meta.scheme}.400`} borderRadius="full" />
                  <Text fontSize="12px" fontWeight="700" color={`${meta.scheme}.400`} textTransform="uppercase" letterSpacing="wider">
                    {meta.label}
                  </Text>
                  <Text fontSize="11px" color={textMuted} fontStyle="italic" noOfLines={2} flex={1}>
                    — {questionText}
                  </Text>
                </HStack>
              )}
              <AggQualSection
                metaKey={key}
                questionText={undefined}
                entries={qualEntries[key] ?? []}
                colorMode={colorMode}
              />
            </TabPanel>
          );
        })}
      </TabPanels>
    </Tabs>
  );
}

// ─── Empty state ─────────────────────────────────────────────────────────────
function EmptyState({ message }) {
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  return (
    <Card bg={bgCard} border="1px solid" borderColor={borderColor} p={12} textAlign="center">
      <VStack spacing={3}>
        <UserCircleIcon style={{ width: 48, height: 48, color: '#9ca3af' }} />
        <Text color={textMuted} fontSize="md">{message}</Text>
      </VStack>
    </Card>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
function VisitingFacultyMidTermFeedback() {
  const user = authService.getCurrentUser();
  const isAdmin = user?.role === 'admin';
  const toast = useToast();
  const { colorMode } = useColorMode();
  const isMobile = useBreakpointValue({ base: true, lg: false });

  // ── Colour tokens ─────────────────────────────────────────────────────────
  const bgPage = useColorModeValue('gray.50', 'gray.900');
  const bgCard = useColorModeValue('white', 'gray.800');
  const bgSidebar = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const sidebarHdr = useColorModeValue('blue.600', 'blue.900');
  const trackColor = useColorModeValue('gray.100', 'gray.700');

  // ── State ─────────────────────────────────────────────────────────────────
  const [allData, setAllData] = useState({ data: [], questions: [], facultyName: '' });
  const [isLoading, setIsLoading] = useState(true);
  // selectedCourseCode: null = All Courses, otherwise the deduplicated courseCode e.g. "CSIT244"
  const [selectedCourseCode, setSelectedCourseCode] = useState(null);
  const [adminFacultyName, setAdminFacultyName] = useState('');
  const [facultyList, setFacultyList] = useState([]);
  const [courseSearch, setCourseSearch] = useState('');

  // ── Load admin faculty list ───────────────────────────────────────────────
  useEffect(() => {
    if (!isAdmin) return;
    visitingFacultyMidTermFeedbackService
      .getVisitingFacultyList()
      .then(list => setFacultyList(list ?? []))
      .catch(err => console.error('faculty list error:', err));
  }, [isAdmin]);

  // ── Load feedback data ────────────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      if (isAdmin && !adminFacultyName) {
        setAllData({ data: [], questions: [], facultyName: '' });
        setSelectedCourseCode(null);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setSelectedCourseCode(null); // reset to "All Courses" on faculty change
      try {
        const result = isAdmin
          ? await visitingFacultyMidTermFeedbackService.getAdminFeedback(adminFacultyName)
          : await visitingFacultyMidTermFeedbackService.getMyFeedback();

        setAllData(result ?? { data: [], questions: [], facultyName: '' });
      } catch (err) {
        toast({ title: 'Error loading feedback', description: err.message, status: 'error', duration: 4000, isClosable: true });
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [isAdmin, adminFacultyName, toast]);

  // ── Derived values ────────────────────────────────────────────────────────
  const questions = allData.questions ?? [];
  const complianceQs = questions.slice(0, 5);
  const qualQs = questions.slice(5, 9);

  // dept → color map
  const deptColorMap = {};
  let deptIdx = 0;
  (allData.data ?? []).forEach(row => {
    const dept = row.department_account_name;
    if (dept && !deptColorMap[dept]) {
      deptColorMap[dept] = DEPT_PALETTES[deptIdx++ % DEPT_PALETTES.length];
    }
  });

  // Deduplicated unique courses for the sidebar (one entry per unique courseCode)
  const uniqueCourses = deduplicateByCourseCode(allData.data ?? []);

  // Unique courses filtered by search query
  const filteredCourses = uniqueCourses.filter(row =>
    !courseSearch ||
    courseCode(row.course_offering)?.toLowerCase().includes(courseSearch.toLowerCase()) ||
    row.department_account_name?.toLowerCase().includes(courseSearch.toLowerCase())
  );

  // activeRows: all rows matching the selected courseCode, or ALL rows when null
  const activeRows = (() => {
    const rawFiltered = selectedCourseCode
      ? (allData.data ?? []).filter(r => courseCode(r.course_offering) === selectedCourseCode)
      : (allData.data ?? []);
      
    const seen = new Set();
    const unique = [];
    for (const r of rawFiltered) {
      if (!seen.has(r.course_offering)) {
        seen.add(r.course_offering);
        unique.push(r);
      }
    }
    return unique;
  })();

  // Aggregate compliance stats across activeRows
  const complianceStats = buildComplianceStats(activeRows);

  // Aggregate qualitative entries across activeRows
  const qualEntries = buildQualEntries(activeRows);

  // Overall yes rate across all 5 questions × activeRows
  const totalYes = complianceStats.reduce((s, st) => s + st.yes, 0);
  const totalPossible = activeRows.length * 5;
  const overallYesRate = totalPossible > 0 ? Math.round((totalYes / totalPossible) * 100) : 0;
  const overallStatus = overallYesRate === 100 ? 'green' : overallYesRate >= 60 ? 'yellow' : 'red';
  const overallLabel = overallYesRate === 100 ? 'All Clear' : overallYesRate >= 60 ? 'Needs Attention' : 'Action Required';

  const displayName = allData.facultyName || (isAdmin ? adminFacultyName : 'My Feedback');

  // Header title for main panel — use deduplicated count for "All Courses"
  const panelTitle = selectedCourseCode
    ? selectedCourseCode
    : `All Courses (${uniqueCourses.length})`;

  // Representative row for selected course (first match)
  const selectedRow = selectedCourseCode
    ? (allData.data ?? []).find(r => courseCode(r.course_offering) === selectedCourseCode)
    : null;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Box minH="100vh" bg={bgPage} p={[3, 4, 6]}>

      {/* ── Admin faculty selector ── */}
      {isAdmin && (
        <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" p={4} mb={4}>
          <HStack spacing={4} flexWrap="wrap">
            <Text fontWeight="600" fontSize="sm" whiteSpace="nowrap" color={textMuted}>
              View faculty:
            </Text>
            <Select
              placeholder="Select a visiting faculty…"
              value={adminFacultyName}
              onChange={e => setAdminFacultyName(e.target.value)}
              maxW="380px"
              size="sm"
              flex="1"
            >
              {facultyList.map(name => (
                <option key={name} value={name}>{name}</option>
              ))}
            </Select>
            {adminFacultyName && (
              <Button size="sm" variant="ghost" colorScheme="red" onClick={() => setAdminFacultyName('')}>
                Clear
              </Button>
            )}
          </HStack>
        </Box>
      )}

      {/* ── Loading skeleton ── */}
      {isLoading ? (
        <Flex gap={4} direction={isMobile ? 'column' : 'row'}>
          <Skeleton w={isMobile ? '100%' : '240px'} h="500px" borderRadius="xl" flexShrink={0} />
          <VStack flex={1} spacing={4} align="stretch">
            <Skeleton h="90px" borderRadius="xl" />
            <Skeleton h="120px" borderRadius="xl" />
            <Skeleton h="400px" borderRadius="xl" />
          </VStack>
        </Flex>
      ) : allData.data.length === 0 ? (
        <EmptyState
          message={
            isAdmin && !adminFacultyName
              ? 'Select a faculty member above to view their feedback.'
              : 'No mid-term feedback records found for this faculty.'
          }
        />
      ) : (
        <Flex gap={4} align="flex-start" direction={isMobile ? 'column' : 'row'}>

          {/* ════════════ Sidebar ════════════ */}
          <Box
            w={isMobile ? '100%' : '240px'}
            flexShrink={0}
            bg={bgSidebar}
            border="1px solid"
            borderColor={borderColor}
            borderRadius="xl"
            overflow="hidden"
          >
            {/* Faculty header */}
            <Box px={4} py={3} bg={sidebarHdr}>
              <HStack spacing={3}>
                <Avatar size="sm" name={displayName} bg="blue.400" color="white" />
                <Box minW={0}>
                  <Text fontSize="13px" fontWeight="600" color="white" noOfLines={1}>
                    {displayName}
                  </Text>
                  <Text fontSize="11px" color="blue.200">
                    {uniqueCourses.length} course{uniqueCourses.length !== 1 ? 's' : ''}
                  </Text>
                </Box>
              </HStack>
            </Box>

            {/* Course search */}
            <Box px={3} py={2} borderBottom="1px solid" borderBottomColor={borderColor}>
              <InputGroup size="sm">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon style={{ width: 13, height: 13, color: '#9ca3af' }} />
                </InputLeftElement>
                <Input
                  placeholder="Search courses…"
                  value={courseSearch}
                  onChange={e => setCourseSearch(e.target.value)}
                  variant="filled"
                  fontSize="12px"
                />
              </InputGroup>
            </Box>

            {/* All Courses entry — always show, not filtered by search */}
            <AllCoursesItem
              isSelected={selectedCourseCode === null}
              totalCount={uniqueCourses.length}
              onClick={() => setSelectedCourseCode(null)}
              borderColor={borderColor}
            />

            {/* Per-course list — deduplicated */}
            <Box maxH={isMobile ? '200px' : 'calc(100vh - 370px)'} overflowY="auto">
              {filteredCourses.length === 0 ? (
                <Text fontSize="12px" color={textMuted} p={4} textAlign="center">
                  No courses match "{courseSearch}"
                </Text>
              ) : (
                filteredCourses.map(row => {
                  const code = courseCode(row.course_offering);
                  return (
                    <CourseItem
                      key={code}
                      row={row}
                      isSelected={code === selectedCourseCode}
                      deptColor={deptColorMap[row.department_account_name] ?? 'gray'}
                      allDataRows={allData.data ?? []}
                      onClick={() => setSelectedCourseCode(code)}
                    />
                  );
                })
              )}
            </Box>
          </Box>

          {/* ════════════ Main content ════════════ */}
          <Box flex={1} minW={0}>
            <VStack align="stretch" spacing={4}>

              {/* Header card */}
              <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" px={5} py={4}>
                <Flex justify="space-between" align="flex-start" wrap="wrap" gap={3}>
                  <Box>
                    <Text fontSize="xl" fontWeight="700" lineHeight="1.3">
                      {panelTitle}
                    </Text>
                    <HStack mt={2} spacing={2} flexWrap="wrap">
                      {selectedCourseCode && selectedRow && (
                        <Badge
                          colorScheme={deptColorMap[selectedRow.department_account_name] ?? 'gray'}
                          fontSize="xs" px={2} py={0.5}
                        >
                          {selectedRow.department_account_name ?? 'Unknown Dept'}
                        </Badge>
                      )}
                      {!selectedCourseCode && (
                        <>
                          {[...new Set((allData.data ?? []).map(r => r.department_account_name).filter(Boolean))].map(dept => (
                            <Badge key={dept} colorScheme={deptColorMap[dept] ?? 'gray'} fontSize="xs" px={2} py={0.5}>
                              {dept}
                            </Badge>
                          ))}
                        </>
                      )}
                      <Badge colorScheme={overallStatus} fontSize="xs" px={2} py={0.5}>
                        {overallLabel}
                      </Badge>
                    </HStack>
                  </Box>
                  {selectedCourseCode && selectedRow?.course_feedback_name && (
                    <Badge colorScheme="purple" variant="subtle" px={3} py={1} fontSize="xs">
                      {selectedRow.course_feedback_name}
                    </Badge>
                  )}
                </Flex>
              </Box>

              {/* Metric cards */}
              <SimpleGrid columns={[1, 1, 3]} spacing={3}>

                {/* Overall compliance rate */}
                <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
                  <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>
                    Overall compliance rate
                  </Text>
                  <HStack spacing={4} align="center">
                    <CircularProgress
                      value={overallYesRate}
                      color={overallYesRate === 100 ? 'green.400' : overallYesRate >= 60 ? 'yellow.400' : 'red.400'}
                      trackColor={trackColor}
                      size="60px"
                      thickness="10px"
                    >
                      <CircularProgressLabel fontSize="13px" fontWeight="700">
                        {overallYesRate}%
                      </CircularProgressLabel>
                    </CircularProgress>
                    <Box>
                      <Text fontSize="22px" fontWeight="700" lineHeight="1">{totalYes} / {totalPossible}</Text>
                      <Text fontSize="11px" color={textMuted} mt={0.5}>
                        yes across {activeRows.length} record{activeRows.length !== 1 ? 's' : ''}
                      </Text>
                    </Box>
                  </HStack>
                </Box>

                {/* Status */}
                <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
                  <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>
                    Status
                  </Text>
                  <Badge
                    colorScheme={overallStatus}
                    fontSize="md"
                    px={4} py={2}
                    borderRadius="lg"
                    display="inline-block"
                  >
                    {overallLabel}
                  </Badge>
                  <Text fontSize="11px" color={textMuted} mt={2}>
                    {totalPossible - totalYes === 0
                      ? 'All compliance checks passed.'
                      : `${totalPossible - totalYes} check${totalPossible - totalYes !== 1 ? 's' : ''} need attention across all courses.`}
                  </Text>
                </Box>

                {/* Student responses count */}
                <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
                  <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>
                    Student responses
                  </Text>
                  <VStack align="start" spacing={1}>
                    {QUAL_KEYS.map(key => {
                      const count = qualEntries[key]?.length ?? 0;
                      return (
                        <HStack key={key} spacing={2}>
                          <Badge colorScheme={QUAL_META[key].scheme} fontSize="10px" w="40px" textAlign="center">
                            {QUAL_META[key].label}
                          </Badge>
                          <Text fontSize="12px" fontWeight="600">{count}</Text>
                          <Text fontSize="11px" color={textMuted}>response{count !== 1 ? 's' : ''}</Text>
                        </HStack>
                      );
                    })}
                  </VStack>
                </Box>

              </SimpleGrid>

              {/* Tabs */}
              <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" overflow="hidden">
                <Tabs colorScheme="blue" isLazy>
                  <TabList px={4} borderBottomColor={borderColor}>
                    <Tab fontSize="sm">Compliance checks</Tab>
                    <Tab fontSize="sm">Student responses</Tab>
                  </TabList>

                  <TabPanels>

                    {/* ── Compliance tab ── */}
                    <TabPanel p={0}>
                      {complianceQs.length === 0 ? (
                        <Text fontSize="sm" color={textMuted} p={5}>No compliance questions found.</Text>
                      ) : (
                        <VStack align="stretch" spacing={0}>
                          {complianceQs.map((q, idx) => (
                            <ComplianceAggRow
                              key={q.id ?? `m${idx + 1}`}
                              questionText={formatMidTermQuestionText(q.question_order, q.question_text)}
                              stats={complianceStats[idx]}
                              isLast={idx === complianceQs.length - 1}
                            />
                          ))}
                        </VStack>
                      )}
                    </TabPanel>

                    {/* ── Qualitative tab — now with inner KEEP/STOP/START/OTHER tabs ── */}
                    <TabPanel p={0}>
                      <QualTabsPanel
                        qualEntries={qualEntries}
                        qualQs={qualQs}
                        colorMode={colorMode}
                      />
                    </TabPanel>

                  </TabPanels>
                </Tabs>
              </Box>

            </VStack>
          </Box>

        </Flex>
      )}
    </Box>
  );
}

export default VisitingFacultyMidTermFeedback;