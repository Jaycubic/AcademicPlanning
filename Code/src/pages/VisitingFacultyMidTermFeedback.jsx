// src/pages/VisitingFacultyMidTermFeedback.jsx
// Per-faculty mid-term feedback dashboard.
// Faculty: see their own courses in a sidebar, click one to view compliance + qualitative feedback.
// Admin: pick a visiting faculty first, then see the same dashboard for that person.

import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Flex,
  Text,
  VStack,
  HStack,
  Stack,
  Badge,
  Avatar,
  Card,
  CardBody,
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
  Divider,
  SimpleGrid,
  useColorModeValue,
  useColorMode,
  useToast,
  useBreakpointValue,
} from '@chakra-ui/react';
import { MagnifyingGlassIcon, UserCircleIcon } from '@heroicons/react/24/outline';
import { authService } from '../services/authService';
import { visitingFacultyMidTermFeedbackService } from '../services/visitingFacultyMidTermFeedbackService';

// ─── Constants ────────────────────────────────────────────────────────────────
const COMPLIANCE_KEYS = ['m1', 'm2', 'm3', 'm4', 'm5'];
const QUAL_KEYS = ['m6', 'm7', 'm8', 'm9'];

// Maps each qualitative key to display metadata (label, Chakra color scheme)
const QUAL_META = {
  m6: { label: 'KEEP', scheme: 'green' },
  m7: { label: 'STOP', scheme: 'red' },
  m8: { label: 'START', scheme: 'blue' },
  m9: { label: 'OTHER', scheme: 'gray' },
};

// Cycling palette for department badges
const DEPT_PALETTES = ['blue', 'purple', 'teal', 'orange', 'pink', 'cyan', 'green'];

// ─── Helper: short course code from full offering ID ─────────────────────────
function courseCode(offeringId) {
  return offeringId?.split('-')[0] ?? offeringId ?? '—';
}

// ─── Helper: subtitle parts from offering ID (e.g. "PGTERM5 · 2023/24 S1") ──
function courseSub(offeringId) {
  if (!offeringId) return '';
  const parts = offeringId.split('-');
  return parts.slice(1, 3).join(' · ');
}

// ─── Helper: count "yes" answers across compliance keys ───────────────────────
function countYes(record) {
  return COMPLIANCE_KEYS.filter(k => record?.[k]?.toLowerCase() === 'yes').length;
}

// ─── Sidebar course item ──────────────────────────────────────────────────────
function CourseItem({ row, isSelected, deptColor, onClick }) {
  const selectedBg = useColorModeValue('blue.50', 'blue.900');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');
  const borderColor = useColorModeValue('gray.100', 'gray.700');
  const selectedBorder = 'blue.500';
  const textMuted = useColorModeValue('gray.500', 'gray.400');

  return (
    <Box
      px={4}
      py={3}
      cursor="pointer"
      bg={isSelected ? selectedBg : 'transparent'}
      borderLeft="3px solid"
      borderLeftColor={isSelected ? selectedBorder : 'transparent'}
      borderBottom="1px solid"
      borderBottomColor={borderColor}
      _hover={{ bg: isSelected ? selectedBg : hoverBg }}
      onClick={onClick}
      transition="background 0.12s"
    >
      <Text fontSize="13px" fontWeight={isSelected ? '700' : '500'} color={isSelected ? 'blue.600' : undefined} noOfLines={1}>
        {courseCode(row.course_offering)}
      </Text>
      <HStack mt={1} spacing={1}>
        <Badge colorScheme={deptColor} fontSize="10px" px={1.5} py={0.5} borderRadius="sm">
          {row.department_account_name ?? '—'}
        </Badge>
      </HStack>
      <Text fontSize="10px" color={textMuted} mt={0.5} noOfLines={1}>
        {courseSub(row.course_offering)}
      </Text>
    </Box>
  );
}

// ─── Compliance row ──────────────────────────────────────────────────────────
function ComplianceRow({ questionText, value, isLast }) {
  const borderColor = useColorModeValue('gray.100', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const isYes = value?.toLowerCase() === 'yes';
  const isNo = value?.toLowerCase() === 'no';

  return (
    <Flex
      px={5}
      py={3}
      align="center"
      justify="space-between"
      gap={4}
      borderBottom={isLast ? 'none' : '1px solid'}
      borderBottomColor={borderColor}
      _hover={{ bg: useColorModeValue('gray.50', 'gray.750') }}
    >
      <Text fontSize="sm" color={textMuted} flex={1} lineHeight="1.5">
        {questionText}
      </Text>
      <Badge
        colorScheme={isYes ? 'green' : isNo ? 'red' : 'gray'}
        px={3}
        py={1}
        borderRadius="full"
        fontSize="xs"
        flexShrink={0}
      >
        {value ?? '—'}
      </Badge>
    </Flex>
  );
}

// ─── Qualitative block ────────────────────────────────────────────────────────
function QualBlock({ metaKey, questionText, value, colorMode }) {
  const meta = QUAL_META[metaKey];

  // Compute bg based on color mode (avoids hook-in-loop)
  const bgMap = {
    green: { light: 'green.50', dark: 'green.900' },
    red: { light: 'red.50', dark: 'red.900' },
    blue: { light: 'blue.50', dark: 'blue.900' },
    gray: { light: 'gray.50', dark: 'gray.750' },
  };
  const borderMap = {
    green: 'green.400',
    red: 'red.400',
    blue: 'blue.400',
    gray: 'gray.300',
  };
  const textMap = {
    green: { light: 'green.800', dark: 'green.100' },
    red: { light: 'red.800', dark: 'red.100' },
    blue: { light: 'blue.800', dark: 'blue.100' },
    gray: { light: 'gray.700', dark: 'gray.200' },
  };

  const mode = colorMode === 'dark' ? 'dark' : 'light';
  const bg = bgMap[meta.scheme][mode];
  const border = borderMap[meta.scheme];
  const txtClr = textMap[meta.scheme][mode];

  return (
    <Box
      bg={bg}
      borderLeft="3px solid"
      borderLeftColor={border}
      borderRadius="md"
      p={4}
    >
      <Text fontSize="11px" fontWeight="700" color={border} textTransform="uppercase" letterSpacing="wider" mb={1}>
        {meta.label}
      </Text>
      {questionText && (
        <Text fontSize="11px" color={txtClr} opacity={0.7} mb={2} fontStyle="italic">
          {questionText}
        </Text>
      )}
      <Text fontSize="sm" color={txtClr} whiteSpace="pre-wrap" lineHeight="1.6">
        {value ?? '—'}
      </Text>
    </Box>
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

  // ── Colour tokens ────────────────────────────────────────────────────────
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
  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [adminFacultyName, setAdminFacultyName] = useState('');
  const [facultyList, setFacultyList] = useState([]);
  const [courseSearch, setCourseSearch] = useState('');

  // ── Load admin faculty selector list ──────────────────────────────────────
  useEffect(() => {
    if (!isAdmin) return;
    visitingFacultyMidTermFeedbackService
      .getVisitingFacultyList()
      .then(list => setFacultyList(list ?? []))
      .catch(err => console.error('faculty list error:', err));
  }, [isAdmin]);

  // ── Load feedback data when faculty changes ───────────────────────────────
  useEffect(() => {
    const load = async () => {
      // Admin with no faculty selected → clear and wait
      if (isAdmin && !adminFacultyName) {
        setAllData({ data: [], questions: [], facultyName: '' });
        setSelectedCourseId(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setSelectedCourseId(null);

      try {
        const result = isAdmin
          ? await visitingFacultyMidTermFeedbackService.getAdminFeedback(adminFacultyName)
          : await visitingFacultyMidTermFeedbackService.getMyFeedback();

        const payload = result ?? { data: [], questions: [], facultyName: '' };
        setAllData(payload);

        // Auto-select first course
        if (payload.data?.length > 0) {
          setSelectedCourseId(payload.data[0].course_offering);
        }
      } catch (err) {
        toast({
          title: 'Error loading feedback',
          description: err.message,
          status: 'error',
          duration: 4000,
          isClosable: true,
        });
      } finally {
        setIsLoading(false);
      }
    };

    load();
  }, [isAdmin, adminFacultyName, toast]);

  // ── Derived values ────────────────────────────────────────────────────────
  const questions = allData.questions ?? [];
  const complianceQs = questions.slice(0, 5);  // question_order 1–5 → m1–m5
  const qualQs = questions.slice(5, 9);   // question_order 6–9 → m6–m9

  // Build dept → color map (stable across renders for same data)
  const deptColorMap = {};
  let deptIdx = 0;
  (allData.data ?? []).forEach(row => {
    const dept = row.department_account_name;
    if (dept && !deptColorMap[dept]) {
      deptColorMap[dept] = DEPT_PALETTES[deptIdx++ % DEPT_PALETTES.length];
    }
  });

  const filteredCourses = (allData.data ?? []).filter(row =>
    !courseSearch ||
    row.course_offering?.toLowerCase().includes(courseSearch.toLowerCase()) ||
    row.department_account_name?.toLowerCase().includes(courseSearch.toLowerCase())
  );

  const selectedRecord = (allData.data ?? []).find(r => r.course_offering === selectedCourseId) ?? null;

  // Compliance metrics for selected record
  const yesCount = countYes(selectedRecord);
  const yesRate = Math.round((yesCount / 5) * 100);
  const allCompliant = yesCount === 5;
  const statusColor = allCompliant ? 'green' : yesCount >= 3 ? 'yellow' : 'red';
  const statusLabel = allCompliant ? 'All Clear' : yesCount >= 3 ? 'Needs Attention' : 'Action Required';

  const displayName = allData.facultyName || (isAdmin ? adminFacultyName : 'My Feedback');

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
            <Skeleton h="300px" borderRadius="xl" />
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

          {/* ════════════════ Sidebar ════════════════ */}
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
            <Box px={4} py={3} bg={sidebarHdr} borderBottom="1px solid" borderBottomColor={borderColor}>
              <HStack spacing={3}>
                <Avatar size="sm" name={displayName} bg="blue.400" color="white" />
                <Box minW={0}>
                  <Text fontSize="13px" fontWeight="600" color="white" noOfLines={1}>
                    {displayName}
                  </Text>
                  <Text fontSize="11px" color="blue.200">
                    {allData.data.length} course{allData.data.length !== 1 ? 's' : ''}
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

            {/* Course list */}
            <Box
              maxH={isMobile ? '220px' : 'calc(100vh - 320px)'}
              overflowY="auto"
            >
              {filteredCourses.length === 0 ? (
                <Text fontSize="12px" color={textMuted} p={4} textAlign="center">
                  No courses match "{courseSearch}"
                </Text>
              ) : (
                filteredCourses.map(row => (
                  <CourseItem
                    key={row.course_offering}
                    row={row}
                    isSelected={row.course_offering === selectedCourseId}
                    deptColor={deptColorMap[row.department_account_name] ?? 'gray'}
                    onClick={() => setSelectedCourseId(row.course_offering)}
                  />
                ))
              )}
            </Box>
          </Box>

          {/* ════════════════ Main content ════════════════ */}
          <Box flex={1} minW={0}>
            {!selectedRecord ? (
              <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" p={12} textAlign="center">
                <Text color={textMuted}>Select a course from the sidebar to view feedback.</Text>
              </Box>
            ) : (
              <VStack align="stretch" spacing={4}>

                {/* Course header card */}
                <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" px={5} py={4}>
                  <Flex justify="space-between" align="flex-start" wrap="wrap" gap={3}>
                    <Box>
                      <Text fontSize="xl" fontWeight="700" lineHeight="1.3">
                        {selectedRecord.course_offering}
                      </Text>
                      <HStack mt={2} spacing={2} flexWrap="wrap">
                        <Badge
                          colorScheme={deptColorMap[selectedRecord.department_account_name] ?? 'gray'}
                          fontSize="xs"
                          px={2}
                          py={0.5}
                        >
                          {selectedRecord.department_account_name ?? 'Unknown Dept'}
                        </Badge>
                        <Badge colorScheme={statusColor} fontSize="xs" px={2} py={0.5}>
                          {statusLabel}
                        </Badge>
                        {selectedRecord.pf_visiting && (
                          <Badge colorScheme="orange" fontSize="xs" px={2} py={0.5} variant="subtle">
                            Visiting Faculty
                          </Badge>
                        )}
                      </HStack>
                    </Box>
                    {selectedRecord.course_feedback_name && (
                      <Badge colorScheme="purple" variant="subtle" px={3} py={1} fontSize="xs">
                        {selectedRecord.course_feedback_name}
                      </Badge>
                    )}
                  </Flex>
                </Box>

                {/* Metric cards */}
                <SimpleGrid columns={[1, 1, 3]} spacing={3}>
                  {/* Compliance rate */}
                  <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
                    <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>
                      Compliance rate
                    </Text>
                    <HStack spacing={4} align="center">
                      <CircularProgress
                        value={yesRate}
                        color={allCompliant ? 'green.400' : yesRate >= 60 ? 'yellow.400' : 'red.400'}
                        trackColor={trackColor}
                        size="60px"
                        thickness="10px"
                      >
                        <CircularProgressLabel fontSize="13px" fontWeight="700">
                          {yesRate}%
                        </CircularProgressLabel>
                      </CircularProgress>
                      <Box>
                        <Text fontSize="22px" fontWeight="700" lineHeight="1">{yesCount} / 5</Text>
                        <Text fontSize="11px" color={textMuted} mt={0.5}>questions answered yes</Text>
                      </Box>
                    </HStack>
                  </Box>

                  {/* Status */}
                  <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
                    <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>
                      Status
                    </Text>
                    <Badge
                      colorScheme={statusColor}
                      fontSize="md"
                      px={4}
                      py={2}
                      borderRadius="lg"
                      display="inline-block"
                    >
                      {statusLabel}
                    </Badge>
                    <Text fontSize="11px" color={textMuted} mt={2}>
                      {allCompliant
                        ? 'All compliance checks passed.'
                        : `${5 - yesCount} check${5 - yesCount !== 1 ? 's' : ''} need attention.`}
                    </Text>
                  </Box>

                  {/* Department */}
                  <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
                    <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>
                      Department
                    </Text>
                    <Text fontSize="16px" fontWeight="600">{selectedRecord.department_account_name ?? '—'}</Text>
                    <Text fontSize="11px" color={textMuted} mt={1}>
                      {courseSub(selectedRecord.course_offering) || 'Course details unavailable'}
                    </Text>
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
                        <VStack align="stretch" spacing={0}>
                          {complianceQs.map((q, idx) => {
                            const key = `m${idx + 1}`;
                            return (
                              <ComplianceRow
                                key={q.id ?? key}
                                questionText={q.question_text}
                                value={selectedRecord[key]}
                                isLast={idx === complianceQs.length - 1}
                              />
                            );
                          })}
                          {complianceQs.length === 0 && (
                            <Text fontSize="sm" color={textMuted} p={5}>
                              No compliance questions found.
                            </Text>
                          )}
                        </VStack>
                      </TabPanel>

                      {/* ── Qualitative tab ── */}
                      <TabPanel p={4}>
                        <VStack align="stretch" spacing={3}>
                          {QUAL_KEYS.map((key, idx) => (
                            <QualBlock
                              key={key}
                              metaKey={key}
                              questionText={qualQs[idx]?.question_text}
                              value={selectedRecord[key]}
                              colorMode={colorMode}
                            />
                          ))}
                        </VStack>
                      </TabPanel>
                    </TabPanels>
                  </Tabs>
                </Box>

              </VStack>
            )}
          </Box>

        </Flex>
      )}
    </Box>
  );
}

export default VisitingFacultyMidTermFeedback;