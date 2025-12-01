// src/pages/SportsAttendanceDashboard.jsx
import React, { useState, useEffect } from 'react';
import { io } from "socket.io-client";
import { motion } from 'framer-motion';
import {
  Box,
  SimpleGrid,
  Card,
  CardBody,
  CardHeader,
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
  SkeletonText,
  SkeletonCircle,
  Badge,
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
} from '@chakra-ui/react';
import {
  UserGroupIcon,
  CheckCircleIcon,
  CalendarIcon,
  FunnelIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { Bar } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip as ChartTooltip, Legend } from 'chart.js';
import { TableVirtuoso } from 'react-virtuoso';
import PageHeader from '../components/layout/PageHeader';
import { sportsAttendanceService } from '../services/sportsAttendanceService';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, ChartTooltip, Legend);

const MotionCard = motion(Card);
const MotionTr = motion(Tr);

function StatCard({ title, stat, icon, color, isLoading }) {
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue(color, color);

  if (isLoading) {
    return (
      <MotionCard
        bg={bgColor}
        border="1px solid"
        borderColor="#304945"
        whileHover={{ y: -5 }}
        transition={{ duration: 0.2 }}
      >
        <CardBody>
          <HStack spacing={4}>
            <SkeletonCircle size="12" />
            <Box flex={1}>
              <SkeletonText mt="2" noOfLines={2} spacing="2" width="120px" />
            </Box>
          </HStack>
        </CardBody>
      </MotionCard>
    );
  }

  return (
    <MotionCard
      bg={bgColor}
      border="1px solid"
      borderColor="#304945"
      whileHover={{ y: -5 }}
      transition={{ duration: 0.2 }}
    >
      <CardBody>
        <HStack spacing={4}>
          <Box p={3} bg="gray.100" borderRadius="lg">
            <Icon as={icon} boxSize={6} color={color} />
          </Box>
          <Box flex={1}>
            <Text fontSize="sm" color={textColor}>{title}</Text>
            <Text fontSize="2xl" fontWeight="bold" color={textColor}>{stat}</Text>
          </Box>
        </HStack>
      </CardBody>
    </MotionCard>
  );
}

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

function SkeletonChart() {
  return (
    <Box height="300px" position="relative">
      <Box
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        bg="gray.50"
        borderRadius="md"
        overflow="hidden"
      >
        {[...Array(6)].map((_, i) => (
          <Box
            key={i}
            position="absolute"
            bottom="10%"
            left={`${15 + i * 12}%`}
            width="10%"
            height={`${30 + Math.random() * 50}%`}
            bg="gray.200"
            borderRadius="md"
            animation="pulse 2s infinite"
          />
        ))}
      </Box>
      <style jsx>{`
        @keyframes pulse {
          0%, 100% { opacity: 0.6; }
          50% { opacity: 1; }
        }
      `}</style>
    </Box>
  );
}

// Attendance Calendar Modal
const AttendanceCalendar = ({ studentDetails, isOpen, onClose }) => {
  if (!studentDetails || !studentDetails.calendar || studentDetails.calendar.length === 0) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} size="6xl" position="fixed">
        <ModalOverlay />
        <ModalContent maxH="90vh" overflow="hidden">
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
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);
    const monthDates = Object.keys(dates).filter(dateStr => {
      const [d, m, y] = dateStr.split('-').map(Number);
      return y === year && m - 1 === month;
    });
    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      days.push(day);
    }

    return (
      <Box key={`${year}-${month}`} mb={6} border={`2px solid ${sport.color}`} borderRadius="md" p={4} bg="gray.50">
        <Heading size="xs" mb={2} textAlign="center" color="gray.700">
          {monthNames[month]} {year} - {sport.title}
        </Heading>
        <SimpleGrid columns={7} spacing={1} textAlign="center">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
            <Text key={day} fontWeight="bold" color="gray.600" fontSize="xs">
              {day}
            </Text>
          ))}
          {days.map((day, idx) => {
            if (day === null) {
              return <Box key={idx} h={6} />;
            }
            const dateStr = `${String(day).padStart(2, '0')}-${String(month + 1).padStart(2, '0')}-${year}`;
            const dateData = dates[dateStr];
            const bgColor = dateData ? (dateData.attendance === 'P' ? 'green.100' : 'gray.100') : 'transparent';
            const textColor = dateData ? (dateData.attendance === 'P' ? 'green.700' : 'gray.500') : 'gray.300';
            const badge = (
              <Badge
                variant="subtle"
                colorScheme={dateData ? (dateData.attendance === 'P' ? 'green' : 'gray') : 'gray'}
                py={1}
                px={2}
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
                fontSize="sm"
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
    <Modal isOpen={isOpen} onClose={onClose} size="6xl" position="fixed">
      <ModalOverlay />
      <ModalContent maxH="90vh" overflow="hidden">
        <ModalHeader>{studentDetails.student_name} - Attendance Calendar</ModalHeader>
        <ModalCloseButton />
        <ModalBody p={6} overflowY="auto">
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
    setLocalFilters({ course_codes: [], sections: [], academic_years: [], sport_names: [], search: '' });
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
  const user = JSON.parse(localStorage.getItem('user'));
  const [isLoading, setIsLoading] = useState(true);
  const [dashboardData, setDashboardData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [overallStats, setOverallStats] = useState({ totalStudents: 0, totalSessions: 0, totalPresent: 0, overallPercentage: 0 });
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
        // Assume overall stats from cache or API
        const stats = await sportsAttendanceService.getOverallStats();
        setOverallStats(stats);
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
      page: 1,
    }));
  };

  const clearFilters = () => {
    setFilters({ page: 1, limit: 50, search: '', academic_year: '', section: '', course_codes: '', sections: '', academic_years: '', sport_names: '' });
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

  const renderStudentSummary = (student) => (
    <VStack align="start" spacing={1}>
      {student.course_summaries?.map((course, idx) => (
        <HStack key={idx} justify="space-between" w="full">
          <Text fontSize="xs" color="gray.500">{course.sports_course.split('-').pop()}</Text>
          <Badge colorScheme={course.summary.percentage >= 80 ? 'green' : course.summary.percentage >= 50 ? 'yellow' : 'red'}>
            {course.summary.percentage}%
          </Badge>
        </HStack>
      ))}
      <Text fontSize="xs" color="gray.600" fontStyle="italic">Overall: {student.overall_percentage || 0}%</Text>
    </VStack>
  );

  const chartData = {
    labels: ['Present', 'Absent'],
    datasets: [
      {
        data: [overallStats.totalPresent, overallStats.totalSessions - overallStats.totalPresent],
        backgroundColor: ['rgba(34, 197, 94, 0.6)', 'rgba(239, 68, 68, 0.6)'],
      },
    ],
  };

  const chartOptions = {
    maintainAspectRatio: false,
    responsive: true,
    plugins: { legend: { position: 'top' } },
    scales: { y: { beginAtZero: true } },
  };

  return (
    <Box p={8}>
      <PageHeader
        title={`Welcome back, ${user?.username || 'Admin'}`}
        description="Sports Attendance Dashboard - Interactive Overview"
      />

      {/* Stats Cards */}
      <SimpleGrid columns={{ base: 1, md: 2, lg: 4 }} spacing={6} mb={6}>
        <StatCard
          title="Total Students"
          stat={overallStats.totalStudents}
          icon={UserGroupIcon}
          color="#2563eb"
          isLoading={isLoading}
        />
        <StatCard
          title="Total Sessions"
          stat={overallStats.totalSessions}
          icon={UserGroupIcon}
          color="#10b981"
          isLoading={isLoading}
        />
        <StatCard
          title="Overall Attendance %"
          stat={`${overallStats.overallPercentage}%`}
          icon={CheckCircleIcon}
          color="#f97316"
          isLoading={isLoading}
        />
        <StatCard
          title="Active Sports"
          stat={new Set(dashboardData.data.map(s => s.course_summaries?.map(c => c.sports_course.split('-').pop())?.flat() || [])).size}
          icon={CalendarIcon}
          color="#6366f1"
          isLoading={isLoading}
        />
      </SimpleGrid>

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

      {/* Table */}
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <CardBody>
          {isLoading ? (
            <SkeletonTable rows={10} cols={4} />
          ) : (
            <Box overflowX="auto">
              <TableVirtuoso
                data={dashboardData.data || []}
                style={{ height: 'calc(100vh - 400px)' }}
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
                    <Th color="white">Student ID</Th>
                    <Th color="white">Student Name</Th>
                    <Th color="white">Courses & Summaries</Th>
                    <Th color="white">Actions</Th>
                  </Tr>
                )}
                itemContent={(index, student) => (
                  <>
                    <Td borderColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{student.stu_num}</Text>
                    </Td>
                    <Td borderColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{student.student_name}</Text>
                    </Td>
                    <Td borderColor={borderColor}>
                      {renderStudentSummary(student)}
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
        </CardBody>
      </Card>

      {/* Overall Chart */}
      <SimpleGrid columns={1} spacing={6} mt={6}>
        <MotionCard bg={bgColor} border="1px solid" borderColor={borderColor} whileHover={{ y: -5 }} transition={{ duration: 0.2 }}>
          <CardHeader>
            <Text fontSize="lg" fontWeight="bold" color={titleColor}>Overall Attendance Distribution</Text>
          </CardHeader>
          <CardBody>
            {isLoading ? <SkeletonChart /> : (
              <Box height="300px">
                <Bar data={chartData} options={chartOptions} />
              </Box>
            )}
          </CardBody>
        </MotionCard>
      </SimpleGrid>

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