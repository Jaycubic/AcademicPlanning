// src/components/planning/reports/UniqueCoursesTab.jsx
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
  Switch,
  FormControl,
  FormLabel,
  Input,
  InputGroup,
  InputLeftElement,
  Alert,
  AlertIcon,
  CloseButton,
  Button,
  HStack,
  Spinner,
  Center,
  Badge,
} from '@chakra-ui/react';
import {
  BookOpenIcon,
  AcademicCapIcon,
  CalculatorIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { StatTile } from '../../../../components/planning/StatTile';
import { reportService } from '../../../../services/planning/reportService';

export function UniqueCoursesTab({
  cycleId,
  summaryData,
  totalSections = 0,
  isLoading = false,
}) {
  const [showCourseList, setShowCourseList] = useState(false);
  const [showAlert, setShowAlert] = useState(true);

  // Detailed paginated state
  const [courses, setCourses] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  useEffect(() => {
    if (!showCourseList || !cycleId) return;

    let mounted = true;
    async function fetchDetail() {
      setIsDetailLoading(true);
      try {
        const res = await reportService.uniqueCourses(cycleId, {
          detail: true,
          page,
          limit: 25,
          q: searchQuery,
        });
        if (!mounted) return;
        const rows = res?.data || [];
        setCourses(rows);
        setTotalCount(res?.meta?.total || rows.length);
        setTotalPages(res?.meta?.total_pages || Math.ceil((res?.meta?.total || rows.length) / 25) || 1);
      } catch (err) {
        console.error('[UniqueCoursesTab] Failed to fetch course detail:', err);
      } finally {
        if (mounted) setIsDetailLoading(false);
      }
    }

    fetchDetail();
    return () => { mounted = false; };
  }, [cycleId, showCourseList, page, searchQuery]);

  const uniqueRows = summaryData?.rows || [];
  const totalCourses = summaryData?.total?.courses || 0;
  const totalCredits = summaryData?.total?.credits || 0;
  const avgSections = totalCourses > 0 ? (totalSections / totalCourses).toFixed(1) : '—';

  return (
    <Box>
      {/* Dismissible Info Alert */}
      {showAlert && (
        <Alert
          status="info"
          borderRadius="12px"
          mb={5}
          fontSize="sm"
          variant="subtle"
          bg="#EFF6FF"
          border="1px solid #BFDBFE"
          color="#1E40AF"
        >
          <AlertIcon color="#3B82F6" />
          <Box flex="1">
            A course counts once even if offered to several batches. The first occurrence in the plan is used.
          </Box>
          <CloseButton onClick={() => setShowAlert(false)} size="sm" />
        </Alert>
      )}

      {/* Top Stat Tiles */}
      <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={4} mb={6}>
        <StatTile
          icon={BookOpenIcon}
          accent="offerings"
          title="Unique Courses"
          value={totalCourses}
          caption="Distinct course codes"
        />
        <StatTile
          icon={AcademicCapIcon}
          accent="credits"
          title="Unique Credits"
          value={totalCredits}
          caption="Sum of first occurrence credits"
        />
        <StatTile
          icon={CalculatorIcon}
          accent="batch"
          title="Avg Sections / Course"
          value={avgSections}
          caption="Sections per distinct course"
        />
      </SimpleGrid>

      {/* Mode switch */}
      <Flex justify="space-between" align="center" mb={4} wrap="wrap" gap={4}>
        <FormControl display="flex" alignItems="center" w="auto">
          <Switch
            id="show-course-list"
            colorScheme="blue"
            isChecked={showCourseList}
            onChange={(e) => {
              setShowCourseList(e.target.checked);
              setPage(1);
            }}
            mr={3}
          />
          <FormLabel htmlFor="show-course-list" mb={0} fontSize="sm" fontWeight="600" cursor="pointer">
            Show detailed course list
          </FormLabel>
        </FormControl>

        {showCourseList && (
          <InputGroup maxW="300px" size="sm">
            <InputLeftElement pointerEvents="none">
              <MagnifyingGlassIcon style={{ width: '16px', height: '16px', color: '#94A3B8' }} />
            </InputLeftElement>
            <Input
              placeholder="Search code or title..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              borderRadius="8px"
            />
          </InputGroup>
        )}
      </Flex>

      {/* Table: Department Summary or Detailed Course List */}
      {!showCourseList ? (
        <Box
          bg="white"
          p={5}
          borderRadius="16px"
          border="1px solid #E2E8F0"
          boxShadow="sm"
        >
          <Text fontSize="md" fontWeight="700" color="#1E293B" mb={4}>
            Unique Courses by Department
          </Text>
          <Box overflowX="auto">
            <Table size="sm" variant="simple">
              <Thead bg="#F8FAFC">
                <Tr>
                  <Th>Department</Th>
                  <Th isNumeric>Courses</Th>
                  <Th isNumeric>Credits</Th>
                </Tr>
              </Thead>
              <Tbody>
                {uniqueRows.map((r) => (
                  <Tr key={r.department} _hover={{ bg: '#F8FAFC' }}>
                    <Td fontWeight="500" color="#334155">{r.department}</Td>
                    <Td isNumeric fontWeight="600" color="#64748B">
                      {r.courses.toLocaleString()}
                    </Td>
                    <Td isNumeric fontWeight="600" color="#1E293B">
                      {r.credits.toLocaleString()}
                    </Td>
                  </Tr>
                ))}
                {/* Grand Total */}
                <Tr bg="#F1F5F9">
                  <Td fontWeight="700" color="#1E293B">Grand Total</Td>
                  <Td isNumeric fontWeight="700" color="#1E293B">
                    {summaryData?.total?.courses?.toLocaleString() ?? '—'}
                  </Td>
                  <Td isNumeric fontWeight="700" color="#1E293B">
                    {summaryData?.total?.credits?.toLocaleString() ?? '—'}
                  </Td>
                </Tr>
              </Tbody>
            </Table>
          </Box>
        </Box>
      ) : (
        <Box
          bg="white"
          p={5}
          borderRadius="16px"
          border="1px solid #E2E8F0"
          boxShadow="sm"
        >
          <Flex justify="space-between" align="center" mb={4}>
            <Text fontSize="md" fontWeight="700" color="#1E293B">
              Course List ({totalCount} total)
            </Text>
          </Flex>

          {isDetailLoading ? (
            <Center h="250px">
              <Spinner size="lg" color="blue.500" thickness="3px" />
            </Center>
          ) : (
            <>
              <Box overflowX="auto">
                <Table size="sm" variant="simple">
                  <Thead bg="#F8FAFC">
                    <Tr>
                      <Th>Code</Th>
                      <Th>Title</Th>
                      <Th isNumeric>Credits</Th>
                      <Th>Department</Th>
                      <Th>Area</Th>
                      <Th>First Batch</Th>
                      <Th>Semester</Th>
                      <Th>Section</Th>
                      <Th isNumeric>Total Sections</Th>
                      <Th isNumeric>Batches</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {courses.map((c) => (
                      <Tr key={c.course_code} _hover={{ bg: '#F8FAFC' }}>
                        <Td fontWeight="600" color="#2563EB">{c.course_code}</Td>
                        <Td fontWeight="500" color="#1E293B" maxW="240px" isTruncated>{c.course_title}</Td>
                        <Td isNumeric fontWeight="600">{c.credits}</Td>
                        <Td color="#64748B">{c.department}</Td>
                        <Td color="#64748B">{c.area || '—'}</Td>
                        <Td color="#64748B">{c.first_batch}</Td>
                        <Td color="#64748B">{c.first_semester}</Td>
                        <Td color="#64748B">{c.first_section_id || '—'}</Td>
                        <Td isNumeric fontWeight="600">{c.sections_total_across_cycle}</Td>
                        <Td isNumeric>
                          <Badge size="sm" colorScheme="purple" variant="subtle">
                            {c.batches_count}
                          </Badge>
                        </Td>
                      </Tr>
                    ))}
                    {courses.length === 0 && (
                      <Tr>
                        <Td colSpan={10} textAlign="center" py={6} color="#94A3B8">
                          No courses match your search.
                        </Td>
                      </Tr>
                    )}
                  </Tbody>
                </Table>
              </Box>

              {/* Pagination controls */}
              <Flex justify="space-between" align="center" mt={4} pt={2} borderTop="1px solid #F1F5F9">
                <Text fontSize="xs" color="#64748B">
                  Page {page} of {totalPages}
                </Text>
                <HStack spacing={2}>
                  <Button
                    size="xs"
                    isDisabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    size="xs"
                    isDisabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </HStack>
              </Flex>
            </>
          )}
        </Box>
      )}
    </Box>
  );
}
