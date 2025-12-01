// src/pages/SportsAttendanceDashboard.jsx
import React, { useState, useEffect } from 'react';
import {
  Box,
  Card,
  CardBody,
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
  Heading,
  Input,
  InputGroup,
  InputLeftElement,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  Checkbox,
  Spinner,
  Tooltip,
  Flex,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  useToast,
  SimpleGrid,
  Badge,
} from '@chakra-ui/react';
import {
  CalendarIcon,
  FunnelIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { sportsAttendanceService } from '../services/sportsAttendanceService';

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

// Attendance Calendar Modal
const AttendanceCalendar = ({ studentDetails, isOpen, onClose }) => {
  if (!studentDetails || !studentDetails.calendar || studentDetails.calendar.length === 0) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} size="xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>No Attendance Data</ModalHeader>
          <ModalCloseButton />
          <ModalBody>No attendance records found for this student.</ModalBody>
        </ModalContent>
      </Modal>
    );
  }

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const getDaysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year, month) => new Date(year, month, 1).getDay();

  const renderMonthCalendar = (sport, dates, year, month) => {
    const monthDates = Object.keys(dates).filter(dateStr => {
      const [d, m, y] = dateStr.split('-').map(Number);
      return y === year && m - 1 === month;
    });
    if (monthDates.length === 0) return null;

    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);
    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      days.push(day);
    }

    return (
      <Box key={`${year}-${month}`} mb={4} border={`2px solid ${sport.color}`} borderRadius="md" p={2} bg="gray.50">
        <Heading size="xs" mb={1} textAlign="center" color="gray.700">
          {monthNames[month]} {year} - {sport.title}
        </Heading>
        <SimpleGrid columns={7} spacing={0.5} textAlign="center">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
            <Text key={day} fontWeight="bold" color="gray.600" fontSize="xs">
              {day}
            </Text>
          ))}
          {days.map((day, idx) => {
            if (day === null) {
              return <Box key={idx} h={4} />;
            }
            const dateStr = `${String(day).padStart(2, '0')}-${String(month + 1).padStart(2, '0')}-${year}`;
            const dateData = dates[dateStr];
            const bgColor = dateData ? (dateData.attendance === 'P' ? 'green.100' : 'gray.100') : 'transparent';
            const textColor = dateData ? (dateData.attendance === 'P' ? 'green.700' : 'gray.500') : 'gray.300';
            const badge = (
              <Badge
                variant="subtle"
                colorScheme={dateData ? (dateData.attendance === 'P' ? 'green' : 'gray') : 'gray'}
                py={0.5}
                px={1}
                borderRadius="md"
                fontSize="xs"
                bg={bgColor}
                color={textColor}
              >
                {day}
                {dateData && ` (${dateData.attendance})`}
              </Badge>
            );
            if (!dateData) {
              return badge;
            }
            return (
              <Tooltip
                key={idx}
                label={`${dateStr}: ${dateData.weekday}, ${dateData.punchtime || 'No Punch'}, ${dateData.attendance}`}
                hasArrow
                placement="top"
                bg="gray.700"
                color="white"
                fontSize="xs"
              >
                {badge}
              </Tooltip>
            );
          })}
        </SimpleGrid>
      </Box>
    );
  };

  const allMonths = {};
  studentDetails.calendar.forEach(sport => {
    Object.keys(sport.dates).forEach(dateStr => {
      const [d, m, y] = dateStr.split('-').map(Number);
      const monthKey = `${y}-${m}`;
      if (!allMonths[monthKey]) allMonths[monthKey] = { year: y, month: m - 1 };
    });
  });
  const uniqueMonths = Object.values(allMonths).sort((a, b) => a.year - b.year || a.month - b.month);

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{studentDetails.student_name} - Attendance Calendar</ModalHeader>
        <ModalCloseButton />
        <ModalBody p={6} overflowY="auto" maxH="70vh">
          <VStack spacing={4} align="stretch">
            {uniqueMonths.map(({ year, month }) => (
              <Box key={`${year}-${month}`}>
                <Heading size="sm" mb={3} textAlign="center" color="gray.600">
                  {monthNames[month]} {year}
                </Heading>
                {studentDetails.calendar.map(sport => (
                  <Box key={sport.title}>
                    {renderMonthCalendar(sport, sport.dates, year, month)}
                  </Box>
                ))}
              </Box>
            ))}
          </VStack>
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

// Filters Modal (Pivot-like)
const FiltersModal = ({ isOpen, onClose, filters, onApply, onClear }) => {
  const [localFilters, setLocalFilters] = useState({
    course_codes: [],
    sections: [],
    academic_years: [],
    sport_names: [],
    terms: [],
    search: '',
  });
  const [filterOptions, setFilterOptions] = useState({});

  useEffect(() => {
    const fetchFilters = async () => {
      try {
        const options = await sportsAttendanceService.getFilters(localFilters.search);
        setFilterOptions(options);
      } catch (error) {
        console.error('Error fetching filters:', error);
      }
    };
    if (isOpen) fetchFilters();
  }, [isOpen, localFilters.search]);

  const handleCheckboxChange = (type, value) => {
    setLocalFilters(prev => ({
      ...prev,
      [type]: prev[type].includes(value)
        ? prev[type].filter(v => v !== value)
        : [...prev[type], value],
    }));
  };

  const applyFilters = () => {
    onApply(localFilters);
    onClose();
  };

  const clearFilters = () => {
    setLocalFilters({ course_codes: [], sections: [], academic_years: [], sport_names: [], terms: [], search: '' });
    onClear();
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="4xl">
      <ModalOverlay />
      <ModalContent maxH="80vh" overflowY="auto">
        <ModalHeader>Pivot Filters - Select Multiple Criteria</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <Tabs>
            <TabList>
              <Tab>Course Code</Tab>
              <Tab>Section</Tab>
              <Tab>Academic Year</Tab>
              <Tab>Sport Name</Tab>
              <Tab>Term</Tab>
            </TabList>
            <TabPanels>
              <TabPanel>
                <Input
                  placeholder="Search Course Codes..."
                  value={localFilters.search}
                  onChange={e => setLocalFilters(prev => ({ ...prev, search: e.target.value }))}
                  mb={4}
                />
                <VStack align="start" spacing={2} maxH="300px" overflowY="auto">
                  {filterOptions.course_codes?.map(code => (
                    <Checkbox
                      key={code}
                      isChecked={localFilters.course_codes.includes(code)}
                      onChange={() => handleCheckboxChange('course_codes', code)}
                    >
                      {code}
                    </Checkbox>
                  ))}
                </VStack>
              </TabPanel>
              <TabPanel>
                <Input
                  placeholder="Search Sections..."
                  value={localFilters.search}
                  onChange={e => setLocalFilters(prev => ({ ...prev, search: e.target.value }))}
                  mb={4}
                />
                <VStack align="start" spacing={2} maxH="300px" overflowY="auto">
                  {filterOptions.sections?.map(sec => (
                    <Checkbox
                      key={sec}
                      isChecked={localFilters.sections.includes(sec)}
                      onChange={() => handleCheckboxChange('sections', sec)}
                    >
                      {sec}
                    </Checkbox>
                  ))}
                </VStack>
              </TabPanel>
              <TabPanel>
                <Input
                  placeholder="Search Academic Years..."
                  value={localFilters.search}
                  onChange={e => setLocalFilters(prev => ({ ...prev, search: e.target.value }))}
                  mb={4}
                />
                <VStack align="start" spacing={2} maxH="300px" overflowY="auto">
                  {filterOptions.academic_years?.map(year => (
                    <Checkbox
                      key={year}
                      isChecked={localFilters.academic_years.includes(year)}
                      onChange={() => handleCheckboxChange('academic_years', year)}
                    >
                      {year}
                    </Checkbox>
                  ))}
                </VStack>
              </TabPanel>
              <TabPanel>
                <Input
                  placeholder="Search Sport Names..."
                  value={localFilters.search}
                  onChange={e => setLocalFilters(prev => ({ ...prev, search: e.target.value }))}
                  mb={4}
                />
                <VStack align="start" spacing={2} maxH="300px" overflowY="auto">
                  {filterOptions.sport_names?.map(sport => (
                    <Checkbox
                      key={sport}
                      isChecked={localFilters.sport_names.includes(sport)}
                      onChange={() => handleCheckboxChange('sport_names', sport)}
                    >
                      {sport}
                    </Checkbox>
                  ))}
                </VStack>
              </TabPanel>
              <TabPanel>
                <Input
                  placeholder="Search Terms..."
                  value={localFilters.search}
                  onChange={e => setLocalFilters(prev => ({ ...prev, search: e.target.value }))}
                  mb={4}
                />
                <VStack align="start" spacing={2} maxH="300px" overflowY="auto">
                  {filterOptions.terms?.map(term => (
                    <Checkbox
                      key={term}
                      isChecked={localFilters.terms.includes(term)}
                      onChange={() => handleCheckboxChange('terms', term)}
                    >
                      {term}
                    </Checkbox>
                  ))}
                </VStack>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" onClick={clearFilters}>Clear All</Button>
          <Button colorScheme="blue" ml={3} onClick={applyFilters} isDisabled={false}>
            Apply Filters
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

function SportsAttendanceDashboard() {
  const [isLoading, setIsLoading] = useState(true);
  const [dashboardData, setDashboardData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [filters, setFilters] = useState({ page: 1, limit: 50, search: '', academic_year: '', section: '' });
  const [searchInput, setSearchInput] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const { isOpen: calendarOpen, onOpen: openCalendar, onClose: closeCalendar } = useDisclosure();
  const { isOpen: filtersOpen, onOpen: openFilters, onClose: closeFilters } = useDisclosure();
  const toast = useToast();
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const fetchDashboardData = async () => {
      setIsLoading(true);
      try {
        const data = await sportsAttendanceService.getDashboard(filters);
        setDashboardData(data);
      } catch (error) {
        toast({
          title: 'Error loading data',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        setIsLoading(false);
      }
    };
    fetchDashboardData();
  }, [filters, toast]);

  const handleCalendarClick = async (stuNum) => {
    try {
      const details = await sportsAttendanceService.getStudentDetails(stuNum);
      setSelectedStudent(details);
      openCalendar();
    } catch (error) {
      toast({
        title: 'Error loading calendar',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  const applyFilters = (localFilters) => {
    setFilters(prev => ({
      ...prev,
      ...localFilters,
      course_codes: localFilters.course_codes.join(','),
      sections: localFilters.sections.join(','),
      academic_years: localFilters.academic_years.join(','),
      sport_names: localFilters.sport_names.join(','),
      terms: localFilters.terms.join(','),
      page: 1,
    }));
  };

  const clearFilters = () => {
    setFilters({ page: 1, limit: 50, search: '', academic_year: '', section: '', course_codes: '', sections: '', academic_years: '', sport_names: '', terms: '' });
    setSearchInput('');
  };

  const goToPreviousPage = () => {
    if (filters.page > 1) {
      setFilters(prev => ({ ...prev, page: prev.page - 1 }));
    }
  };

  const goToNextPage = () => {
    if (filters.page < dashboardData.pages) {
      setFilters(prev => ({ ...prev, page: prev.page + 1 }));
    }
  };

  const renderStudentInfo = (student) => (
    <VStack align="start" spacing={0}>
      <Text fontSize="sm" fontWeight="medium" color={textColor}>{student.student_name}</Text>
      <Text fontSize="xs" color="gray.500">{student.stu_num}</Text>
    </VStack>
  );

  const renderCourses = (student) => (
    <VStack align="start" spacing={1}>
      {student.course_summaries?.map((course, idx) => (
        <Text key={idx} fontSize="xs" color="gray.600">
          {course.sports_course} | {course.coach_name}
        </Text>
      ))}
    </VStack>
  );

  const renderTerms = (student) => {
    const uniqueTerms = [...new Set(student.course_summaries?.map(c => c.term) || [])];
    return (
      <VStack align="start" spacing={1}>
        {uniqueTerms.map((term, idx) => (
          <Text key={idx} fontSize="xs" color="gray.600">{term}</Text>
        ))}
      </VStack>
    );
  };

  return (
    <Box p={8}>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          {/* Controls */}
          <Flex justify="space-between" align="center" mb={4}>
            <HStack spacing={2}>
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                <Input
                  placeholder="Search by Student ID or Name..."
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                />
              </InputGroup>
              <Popover>
                <PopoverTrigger>
                  <IconButton icon={<FunnelIcon className="h-5 w-5" />} variant="outline" aria-label="Filters" />
                </PopoverTrigger>
                <Portal>
                  <PopoverContent>
                    <PopoverArrow />
                    <PopoverBody>
                      <Button onClick={openFilters} size="sm">Advanced Pivot Filters</Button>
                    </PopoverBody>
                  </PopoverContent>
                </Portal>
              </Popover>
              {Object.values(filters).some(v => v && v !== '1' && v !== '50') && (
                <Tooltip label="Clear Filters">
                  <IconButton
                    icon={<XMarkIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={clearFilters}
                    aria-label="Clear filters"
                  />
                </Tooltip>
              )}
            </HStack>
            <HStack spacing={2}>
              <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} disabled={filters.page === 1} />
              <Text>Page {filters.page} of {dashboardData.pages}</Text>
              <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} disabled={filters.page === dashboardData.pages} />
            </HStack>
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${dashboardData.data.length} of ${dashboardData.total} records`}
          </Text>
        </Box>
        {/* Table */}
        <Box>
          {isLoading ? (
            <SkeletonTable rows={10} cols={4} />
          ) : (
            <Box overflowX="auto">
              <TableVirtuoso
                data={dashboardData.data || []}
                style={{ height: 'calc(100vh - 300px)' }}
                components={{
                  Table: ({ style, ...props }) => <ChakraTable {...props} style={{ ...style }} />,
                  TableHead: Thead,
                  TableRow: ({ item: student, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                  TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                  EmptyPlaceholder: () => (
                    <Tr>
                      <Td colSpan={4} textAlign="center" py={8}>
                        No records found
                      </Td>
                    </Tr>
                  ),
                }}
                fixedHeaderContent={() => (
                  <Tr bg={gradientBg}>
                    <Th color="white">Student</Th>
                    <Th color="white">Courses</Th>
                    <Th color="white">Term</Th>
                    <Th color="white">Actions</Th>
                  </Tr>
                )}
                itemContent={(index, student) => (
                  <>
                    <Td borderColor={borderColor}>
                      {renderStudentInfo(student)}
                    </Td>
                    <Td borderColor={borderColor}>
                      {renderCourses(student)}
                    </Td>
                    <Td borderColor={borderColor}>
                      {renderTerms(student)}
                    </Td>
                    <Td borderColor={borderColor}>
                      <Tooltip label="View Calendar">
                        <IconButton
                          icon={<CalendarIcon className="h-4 w-4" />}
                          variant="ghost"
                          colorScheme="blue"
                          size="sm"
                          onClick={() => handleCalendarClick(student.stu_num)}
                        />
                      </Tooltip>
                    </Td>
                  </>
                )}
              />
            </Box>
          )}
        </Box>
      </Card>

      {/* Modals */}
      <AttendanceCalendar
        studentDetails={selectedStudent}
        isOpen={calendarOpen}
        onClose={() => { closeCalendar(); setSelectedStudent(null); }}
      />
      <FiltersModal
        isOpen={filtersOpen}
        onClose={closeFilters}
        filters={filters}
        onApply={applyFilters}
        onClear={clearFilters}
      />
    </Box>
  );
}

export default SportsAttendanceDashboard;