// src/pages/VisitingFacultyMidTermFeedback.jsx
// Read-only page for Visiting Faculty to view their mid-term course feedback,
// and for Admins to view feedback for any/all visiting faculty.
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  Input,
  InputGroup,
  InputLeftElement,
  Stack,
  Spinner,
  HStack,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  useBreakpointValue,
  Button,
  ButtonGroup,
  VStack,
  Skeleton,
  Select,
  Badge,
  IconButton,
  Tooltip,
  Divider,
  Tag,
  TagLabel,
  TagCloseButton,
  useDisclosure,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  EyeIcon,
  XMarkIcon,
  FunnelIcon,
  UserCircleIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { authService } from '../services/authService';
import { visitingFacultyMidTermFeedbackService } from '../services/visitingFacultyMidTermFeedbackService';

// ─── Skeleton loaders ─────────────────────────────────────────────────────────
const SkeletonRow = ({ numColumns = 12 }) => (
  <Tr>
    {[...Array(numColumns)].map((_, i) => (
      <Td key={i}>
        <Skeleton height="18px" />
      </Td>
    ))}
  </Tr>
);

const SkeletonMobileCard = () => (
  <Card p={4} mb={4}>
    <VStack align="start" spacing={3}>
      <Skeleton height="16px" width="70%" />
      <Skeleton height="14px" width="60%" />
      <Skeleton height="14px" width="80%" />
    </VStack>
  </Card>
);

// ─── Column definitions matching the exact spec ──────────────────────────────
// The "Full Name" column dynamically resolves which slot the faculty appears in.
const COLUMNS = [
  { key: '_matched_name',       label: 'Full Name',                                                                                                          width: '160px' },
  { key: 'm1',                  label: 'Was the course outline available on Moodle within 2 weeks of the first class?',                                      width: '220px', isLong: true },
  { key: 'm2',                  label: 'So far this term, is the course outline being followed?',                                                             width: '180px', isLong: true },
  { key: 'm3',                  label: 'Have Office Hours been shared with the class on Moodle?',                                                             width: '200px', isLong: true },
  { key: 'm4',                  label: 'Is the Professor available to meet with students?',                                                                   width: '180px', isLong: true },
  { key: 'm5',                  label: 'Were descriptions and due dates for all assessments available on Moodle within 2 weeks?',                             width: '230px', isLong: true },
  { key: 'm6',                  label: 'KEEP: Describe 1-2 things already happening in class that you wish to continue.',                                     width: '220px', isLong: true },
  { key: 'm7',                  label: 'STOP: Describe 1-2 things you wish would stop in class.',                                                             width: '200px', isLong: true },
  { key: 'm8',                  label: 'START: Describe 1-2 things you would like the Faculty to start doing.',                                               width: '200px', isLong: true },
  { key: 'm9',                  label: 'Would you like to share any other feedback for the faculty?',                                                         width: '200px', isLong: true },
  { key: 'department_account_name', label: 'Department: Account Name',                                                                                       width: '160px' },
  { key: 'course_offering',     label: 'Course Offering ID',                                                                                                  width: '140px' },
];

// ─── Resolve which name slot a record matches for the logged-in faculty ───────
function resolveMatchedName(record, facultyName) {
  if (!facultyName) return record.primary_faculty_full_name || '—';
  const slots = [
    record.primary_faculty_full_name,
    record.secondary_faculty_full_name,
    record.third_faculty_full_name,
    record.fourth_faculty_full_name,
  ];
  const match = slots.find(
    n => n && n.toLowerCase() === facultyName.toLowerCase()
  );
  return match || record.primary_faculty_full_name || '—';
}

// ─── Main component ───────────────────────────────────────────────────────────
function VisitingFacultyMidTermFeedback() {
  const user = authService.getCurrentUser();
  const isAdmin = user?.role === 'admin';

  // ── State ──────────────────────────────────────────────────────────────────
  const [feedbackData, setFeedbackData] = useState({ data: [], total: 0, page: 1, pages: 1, questions: [], facultyName: '' });
  const [isLoading, setIsLoading]       = useState(true);
  const [currentPage, setCurrentPage]   = useState(1);

  // Filters
  const [courseFilter, setCourseFilter]   = useState('');
  const [deptFilter, setDeptFilter]       = useState('');
  const [adminFacultyName, setAdminFacultyName] = useState('');
  const [adminFacultyInput, setAdminFacultyInput] = useState(''); // debounce source

  // Filter dropdown options
  const [filterOptions, setFilterOptions] = useState({ courseOfferings: [], departments: [], visitingFaculties: [] });
  const [filterOptionsLoading, setFilterOptionsLoading] = useState(false);

  // Detail modal
  const [selectedRow, setSelectedRow] = useState(null);
  const { isOpen: isDetailOpen, onOpen: onDetailOpen, onClose: onDetailClose } = useDisclosure();

  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });

  // ── Theme ──────────────────────────────────────────────────────────────────
  const bgColor     = useColorModeValue('white', 'gray.800');
  const textColor   = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const titleColor  = useColorModeValue('gray.700', 'white');
  const hoverBg     = useColorModeValue('gray.50', 'gray.700');
  const gradientBg  = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const filterBg    = useColorModeValue('blue.50', 'gray.700');
  const tagColorScheme = useColorModeValue('blue', 'purple');

  // ── Debounce admin faculty name input ─────────────────────────────────────
  const debounceRef = useRef(null);
  useEffect(() => {
    if (!isAdmin) return;
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setAdminFacultyName(adminFacultyInput);
      setCurrentPage(1);
    }, 500);
    return () => clearTimeout(debounceRef.current);
  }, [adminFacultyInput, isAdmin]);

  // ── Reset page on filter change ────────────────────────────────────────────
  useEffect(() => { setCurrentPage(1); }, [courseFilter, deptFilter, adminFacultyName]);

  // ── Fetch filter options ───────────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      setFilterOptionsLoading(true);
      try {
        const opts = await visitingFacultyMidTermFeedbackService.getFilterValues(
          isAdmin ? adminFacultyName : ''
        );
        setFilterOptions(opts || { courseOfferings: [], departments: [], visitingFaculties: [] });
      } catch (err) {
        console.error('Failed to load filter options:', err);
      } finally {
        setFilterOptionsLoading(false);
      }
    };
    load();
  }, [adminFacultyName, isAdmin]);

  // ── Fetch main data ────────────────────────────────────────────────────────
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const filters = {};
        if (courseFilter) filters.course_offering = courseFilter;
        if (deptFilter)   filters.department_account_name = deptFilter;

        let result;
        if (isAdmin) {
          result = await visitingFacultyMidTermFeedbackService.getAdminFeedback(
            adminFacultyName, currentPage, 100, filters
          );
        } else {
          result = await visitingFacultyMidTermFeedbackService.getMyFeedback(
            currentPage, 100, filters
          );
        }
        setFeedbackData(result || { data: [], total: 0, page: 1, pages: 1, questions: [], facultyName: '' });
      } catch (err) {
        toast({
          title: 'Error loading feedback',
          description: err.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [currentPage, courseFilter, deptFilter, adminFacultyName, isAdmin, toast]);

  // ── Pagination ─────────────────────────────────────────────────────────────
  const goToPrev = () => { if (currentPage > 1) setCurrentPage(p => p - 1); };
  const goToNext = () => { if (currentPage < feedbackData.pages) setCurrentPage(p => p + 1); };

  // ── Clear filters ──────────────────────────────────────────────────────────
  const clearFilters = () => {
    setCourseFilter('');
    setDeptFilter('');
    if (isAdmin) { setAdminFacultyInput(''); setAdminFacultyName(''); }
  };
  const hasFilters = courseFilter !== '' || deptFilter !== '' || (isAdmin && adminFacultyName !== '');

  // ── Cell value for a record ────────────────────────────────────────────────
  const getCellValue = useCallback((record, colKey) => {
    if (colKey === '_matched_name') {
      return resolveMatchedName(record, feedbackData.facultyName);
    }
    return record[colKey] ?? '—';
  }, [feedbackData.facultyName]);

  // ── Table header ──────────────────────────────────────────────────────────
  const fixedHeaderContent = useCallback(() => (
    <Tr bg={gradientBg}>
      {COLUMNS.map((col, i) => (
        <Th
          key={col.key}
          color="white"
          borderRight={i < COLUMNS.length - 1 ? '1px solid rgba(255,255,255,0.3)' : 'none'}
          minW={col.width}
          maxW={col.width}
          whiteSpace="normal"
          p={2}
        >
          <Text color="white" fontSize="xs" lineHeight="1.3">
            {col.label}
          </Text>
        </Th>
      ))}
    </Tr>
  ), [gradientBg]);

  // ── Table body row ─────────────────────────────────────────────────────────
  const itemContent = useCallback((index, record) => (
    <>
      {COLUMNS.map((col, i) => {
        const value = getCellValue(record, col.key);
        return (
          <Td
            key={col.key}
            borderColor={borderColor}
            borderRight={i < COLUMNS.length - 1 ? '1px solid' : 'none'}
            borderRightColor={borderColor}
            minW={col.width}
            maxW={col.width}
            p={2}
            verticalAlign="top"
          >
            <Text
              fontSize="xs"
              color={textColor}
              whiteSpace={col.isLong ? 'normal' : 'nowrap'}
              overflow={col.isLong ? 'visible' : 'hidden'}
              textOverflow={col.isLong ? 'clip' : 'ellipsis'}
              lineHeight="1.4"
              maxH={col.isLong ? '80px' : 'none'}
              overflowY={col.isLong ? 'hidden' : 'visible'}
            >
              {String(value)}
            </Text>
          </Td>
        );
      })}
    </>
  ), [getCellValue, borderColor, textColor]);

  // ── Row click → detail modal ───────────────────────────────────────────────
  const handleRowClick = useCallback((record) => {
    setSelectedRow(record);
    onDetailOpen();
  }, [onDetailOpen]);

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        {/* ── Page header ── */}
        <Box px={6} py={4}>
          <Flex justify="space-between" align="flex-start" mb={4} wrap="wrap" gap={3}>
            <Box>
              {isLoading ? (
                <>
                  <Skeleton height="32px" width="320px" mb={2} />
                  <Skeleton height="20px" width="240px" />
                </>
              ) : (
                <>
                  <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                    {isAdmin ? 'Visiting Faculty – Mid-Term Feedback' : 'My Mid-Term Course Feedback'}
                  </Text>
                  <HStack spacing={2} mt={1} flexWrap="wrap">
                    <Text color={textColor} fontSize="sm">
                      {isAdmin
                        ? `Showing visiting faculty feedback records`
                        : `Feedback records for: `}
                    </Text>
                    {!isAdmin && feedbackData.facultyName && (
                      <Badge colorScheme="blue" fontSize="sm" px={2} py={0.5} borderRadius="md">
                        {feedbackData.facultyName}
                      </Badge>
                    )}
                  </HStack>
                </>
              )}
            </Box>

            {/* Pagination (top-right) */}
            {!isLoading && (
              <ButtonGroup isAttached size="sm">
                <IconButton
                  icon={<ChevronLeftIcon className="h-4 w-4" />}
                  onClick={goToPrev}
                  isDisabled={currentPage === 1}
                  aria-label="Previous page"
                />
                <Button minWidth="110px" size="sm">
                  Page {currentPage} of {feedbackData.pages}
                </Button>
                <IconButton
                  icon={<ChevronRightIcon className="h-4 w-4" />}
                  onClick={goToNext}
                  isDisabled={currentPage === feedbackData.pages}
                  aria-label="Next page"
                />
              </ButtonGroup>
            )}
          </Flex>

          {/* ── Filter bar ── */}
          <Box bg={filterBg} borderRadius="lg" p={4} mb={4}>
            <Flex align="center" mb={2} gap={2}>
              <FunnelIcon className="h-4 w-4" style={{ color: '#3b82f6' }} />
              <Text fontSize="sm" fontWeight="semibold" color="blue.600">Filters</Text>
              {hasFilters && (
                <Tooltip label="Clear all filters" hasArrow>
                  <IconButton
                    icon={<XMarkIcon className="h-4 w-4" />}
                    size="xs"
                    variant="ghost"
                    colorScheme="red"
                    onClick={clearFilters}
                    aria-label="Clear filters"
                  />
                </Tooltip>
              )}
            </Flex>

            <Stack direction={['column', 'row']} spacing={3} flexWrap="wrap">
              {/* Admin: faculty name selector */}
              {isAdmin && (
                <Box minW="220px" flex="1">
                  <Text fontSize="xs" fontWeight="medium" color={textColor} mb={1}>
                    Faculty Name
                  </Text>
                  {filterOptionsLoading ? (
                    <Skeleton height="36px" borderRadius="md" />
                  ) : (
                    <Select
                      placeholder="All visiting faculty"
                      size="sm"
                      value={adminFacultyInput}
                      onChange={e => setAdminFacultyInput(e.target.value)}
                      bg="white"
                    >
                      {filterOptions.visitingFaculties.map(name => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </Select>
                  )}
                </Box>
              )}

              {/* Course Offering filter */}
              <Box minW="200px" flex="1">
                <Text fontSize="xs" fontWeight="medium" color={textColor} mb={1}>
                  Course Offering
                </Text>
                {filterOptionsLoading ? (
                  <Skeleton height="36px" borderRadius="md" />
                ) : (
                  <Select
                    placeholder="All courses"
                    size="sm"
                    value={courseFilter}
                    onChange={e => setCourseFilter(e.target.value)}
                    bg="white"
                  >
                    {filterOptions.courseOfferings.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </Select>
                )}
              </Box>

              {/* Department filter */}
              <Box minW="200px" flex="1">
                <Text fontSize="xs" fontWeight="medium" color={textColor} mb={1}>
                  Department
                </Text>
                {filterOptionsLoading ? (
                  <Skeleton height="36px" borderRadius="md" />
                ) : (
                  <Select
                    placeholder="All departments"
                    size="sm"
                    value={deptFilter}
                    onChange={e => setDeptFilter(e.target.value)}
                    bg="white"
                  >
                    {filterOptions.departments.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </Select>
                )}
              </Box>
            </Stack>

            {/* Active filters as tags */}
            {hasFilters && (
              <Flex mt={3} gap={2} flexWrap="wrap">
                {isAdmin && adminFacultyName && (
                  <Tag size="sm" colorScheme={tagColorScheme} borderRadius="full">
                    <TagLabel>Faculty: {adminFacultyName}</TagLabel>
                    <TagCloseButton onClick={() => { setAdminFacultyInput(''); setAdminFacultyName(''); }} />
                  </Tag>
                )}
                {courseFilter && (
                  <Tag size="sm" colorScheme={tagColorScheme} borderRadius="full">
                    <TagLabel>Course: {courseFilter}</TagLabel>
                    <TagCloseButton onClick={() => setCourseFilter('')} />
                  </Tag>
                )}
                {deptFilter && (
                  <Tag size="sm" colorScheme={tagColorScheme} borderRadius="full">
                    <TagLabel>Dept: {deptFilter}</TagLabel>
                    <TagCloseButton onClick={() => setDeptFilter('')} />
                  </Tag>
                )}
              </Flex>
            )}
          </Box>

          <Text color={textColor} fontSize="sm" mb={2}>
            {isLoading
              ? <Skeleton height="18px" width="200px" display="inline-block" />
              : `Showing ${feedbackData.data.length} of ${feedbackData.total} records`}
          </Text>
        </Box>

        {/* ── Table / Mobile cards ── */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Table size="sm">
                  <Thead>
                    <Tr bg={gradientBg}>
                      {COLUMNS.map(c => (
                        <Th key={c.key} color="white" minW={c.width}>
                          <Skeleton height="16px" width="80%" />
                        </Th>
                      ))}
                    </Tr>
                  </Thead>
                  <Tbody>
                    {[...Array(8)].map((_, i) => <SkeletonRow key={i} numColumns={COLUMNS.length} />)}
                  </Tbody>
                </Table>
              ) : (
                <TableVirtuoso
                  data={feedbackData.data || []}
                  style={{ height: 'calc(100vh - 340px)' }}
                  components={{
                    Table: ({ style, ...props }) => (
                      <Table {...props} size="sm" style={{ ...style }} />
                    ),
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => (
                      <Tr
                        {...props}
                        _hover={{ bg: hoverBg, cursor: 'pointer' }}
                        onDoubleClick={() => handleRowClick(record)}
                        onClick={() => handleRowClick(record)}
                      />
                    ),
                    TableBody: React.forwardRef(({ ...props }, ref) => (
                      <Tbody {...props} ref={ref} />
                    )),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={COLUMNS.length} textAlign="center" py={12} borderColor={borderColor}>
                          <VStack spacing={2}>
                            <UserCircleIcon className="h-10 w-10" style={{ color: '#9ca3af' }} />
                            <Text color={textColor} fontSize="md">No feedback records found</Text>
                            {!isAdmin && (
                              <Text color={textColor} fontSize="sm">
                                No mid-term feedback is linked to your faculty name yet.
                              </Text>
                            )}
                          </VStack>
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={fixedHeaderContent}
                  itemContent={itemContent}
                />
              )}
            </Box>
          ) : (
            /* ── Mobile card view ── */
            <Stack spacing={4} px={4} py={2}>
              {isLoading ? (
                [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
              ) : feedbackData.data.length === 0 ? (
                <VStack py={8} spacing={2}>
                  <UserCircleIcon className="h-10 w-10" style={{ color: '#9ca3af' }} />
                  <Text color={textColor}>No feedback records found</Text>
                </VStack>
              ) : (
                feedbackData.data.map((record, idx) => (
                  <Card
                    key={record.id ?? idx}
                    bg={bgColor}
                    p={4}
                    borderRadius="lg"
                    border="1px solid"
                    borderColor={borderColor}
                    _hover={{ shadow: 'md', cursor: 'pointer' }}
                    onClick={() => handleRowClick(record)}
                  >
                    <VStack align="start" spacing={2}>
                      <HStack justify="space-between" w="100%">
                        <Text fontWeight="bold" fontSize="sm" color={titleColor} noOfLines={1}>
                          {resolveMatchedName(record, feedbackData.facultyName)}
                        </Text>
                        <Badge colorScheme="blue" fontSize="xs">
                          {record.course_offering || '—'}
                        </Badge>
                      </HStack>
                      <Text fontSize="xs" color={textColor}>
                        Dept: {record.department_account_name || '—'}
                      </Text>
                      <Divider />
                      <Text fontSize="xs" color={textColor} noOfLines={2}>
                        <strong>KEEP:</strong> {record.m6 || '—'}
                      </Text>
                      <Text fontSize="xs" color={textColor} noOfLines={2}>
                        <strong>STOP:</strong> {record.m7 || '—'}
                      </Text>
                      <Text fontSize="xs" color={textColor} noOfLines={2}>
                        <strong>START:</strong> {record.m8 || '—'}
                      </Text>
                      <Button
                        size="xs"
                        leftIcon={<EyeIcon className="h-3 w-3" />}
                        variant="outline"
                        colorScheme="blue"
                        onClick={e => { e.stopPropagation(); handleRowClick(record); }}
                      >
                        View All
                      </Button>
                    </VStack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>

        {/* Bottom pagination */}
        {!isLoading && feedbackData.pages > 1 && (
          <Flex justify="center" py={4}>
            <ButtonGroup isAttached size="sm">
              <IconButton
                icon={<ChevronLeftIcon className="h-4 w-4" />}
                onClick={goToPrev}
                isDisabled={currentPage === 1}
                aria-label="Previous page"
              />
              <Button minWidth="120px" size="sm">
                Page {currentPage} of {feedbackData.pages}
              </Button>
              <IconButton
                icon={<ChevronRightIcon className="h-4 w-4" />}
                onClick={goToNext}
                isDisabled={currentPage === feedbackData.pages}
                aria-label="Next page"
              />
            </ButtonGroup>
          </Flex>
        )}
      </Card>

      {/* ── Detail modal (double-click / click any row) ── */}
      <Modal isOpen={isDetailOpen} onClose={onDetailClose} size="4xl" blockScrollOnMount={false} scrollBehavior="inside">
        <ModalOverlay />
        <ModalContent maxH="85vh">
          <ModalHeader>
            <HStack spacing={3}>
              <Text>Feedback Detail</Text>
              {selectedRow && (
                <Badge colorScheme="blue">
                  {selectedRow.course_offering || '—'}
                </Badge>
              )}
            </HStack>
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody pb={6}>
            {selectedRow && (
              <VStack align="stretch" spacing={4}>
                {/* Identity row */}
                <Flex gap={4} flexWrap="wrap">
                  <Box flex="1" minW="200px" p={3} bg={filterBg} borderRadius="md">
                    <Text fontSize="xs" fontWeight="bold" color="blue.600" mb={1}>Faculty</Text>
                    <Text fontSize="sm">{resolveMatchedName(selectedRow, feedbackData.facultyName)}</Text>
                  </Box>
                  <Box flex="1" minW="200px" p={3} bg={filterBg} borderRadius="md">
                    <Text fontSize="xs" fontWeight="bold" color="blue.600" mb={1}>Course Offering ID</Text>
                    <Text fontSize="sm">{selectedRow.course_offering || '—'}</Text>
                  </Box>
                  <Box flex="1" minW="200px" p={3} bg={filterBg} borderRadius="md">
                    <Text fontSize="xs" fontWeight="bold" color="blue.600" mb={1}>Department</Text>
                    <Text fontSize="sm">{selectedRow.department_account_name || '—'}</Text>
                  </Box>
                </Flex>

                <Divider />

                {/* All questions */}
                {COLUMNS.filter(c => c.key.startsWith('m')).map((col) => (
                  <Box key={col.key}>
                    <Text fontSize="xs" fontWeight="semibold" color="blue.500" mb={1}>
                      {col.label}
                    </Text>
                    <Box
                      p={3}
                      bg={useColorModeValue('gray.50', 'gray.700')}
                      borderRadius="md"
                      border="1px solid"
                      borderColor={borderColor}
                      minH="40px"
                    >
                      <Text fontSize="sm" color={textColor} whiteSpace="pre-wrap">
                        {selectedRow[col.key] || '—'}
                      </Text>
                    </Box>
                  </Box>
                ))}
              </VStack>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default VisitingFacultyMidTermFeedback;
