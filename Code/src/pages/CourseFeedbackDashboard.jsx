// src/pages/CourseFeedbackDashboard.jsx
// Course Feedback Analytics Dashboard
// Admin: select any faculty → view their analytics
// Faculty / Visiting Faculty: sees only their own data
import React, { useState, useEffect, useCallback } from 'react';
import {
  Box, Flex, Text, VStack, HStack, Badge, Avatar, Card,
  SimpleGrid, Skeleton, Select, Input, InputGroup, InputLeftElement,
  Button, Table, Thead, Tbody, Tr, Th, Td, Checkbox,
  useColorModeValue, useToast, useBreakpointValue,
  CircularProgress, CircularProgressLabel, Progress,
  Divider, Tooltip, Tag, TagLabel,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon, UserCircleIcon, FunnelIcon, XMarkIcon,
  ChartBarIcon, ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { authService } from '../services/authService';
import { endTermSemFacultyFeedbackService } from '../services/endTermSemFacultyFeedbackService';

const SLOT_COLORS = { primary: 'blue', secondary: 'purple', third: 'teal', fourth: 'orange' };
const gradBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

function fmt(val, digits = 2) {
  const n = Number(val);
  return val != null && !isNaN(n) ? n.toFixed(digits) : '—';
}

function pctColor(pct) {
  if (pct == null) return 'gray';
  if (pct >= 75) return 'green';
  if (pct >= 50) return 'yellow';
  return 'red';
}

// ─── Stat Tile ────────────────────────────────────────────────────────────────
function StatTile({ label, value, sub, circularValue, circularColor, trackColor, isLarge }) {
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');

  return (
    <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
      <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>
        {label}
      </Text>
      {circularValue != null ? (
        <HStack spacing={3} align="center">
          <CircularProgress
            value={Math.min(circularValue, 100)}
            color={circularColor || 'blue.400'}
            trackColor={trackColor}
            size="60px"
            thickness="10px"
          >
            <CircularProgressLabel fontSize="13px" fontWeight="700">
              {fmt(value)}
            </CircularProgressLabel>
          </CircularProgress>
          <Box>
            <Text fontSize="22px" fontWeight="700" lineHeight="1">{fmt(value)}</Text>
            {sub && <Text fontSize="11px" color={textMuted} mt={0.5}>{sub}</Text>}
          </Box>
        </HStack>
      ) : (
        <>
          <Text fontSize={isLarge ? '36px' : '28px'} fontWeight="700" lineHeight="1">{value ?? '—'}</Text>
          {sub && <Text fontSize="11px" color={textMuted} mt={1}>{sub}</Text>}
        </>
      )}
    </Box>
  );
}

// ─── Empty State ─────────────────────────────────────────────────────────────
function EmptyState({ message, icon }) {
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  return (
    <Card bg={bgCard} border="1px solid" borderColor={borderColor} p={12} textAlign="center" borderRadius="xl">
      <VStack spacing={3}>
        {icon || <ChartBarIcon style={{ width: 48, height: 48, color: '#9ca3af' }} />}
        <Text color={textMuted} fontSize="md">{message}</Text>
      </VStack>
    </Card>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
function CourseFeedbackDashboard() {
  const user = authService.getCurrentUser();
  const isAdmin = user?.role === 'admin';
  const toast = useToast();

  const bgPage = useColorModeValue('gray.50', 'gray.900');
  const bgCard = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');
  const textMuted = useColorModeValue('gray.500', 'gray.400');
  const textColor = useColorModeValue('gray.700', 'gray.200');
  const trackColor = useColorModeValue('gray.100', 'gray.700');
  const headBg = useColorModeValue('gray.50', 'gray.700');
  const hoverBg = useColorModeValue('gray.50', 'gray.750');

  // Admin: faculty selector
  const [adminFacultyName, setAdminFacultyName] = useState('');
  const [facultyList, setFacultyList] = useState([]);
  const [adminSearch, setAdminSearch] = useState('');

  // Term filter
  const [allTerms, setAllTerms] = useState([]);
  const [selectedTerms, setSelectedTerms] = useState([]);

  // Data
  const [analyticsData, setAnalyticsData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);

  // Load faculty list (admin only)
  useEffect(() => {
    if (!isAdmin) return;
    endTermSemFacultyFeedbackService.getFacultyList()
      .then(list => setFacultyList(list ?? []))
      .catch(err => console.error('faculty list error:', err));
  }, [isAdmin]);

  const facultyResolved = isAdmin ? adminFacultyName : (user?.username || '');

  const fetchAnalytics = useCallback(async (termsFilter = selectedTerms) => {
    const name = isAdmin ? adminFacultyName : '';
    if (isAdmin && !adminFacultyName) return;

    setIsLoading(true);
    setHasFetched(false);
    try {
      const data = await endTermSemFacultyFeedbackService.getDashboardAnalytics(name, termsFilter);
      setAnalyticsData(data);
      // Populate available terms from response
      if (data?.allTerms?.length && allTerms.length === 0) {
        setAllTerms(data.allTerms);
      }
    } catch (err) {
      toast({ title: 'Error loading analytics', description: err.message, status: 'error', duration: 4000, isClosable: true });
    } finally {
      setIsLoading(false);
      setHasFetched(true);
    }
  }, [isAdmin, adminFacultyName, selectedTerms, allTerms.length]);

  // Auto-fetch for faculty (not admin) on mount
  useEffect(() => {
    if (!isAdmin) {
      fetchAnalytics([]);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-fetch when admin selects faculty
  useEffect(() => {
    if (isAdmin && adminFacultyName) {
      setSelectedTerms([]);
      setAllTerms([]);
      setAnalyticsData(null);
      fetchAnalytics([]);
    } else if (isAdmin && !adminFacultyName) {
      setAnalyticsData(null);
      setHasFetched(false);
    }
  }, [adminFacultyName]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTerm = (t) => {
    setSelectedTerms(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);
  };

  const applyTermFilter = () => {
    fetchAnalytics(selectedTerms);
  };

  const clearFilter = () => {
    setSelectedTerms([]);
    fetchAnalytics([]);
  };

  const filteredFacultyList = adminSearch
    ? facultyList.filter(n => n.toLowerCase().includes(adminSearch.toLowerCase()))
    : facultyList;

  const agg = analyticsData?.aggregate ?? null;
  const rows = analyticsData?.rows ?? [];
  const facultyName = analyticsData?.facultyName || facultyResolved;

  return (
    <Box minH="100vh" bg={bgPage} p={[3, 4, 6]}>

      {/* Page Header */}
      <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" mb={4} overflow="hidden">
        <Box bg={gradBg} px={6} py={4}>
          <HStack spacing={3}>
            <ChartBarIcon style={{ width: 22, height: 22, color: 'white' }} />
            <Box>
              <Text color="white" fontWeight="700" fontSize="lg">Course Feedback Analytics Dashboard</Text>
              <Text color="whiteAlpha.800" fontSize="xs">
                {isAdmin ? 'Select a faculty member to view their feedback analytics.' : 'Your personalised feedback analytics overview.'}
              </Text>
            </Box>
          </HStack>
        </Box>
      </Box>

      {/* Admin: Faculty Selector */}
      {isAdmin && (
        <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" p={4} mb={4}>
          <HStack spacing={4} flexWrap="wrap">
            <Text fontWeight="600" fontSize="sm" whiteSpace="nowrap" color={textMuted}>View analytics for:</Text>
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
            <Select
              placeholder="Select faculty…"
              value={adminFacultyName}
              onChange={e => setAdminFacultyName(e.target.value)}
              maxW="380px" size="sm" flex="1"
            >
              {filteredFacultyList.map(name => <option key={name} value={name}>{name}</option>)}
            </Select>
            {adminFacultyName && (
              <Button size="sm" variant="ghost" colorScheme="red" onClick={() => { setAdminFacultyName(''); setAdminSearch(''); }}>
                Clear
              </Button>
            )}
          </HStack>
        </Box>
      )}

      {/* Prompt for admin to select faculty */}
      {isAdmin && !adminFacultyName && <EmptyState message="Select a faculty member above to view analytics." icon={<UserCircleIcon style={{ width: 48, height: 48, color: '#9ca3af' }} />} />}

      {/* Term Filter (shown when data is available) */}
      {(hasFetched || isLoading) && (!isAdmin || adminFacultyName) && allTerms.length > 0 && (
        <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" mb={4} overflow="hidden">
          <Box bg={gradBg} px={5} py={3}>
            <HStack spacing={2} justify="space-between">
              <HStack spacing={2}>
                <FunnelIcon style={{ width: 15, height: 15, color: 'white' }} />
                <Text color="white" fontWeight="700" fontSize="sm">Filter by Term</Text>
                <Badge bg="whiteAlpha.200" color="white" fontSize="10px" px={2} py={0.5} borderRadius="full">
                  All terms shown by default
                </Badge>
              </HStack>
              {selectedTerms.length > 0 && (
                <Button size="xs" variant="ghost" color="whiteAlpha.800" _hover={{ color: 'white' }} onClick={clearFilter}
                  leftIcon={<XMarkIcon style={{ width: 12, height: 12 }} />}>
                  Clear filter
                </Button>
              )}
            </HStack>
          </Box>
          <Flex p={4} gap={2} flexWrap="wrap" align="center">
            {allTerms.map(t => (
              <Checkbox key={t} isChecked={selectedTerms.includes(t)} onChange={() => toggleTerm(t)} colorScheme="blue" size="sm">
                <Text fontSize="sm">{t}</Text>
              </Checkbox>
            ))}
            <Button size="sm" colorScheme="blue" ml={4} onClick={applyTermFilter} isLoading={isLoading}>
              Apply
            </Button>
          </Flex>
        </Box>
      )}

      {/* Loading skeletons */}
      {isLoading && (
        <VStack spacing={4} align="stretch">
          <SimpleGrid columns={[1, 2, 4]} spacing={3}>
            {[...Array(7)].map((_, i) => <Skeleton key={i} h="100px" borderRadius="lg" />)}
          </SimpleGrid>
          <Skeleton h="400px" borderRadius="xl" />
        </VStack>
      )}

      {/* No data after fetch */}
      {!isLoading && hasFetched && rows.length === 0 && (
        <EmptyState message="No feedback records found." />
      )}

      {/* ═══════ DATA DISPLAY ═══════ */}
      {!isLoading && rows.length > 0 && agg && (
        <VStack align="stretch" spacing={4}>

          {/* Faculty header card */}
          <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" px={5} py={4}>
            <Flex justify="space-between" align="flex-start" wrap="wrap" gap={3}>
              <HStack spacing={3}>
                <Avatar size="md" name={facultyName} bgGradient={gradBg} color="white" />
                <Box>
                  <Text fontSize="xl" fontWeight="700" lineHeight="1.2">{facultyName}</Text>
                  <HStack mt={1} spacing={2} flexWrap="wrap">
                    {selectedTerms.length > 0
                      ? selectedTerms.map(t => <Badge key={t} colorScheme="blue" fontSize="xs" px={2} py={0.5}>{t}</Badge>)
                      : <Badge colorScheme="gray" fontSize="xs" px={2} py={0.5}>All Terms</Badge>
                    }
                    <Badge colorScheme="gray" fontSize="xs" px={2} py={0.5}>{rows.length} course{rows.length !== 1 ? 's' : ''}</Badge>
                  </HStack>
                </Box>
              </HStack>
              <Button
                size="sm" variant="ghost" colorScheme="blue"
                leftIcon={<ArrowPathIcon style={{ width: 14, height: 14 }} />}
                onClick={() => fetchAnalytics(selectedTerms)}
                isLoading={isLoading}
              >
                Refresh
              </Button>
            </Flex>
          </Box>

          {/* Summary stat tiles — Row 1 (averages + weighted) */}
          <SimpleGrid columns={[1, 2, 3, 4]} spacing={3}>
            <StatTile
              label="Instructor Average"
              value={agg.avgInstructor}
              sub="out of 5.00"
              circularValue={agg.avgInstructor != null ? Math.min((agg.avgInstructor / 5) * 100, 100) : 0}
              circularColor={agg.avgInstructor != null && agg.avgInstructor / 5 >= 0.75 ? 'green.400' : agg.avgInstructor != null && agg.avgInstructor / 5 >= 0.55 ? 'yellow.400' : 'red.400'}
              trackColor={trackColor}
            />
            <StatTile
              label="Weighted Average"
              value={agg.weightedAvg}
              sub={agg.weightedSum != null ? `Σ = ${fmt(agg.weightedSum)}` : 'no data'}
              circularValue={agg.weightedAvg != null ? Math.min((agg.weightedAvg / 5) * 100, 100) : 0}
              circularColor={agg.weightedAvg != null && agg.weightedAvg / 5 >= 0.75 ? 'teal.400' : agg.weightedAvg != null && agg.weightedAvg / 5 >= 0.55 ? 'yellow.400' : 'red.400'}
              trackColor={trackColor}
            />
            <StatTile
              label="Weighted Sum (Σ)"
              value={agg.weightedSum != null ? fmt(agg.weightedSum) : null}
              sub={`across ${rows.filter(r => r.weightedAvg != null).length} courses`}
            />
            <StatTile
              label="Faculty Credits"
              value={agg.credits?.length ? agg.credits.join(', ') : ''}
              sub="credit load"
            />
          </SimpleGrid>

          {/* Summary stat tiles — Row 2 (responses) */}
          <SimpleGrid columns={[1, 2, 3]} spacing={3}>
            <StatTile
              label="Total Number of Students"
              value={agg.totalStudents || '—'}
              sub="booked places across all courses"
              isLarge
            />
            <StatTile
              label="Number of Responses"
              value={agg.totalResponses || '—'}
              sub="student responses"
              isLarge
            />
            <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="lg" p={4}>
              <Text fontSize="10px" color={textMuted} textTransform="uppercase" letterSpacing="wider" mb={3}>
                Response Rate
              </Text>
              {agg.overallResponsePct != null ? (
                <>
                  <Text fontSize="36px" fontWeight="700" lineHeight="1" color={
                    agg.overallResponsePct >= 75 ? 'green.500' : agg.overallResponsePct >= 50 ? 'yellow.500' : 'red.500'
                  }>
                    {agg.overallResponsePct}%
                  </Text>
                  <Text fontSize="11px" color={textMuted} mt={1}>
                    {agg.totalResponses} of {agg.totalStudents} students responded
                  </Text>
                  <Box mt={2} h="6px" borderRadius="full" bg={trackColor} overflow="hidden">
                    <Box
                      h="100%" bg={agg.overallResponsePct >= 75 ? 'green.400' : agg.overallResponsePct >= 50 ? 'yellow.400' : 'red.400'}
                      w={`${Math.min(agg.overallResponsePct, 100)}%`}
                      transition="width 0.4s ease"
                    />
                  </Box>
                </>
              ) : (
                <Text fontSize="28px" fontWeight="700" lineHeight="1">—</Text>
              )}
            </Box>
          </SimpleGrid>

          {/* Per-course breakdown table */}
          <Box bg={bgCard} border="1px solid" borderColor={borderColor} borderRadius="xl" overflow="hidden">
            <Box bg={gradBg} px={5} py={3}>
              <Text color="white" fontWeight="700" fontSize="sm">Per-Course Breakdown</Text>
            </Box>
            <Box overflowX="auto">
              <Table size="sm">
                <Thead bg={headBg}>
                  <Tr>
                    <Th fontSize="10px" py={3} color="gray.500">Term</Th>
                    <Th fontSize="10px" py={3} color="gray.500">Course Offering</Th>
                    <Th fontSize="10px" py={3} color="gray.500">Role</Th>
                    <Th fontSize="10px" py={3} color="gray.500" isNumeric>Credits</Th>
                    <Th fontSize="10px" py={3} color="gray.500" isNumeric>Weighted Avg</Th>
                    <Th fontSize="10px" py={3} color="gray.500" isNumeric>Instructor Avg</Th>
                    <Th fontSize="10px" py={3} color="gray.500" isNumeric>Students</Th>
                    <Th fontSize="10px" py={3} color="gray.500" isNumeric>Responses</Th>
                    <Th fontSize="10px" py={3} color="gray.500" isNumeric>Response %</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {rows.map((row, i) => (
                    <Tr key={row.id || i} _hover={{ bg: hoverBg }} transition="background 0.12s">
                      <Td py={2} fontSize="12px" color={textColor}>{row.term}</Td>
                      <Td py={2} fontSize="12px" fontFamily="mono" color={textColor} fontWeight="600">{row.course_offering}</Td>
                      <Td py={2}>
                        <Badge colorScheme={SLOT_COLORS[row.slot] || 'gray'} fontSize="10px" px={2} py={0.5} textTransform="capitalize">
                          {row.slot}
                        </Badge>
                      </Td>
                      <Td py={2} fontSize="12px" color={textColor} isNumeric>
                        {row.credits != null ? row.credits : ''}
                      </Td>
                      <Td py={2} fontSize="12px" color={textColor} isNumeric fontWeight="700">
                        {row.weightedAvg != null ? fmt(row.weightedAvg) : '—'}
                      </Td>
                      <Td py={2} fontSize="12px" color={textColor} isNumeric fontWeight="700">
                        {row.instructorAvg != null ? fmt(row.instructorAvg) : '—'}
                      </Td>
                      <Td py={2} fontSize="12px" color={textColor} isNumeric>
                        {row.bookedPlaces ?? '—'}
                      </Td>
                      <Td py={2} fontSize="12px" color={textColor} isNumeric>
                        {row.responseCount ?? '—'}
                      </Td>
                      <Td py={2} isNumeric>
                        {row.responsePct != null ? (
                          <Badge colorScheme={pctColor(row.responsePct)} fontSize="10px" px={2} py={0.5}>
                            {row.responsePct}%
                          </Badge>
                        ) : '—'}
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </Box>
          </Box>

        </VStack>
      )}
    </Box>
  );
}

export default CourseFeedbackDashboard;
