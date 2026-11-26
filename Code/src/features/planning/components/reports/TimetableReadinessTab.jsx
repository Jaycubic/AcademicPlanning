// src/components/planning/reports/TimetableReadinessTab.jsx
import { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  SimpleGrid,
  Text,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Button,
  HStack,
  Alert,
  AlertIcon,
  Spinner,
  Center,
  Icon,
} from '@chakra-ui/react';
import {
  BuildingOffice2Icon,
  ExclamationCircleIcon,
  ClockIcon,
  ArrowDownTrayIcon,
  QuestionMarkCircleIcon,
  CheckCircleIcon,
} from '@heroicons/react/24/outline';
import { StatTile } from '../../../../components/planning/StatTile';
import { reportService } from '../../../../services/planning/reportService';
import { downloadBlob } from '../../../../utils/planning/downloadBlob';

export function TimetableReadinessTab({
  cycleId,
  cycle,
}) {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCsvDownloading, setIsCsvDownloading] = useState(false);

  const cycleStatus = cycle?.status;
  const isReady = ['SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED'].includes(cycleStatus);

  useEffect(() => {
    if (!cycleId || !isReady) return;

    let mounted = true;
    async function fetchTimetable() {
      setIsLoading(true);
      try {
        const res = await reportService.timetableFeed(cycleId);
        if (!mounted) return;
        setData(res);
      } catch (err) {
        console.error('[TimetableReadinessTab] Failed to fetch feed:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    fetchTimetable();
    return () => { mounted = false; };
  }, [cycleId, isReady]);

  if (!isReady) {
    return (
      <Alert
        status="warning"
        borderRadius="12px"
        fontSize="sm"
        p={5}
        bg="#FFFBEB"
        border="1px solid #FDE68A"
        color="#B45309"
      >
        <AlertIcon color="#D97706" />
        <Box>
          <Text fontWeight="700" mb={1}>
            Timetable Readiness Feed Unavailable
          </Text>
          <Text fontSize="xs">
            Timetable readiness data is available once the cycle reaches SECTIONED or later (current status: {cycleStatus || 'DRAFT'}).
          </Text>
        </Box>
      </Alert>
    );
  }

  const rows = data?.rows || [];
  const meta = data?.meta || {};
  const rooms = meta.rooms || { count: 0, max_capacity: 0 };
  const problemRows = rows.filter((r) => r.needs_large_room || r.sessions === null || r.pf?.is_tbd);

  async function handleDownloadJson() {
    const jsonStr = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    downloadBlob(blob, `timetable_feed_${cycleId}.json`);
  }

  async function handleDownloadCsv() {
    setIsCsvDownloading(true);
    try {
      const { blob, filename } = await reportService.timetableFeedCsv(cycleId);
      downloadBlob(blob, filename || `timetable_feed_${cycleId}.csv`);
    } catch (err) {
      console.error('[TimetableReadinessTab] CSV download failed:', err);
    } finally {
      setIsCsvDownloading(false);
    }
  }

  return (
    <Box>
      {/* Intro Header & Download Actions */}
      <Flex
        justify="space-between"
        align="center"
        wrap="wrap"
        gap={4}
        mb={6}
        bg="white"
        p={5}
        borderRadius="16px"
        border="1px solid #E2E8F0"
        boxShadow="sm"
      >
        <Box>
          <Text fontSize="md" fontWeight="700" color="#1E293B">
            Timetable Project Hand-Off Feed
          </Text>
          <Text fontSize="xs" color="#64748B">
            Verified section capacities, sessions, and faculty readiness for automated timetable scheduling.
          </Text>
        </Box>

        <HStack spacing={3}>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Icon as={ArrowDownTrayIcon} />}
            onClick={handleDownloadJson}
            isDisabled={rows.length === 0}
          >
            Download JSON
          </Button>
          <Button
            size="sm"
            colorScheme="blue"
            leftIcon={<Icon as={ArrowDownTrayIcon} />}
            isLoading={isCsvDownloading}
            onClick={handleDownloadCsv}
            isDisabled={rows.length === 0}
          >
            Download CSV
          </Button>
        </HStack>
      </Flex>

      {/* Readiness Metric Tiles */}
      <SimpleGrid columns={{ base: 2, sm: 3, md: 5 }} spacing={4} mb={6}>
        <StatTile
          icon={BuildingOffice2Icon}
          accent="batch"
          title="Classrooms"
          value={rooms.count}
          caption={`Largest: ${rooms.max_capacity} seats`}
        />
        <StatTile
          icon={ExclamationCircleIcon}
          accent="sections"
          tone={meta.sections_over_max_room > 0 ? 'danger' : 'batch'}
          title="Exceeds Max Room"
          value={meta.sections_over_max_room || 0}
          caption={meta.sections_over_max_room > 0 ? 'Capacity > largest room' : 'All sections fit rooms'}
        />
        <StatTile
          icon={ClockIcon}
          accent="offerings"
          tone={meta.missing_sessions > 0 ? 'warning' : 'batch'}
          title="Missing Sessions"
          value={meta.missing_sessions || 0}
          caption="Undefined weekly sessions"
        />
        <StatTile
          icon={QuestionMarkCircleIcon}
          accent="credits"
          tone={meta.tbd_primary > 0 ? 'warning' : 'batch'}
          title="TBD Primary"
          value={meta.tbd_primary || 0}
          caption="Pending faculty assignment"
        />
        <StatTile
          icon={CheckCircleIcon}
          accent="batch"
          title="Total Sections"
          value={meta.sections || rows.length}
          caption="Ready for timetable"
        />
      </SimpleGrid>

      {/* Problem Rows Table */}
      <Box
        bg="white"
        p={5}
        borderRadius="16px"
        border="1px solid #E2E8F0"
        boxShadow="sm"
      >
        <Flex justify="space-between" align="center" mb={4}>
          <Box>
            <Text fontSize="md" fontWeight="700" color="#1E293B">
              Flagged Sections Needing Attention ({problemRows.length})
            </Text>
            <Text fontSize="xs" color="#64748B">
              Sections with capacity exceeding largest classroom, missing sessions, or TBD primary faculty
            </Text>
          </Box>
        </Flex>

        {isLoading ? (
          <Center h="250px">
            <Spinner size="lg" color="blue.500" thickness="3px" />
          </Center>
        ) : (
          <Box overflowX="auto">
            <Table size="sm" variant="simple">
              <Thead bg="#F8FAFC">
                <Tr>
                  <Th>Section ID</Th>
                  <Th>Course</Th>
                  <Th>Batch / Sem</Th>
                  <Th isNumeric>Capacity</Th>
                  <Th isNumeric>Sessions</Th>
                  <Th>Primary Faculty</Th>
                  <Th>Flags / Attention Reason</Th>
                </Tr>
              </Thead>
              <Tbody>
                {problemRows.map((r) => (
                  <Tr key={r.section_pk} _hover={{ bg: '#F8FAFC' }}>
                    <Td fontWeight="600" color="#2563EB">{r.section_id || `ID #${r.section_pk}`}</Td>
                    <Td fontWeight="500" color="#1E293B">
                      {r.course_code} - {r.course_title}
                    </Td>
                    <Td color="#64748B">{r.batch} / {r.semester}</Td>
                    <Td isNumeric fontWeight="600">
                      <Text as="span" color={r.needs_large_room ? '#DC2626' : '#1E293B'} fontWeight="700">
                        {r.capacity ?? '—'}
                      </Text>
                    </Td>
                    <Td isNumeric fontWeight="600">
                      <Text as="span" color={r.sessions === null ? '#D97706' : '#1E293B'}>
                        {r.sessions ?? 'Missing'}
                      </Text>
                    </Td>
                    <Td color="#64748B">
                      {r.pf?.is_tbd ? (
                        <Badge size="sm" colorScheme="orange">TBD</Badge>
                      ) : (
                        r.pf?.name || 'Unassigned'
                      )}
                    </Td>
                    <Td>
                      <HStack spacing={1} wrap="wrap">
                        {r.needs_large_room && (
                          <Badge size="sm" colorScheme="red">Needs &gt; {rooms.max_capacity} Seats</Badge>
                        )}
                        {r.sessions === null && (
                          <Badge size="sm" colorScheme="yellow">Missing Sessions</Badge>
                        )}
                        {r.pf?.is_tbd && (
                          <Badge size="sm" colorScheme="orange">TBD Faculty</Badge>
                        )}
                      </HStack>
                    </Td>
                  </Tr>
                ))}
                {problemRows.length === 0 && (
                  <Tr>
                    <Td colSpan={7} textAlign="center" py={8} color="#16A34A" fontWeight="600">
                      ✓ All sections have resolved capacities, sessions, and primary faculty! Ready for timetable hand-off.
                    </Td>
                  </Tr>
                )}
              </Tbody>
            </Table>
          </Box>
        )}
      </Box>
    </Box>
  );
}
