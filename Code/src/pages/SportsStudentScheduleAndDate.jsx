// src/components/SportsStudentScheduleAndDate.jsx
import React, { useState, useEffect } from 'react';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  IconButton,
  useDisclosure,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  useBreakpointValue,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Stack,
  Spinner,
  Tooltip,
  HStack,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  VStack,
  Checkbox,
  Skeleton,
  Button,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  SimpleGrid,
  Badge,
  Heading,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon,
  FunnelIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CalendarIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { sportsStudentScheduleAndDateService } from '../services/sportsStudentScheduleAndDateService';
// Shimmer Animation
const Shimmer = () => (
  <Box
    position="absolute"
    top={0}
    left="-150%"
    height="100%"
    width="150%"
    background="linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)"
    animation="shimmer 2s infinite"
  />
);
const SkeletonRow = () => (
  <Tr>
    {[...Array(6)].map((_, i) => (
      <Td key={i} borderColor="gray.200">
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="20px" />
          <Shimmer />
        </Box>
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
      <Skeleton height="14px" width="50%" />
      <Skeleton height="32px" width="40px" borderRadius="full" />
    </VStack>
  </Card>
);
const formatTimeRange = (timeRange) => {
  if (!timeRange) return '';
  // Split flexibly on '-' with or without spaces
  const parts = timeRange.split(/\s*-\s*/).map(p => p.trim());
  const formatPart = (time) => {
    if (!time) return '';
    let [h, m = '00'] = time.split(':');
    h = h.padStart(2, '0');
    m = m.padEnd(2, '0');
    const hh = parseInt(h, 10);
    const ampm = hh >= 12 ? 'PM' : 'AM';
    return `${h}:${m} ${ampm}`;
  };
  if (parts.length === 2) {
    return `${formatPart(parts[0])} - ${formatPart(parts[1])}`;
  }
  return formatPart(parts[0]);
};
const formatCalendarTimeSlot = (timeSlot) => {
  if (!timeSlot) return '';
  const parts = timeSlot.split(/\s*-\s*/).map(p => p.trim());
  if (parts.length === 2) {
    let [startH, startM = '00'] = parts[0].split(':');
    startH = startH.padStart(2, '0');
    startM = startM.padEnd(2, '0');
    let [endH, endM = '00'] = parts[1].split(':');
    endH = endH.padStart(2, '0');
    endM = endM.padEnd(2, '0');
    const startHH = parseInt(startH, 10);
    const period = startHH >= 12 ? 'PM' : 'AM';
    return `${startH}:${startM}-${endH}:${endM} ${period}`;
  }
  return formatTimeRange(timeSlot);
};
const formatTerm = (term) => {
  const num = parseFloat(term);
  return isNaN(num) ? 'N/A' : Math.floor(num).toString();
};
// Calendar Component
const ScheduleCalendar = ({ schedule, studentName, isOpen, onClose }) => {
  if (!schedule || Object.keys(schedule).length === 0) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} size="xl" position="fixed">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>No Schedule Available</ModalHeader>
          <ModalCloseButton />
          <ModalBody>No scheduled dates found.</ModalBody>
        </ModalContent>
      </Modal>
    );
  }
  // Parse dates to extract unique months and build calendar data
  const allDates = [];
  const dateToTimeSlots = {};
  Object.entries(schedule).forEach(([timeSlot, dates]) => {
    dates.forEach(dateStr => {
      const [day, month, year] = dateStr.split('-').map(Number);
      allDates.push({ day, month: month - 1, year }); // JS months 0-indexed
      const key = `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${year}`;
      if (!dateToTimeSlots[key]) dateToTimeSlots[key] = [];
      dateToTimeSlots[key].push(timeSlot);
    });
  });
  const uniqueMonths = [...new Set(allDates.map(d => `${d.year}-${String(d.month + 1).padStart(2, '0')}`))].sort();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const getDaysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year, month) => new Date(year, month, 1).getDay();
  const renderMonthCalendar = (year, month) => {
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);
    const monthDates = allDates.filter(d => d.year === year && d.month === month).map(d => d.day);
    const days = [];
    // Empty cells for start
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    // Days of month
    for (let day = 1; day <= daysInMonth; day++) {
      days.push(day);
    }
    return (
      <Box key={`${year}-${month}`} mb={6}>
        <Heading size="sm" mb={3} textAlign="center" color={useColorModeValue('gray.700', 'white')}>
          {monthNames[month]} {year}
        </Heading>
        <SimpleGrid columns={7} spacing={1} textAlign="center">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
            <Text key={day} fontWeight="bold" color={useColorModeValue('gray.600', 'gray.300')} fontSize="xs">
              {day}
            </Text>
          ))}
          {days.map((day, idx) => {
            if (day === null) {
              return <Box key={idx} h={6} />;
            }
            const dateStr = `${String(day).padStart(2, '0')}-${String(month + 1).padStart(2, '0')}-${year}`;
            const timeSlotsForDay = dateToTimeSlots[dateStr] || [];
            const isScheduled = timeSlotsForDay.length > 0;
            const badge = (
              <Badge
                variant={isScheduled ? 'solid' : 'ghost'}
                colorScheme={isScheduled ? 'blue' : 'gray'}
                py={1}
                px={2}
                borderRadius="md"
                fontSize="xs"
                bg={isScheduled ? 'blue.500' : 'gray.200'}
                color={isScheduled ? 'white' : 'gray.600'}
                _dark={{
                  bg: isScheduled ? 'blue.600' : 'gray.700',
                  color: isScheduled ? 'white' : 'gray.300',
                }}
              >
                {day}
              </Badge>
            );
            if (!isScheduled) {
              return badge;
            }
            return (
              <Tooltip
                key={idx}
                label={timeSlotsForDay.map(formatCalendarTimeSlot).join('\n')}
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
  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" position="fixed">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{studentName} - Sports Schedule</ModalHeader>
        <ModalCloseButton />
        <ModalBody p={6} overflowY="auto" maxH="70vh">
          <VStack spacing={4} align="stretch">
            {uniqueMonths.map(m => {
              const [year, monthStr] = m.split('-');
              return renderMonthCalendar(Number(year), Number(monthStr) - 1);
            })}
          </VStack>
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
function SportsStudentScheduleAndDate() {
  const [scheduleData, setScheduleData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    coach_name: [], sports_course: [], day: [], date: [], term: [], time_slot: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [selectedRecord, setSelectedRecord] = useState(null);
  const { isOpen, onOpen, onClose } = useDisclosure();
  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');
  const filterableColumns = ['coach_name', 'sports_course', 'day', 'date', 'term', 'time_slot'];
  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => {
    setCurrentPage(1);
  }, [globalFilters, columnFilters, sortField, sortDir]);
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const filters = { ...globalFilters };
        for (const col in columnFilters) {
          if (columnFilters[col].length > 0) {
            filters[col] = columnFilters[col].join(',');
          }
        }
        const data = await sportsStudentScheduleAndDateService.getSportsStudentScheduleAndDate(currentPage, 100, filters, sortField, sortDir);
        setScheduleData(data);
      } catch (error) {
        toast({
          title: 'Error loading data',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        setIsLoading(false);
        setLoadingFilters({});
      }
    };
    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir, toast]);
  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
  const goToNextPage = () => { if (currentPage < scheduleData.pages) setCurrentPage(currentPage + 1); };
  const handleCheckboxChange = (column, val, isChecked) => {
    const valStr = String(val || '');
    setLoadingFilters(prev => ({
      ...prev,
      [column]: { ...prev[column], [valStr]: true }
    }));
    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(valStr)) current.push(valStr);
      } else {
        const index = current.indexOf(valStr);
        if (index > -1) current.splice(index, 1);
      }
      return { ...prev, [column]: current };
    });
  };
  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };
  const handleScheduleClick = (record) => {
    setSelectedRecord(record);
    onOpen();
  };
  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);
    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));
      const timer = setTimeout(async () => {
        try {
          const vals = await sportsStudentScheduleAndDateService.getUnique(column, filterText);
          const sorted = vals.sort((a, b) => ('' + a).localeCompare('' + b));
          setFilteredValues(sorted);
        } catch (error) {
          console.error(`Error fetching filtered unique for ${column}:`, error);
        }
      }, 300);
      return () => clearTimeout(timer);
    }, [filterText, column]);
    const handleSelectAll = () => {
      const loadObj = filteredValues.reduce((acc, val) => ({ ...acc, [String(val)]: true }), {});
      if (blanksMatch) loadObj[''] = true;
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      const fullFiltered = filteredValues.map(val => String(val));
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };
    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = current.reduce((acc, val) => ({ ...acc, [String(val)]: true }), {});
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };
    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
        <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
        <Input placeholder="Search" size="sm" value={filterText} onChange={e => setFilterText(e.target.value)} />
        <Flex justify="space-between" align="center">
          <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
          <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
          <Text fontSize="sm">{filteredValues.length + (blanksMatch ? 1 : 0)}</Text>
        </Flex>
        <Box height="150px" overflowY="auto" border="1px solid" borderColor="gray.200" borderRadius="md" p={1}>
          {blanksMatch && (
            <Flex align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes('')} onChange={e => handleCheckboxChange(column, '', e.target.checked)}>
                (Blanks)
              </Checkbox>
              {loadingFilters[column]?.[''] && <Spinner size="xs" ml="auto" />}
            </Flex>
          )}
          {filteredValues.map(val => (
            <Flex key={val} align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes(String(val))} onChange={e => handleCheckboxChange(column, val, e.target.checked)}>
                {val}
              </Checkbox>
              {loadingFilters[column]?.[String(val)] && <Spinner size="xs" ml="auto" />}
            </Flex>
          ))}
        </Box>
      </VStack>
    );
  };
  const renderFilterPopover = (column) => (
    <Popover placement="bottom-end">
      <PopoverTrigger>
        <IconButton icon={<FunnelIcon className="h-4 w-4" />} variant="ghost" size="sm" aria-label={`Filter ${column}`} />
      </PopoverTrigger>
      <Portal>
        <PopoverContent>
          <PopoverArrow />
          <PopoverBody>
            <FilterPopoverContent column={column} />
          </PopoverBody>
        </PopoverContent>
      </Portal>
    </Popover>
  );
  return (
    <Box p={8}>
      <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          {/* Header */}
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              {isLoading ? (
                <>
                  <Skeleton height="32px" width="280px" mb={2} />
                  <Skeleton height="20px" width="200px" />
                </>
              ) : (
                <>
                  <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                    Sports Schedule Per Student
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Manage sports student schedules
                  </Text>
                </>
              )}
            </Box>
          </Flex>
          {/* Controls */}
          <Flex justify="space-between" align="center" mb={4}>
            <HStack spacing={2}>
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                {isLoading ? (
                  <Skeleton height="40px" flex="1" />
                ) : (
                  <Input
                    placeholder="Search by student name or ID..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                )}
                {(!isLoading && searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
              </InputGroup>
              {hasFilters && !isLoading && (
                <Tooltip label="Clear all filters" hasArrow>
                  <IconButton
                    icon={<XMarkIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={() => setColumnFilters(initialColumnFilters)}
                    aria-label="Clear all filters"
                  />
                </Tooltip>
              )}
            </HStack>
            {isLoading ? (
              <Skeleton height="40px" width="200px" borderRadius="md" />
            ) : (
              <HStack spacing={2}>
                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} isDisabled={currentPage === 1} />
                <Text minWidth="100px" textAlign="center">Page {currentPage} of {scheduleData.pages}</Text>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === scheduleData.pages} />
              </HStack>
            )}
          </Flex>
          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${scheduleData.data.length} of ${scheduleData.total} records`}
          </Text>
        </Box>
        {/* Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Table>
                  <Thead>
                    <Tr bg={gradientBg}>
                      {[...Array(6)].map((_, i) => (
                        <Th key={i} color="white">
                          <Skeleton height="20px" width="80%" />
                        </Th>
                      ))}
                    </Tr>
                  </Thead>
                  <Tbody>
                    {[...Array(8)].map((_, i) => (
                      <SkeletonRow key={i} />
                    ))}
                  </Tbody>
                </Table>
              ) : (
                <TableVirtuoso
                  data={scheduleData.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={6} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Coach Name</Text>
                          {renderFilterPopover('coach_name')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Sports Course</Text>
                          {renderFilterPopover('sports_course')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Stu Num</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Student Name</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Term</Text>
                          {renderFilterPopover('term')}
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Time Slot</Text>
                          {renderFilterPopover('time_slot')}
                        </Flex>
                      </Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.coach_name || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.sports_course || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.stu_num || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.student_name || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{formatTerm(record.term)}</Text>
                      </Td>
                      <Td borderColor={borderColor}>
                        <Flex justify="space-between" align="center" width="100%">
                          <Text fontSize="sm" color={textColor}>{formatTimeRange(record.time_slot) || 'N/A'}</Text>
                          <Tooltip label="View Schedule">
                            <IconButton
                              icon={<CalendarIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="blue"
                              size="sm"
                              onClick={() => handleScheduleClick(record)}
                              aria-label="View Schedule"
                            />
                          </Tooltip>
                        </Flex>
                      </Td>
                    </>
                  )}
                />
              )}
            </Box>
          ) : (
            <Stack spacing={4} px={4} py={2}>
              {isLoading ? (
                [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
              ) : scheduleData.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                scheduleData.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="sm"><strong>Coach Name:</strong> {record.coach_name || 'N/A'}</Text>
                      <Text fontSize="sm"><strong>Sports Course:</strong> {record.sports_course || 'N/A'}</Text>
                      <Text fontSize="sm"><strong>Stu Num:</strong> {record.stu_num || 'N/A'}</Text>
                      <Text fontSize="sm"><strong>Student Name:</strong> {record.student_name || 'N/A'}</Text>
                      <Text fontSize="sm"><strong>Term:</strong> {formatTerm(record.term)}</Text>
                      <Text fontSize="sm"><strong>Time Slot:</strong> {formatTimeRange(record.time_slot) || 'N/A'}</Text>
                      <HStack justify="space-between" w="full">
                        <Text fontSize="sm"><strong>Schedule:</strong></Text>
                        <Tooltip label="View Schedule">
                          <IconButton
                            icon={<CalendarIcon className="h-4 w-4" />}
                            variant="ghost"
                            colorScheme="blue"
                            size="sm"
                            onClick={() => handleScheduleClick(record)}
                            aria-label="View Schedule"
                          />
                        </Tooltip>
                      </HStack>
                    </Stack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>
      </Card>
      {/* Schedule Modal */}
      <ScheduleCalendar 
        schedule={selectedRecord?.schedule} 
        studentName={selectedRecord?.student_name || 'Unknown Student'} 
        isOpen={isOpen} 
        onClose={() => { onClose(); setSelectedRecord(null); }} 
      />
    </Box>
  );
}
export default SportsStudentScheduleAndDate;