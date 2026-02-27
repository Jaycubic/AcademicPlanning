// src/components/AnnexureStudent.jsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import io from 'socket.io-client';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  IconButton,
  VStack,
  useDisclosure,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Stack,
  Spinner,
  Tooltip,
  HStack,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  FormControl,
  FormLabel,
  useBreakpointValue,
  Button,
  ButtonGroup,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  Checkbox,
  Skeleton,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  XMarkIcon,
  PlayIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso, Virtuoso } from 'react-virtuoso';
import { annexureStudentCoursesService } from '../services/annexureStudentCoursesService';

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
    {[...Array(13)].map((_, i) => (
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
      <Skeleton height="16px" width="60%" />
      <Skeleton height="14px" width="80%" />
      <Skeleton height="14px" width="70%" />
      <Skeleton height="14px" width="50%" />
      <Skeleton height="32px" width="40px" borderRadius="full" />
    </VStack>
  </Card>
);

function AnnexureStudent() {
  const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [editForm, setEditForm] = useState({
    student_id: '',
    student_name: '',
    batch: '',
    academic_year: '',
    semester: '',
    course_code: '',
    course_title: '',
    credits: '',
    year: '',
    attribute: '',
    department: '',
    area: '',
  });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    batch: [],
    academic_year: [],
    semester: [],
    course_code: [],
    year: [],
    attribute: [],
    department: [],
    area: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [uniqueValues, setUniqueValues] = useState({
    batch: [],
    academic_year: [],
    semester: [],
    course_code: [],
    year: [],
    attribute: [],
    department: [],
    area: [],
  });
  const [filterTexts, setFilterTexts] = useState({});
  const [isPopulating, setIsPopulating] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [criteria, setCriteria] = useState([]);
  const intervalRef = useRef(null);

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { isOpen: criteriaOpen, onOpen: criteriaOnOpen, onClose: criteriaOnClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  // Socket.io connection (assumes server emits to all clients; adjust namespace if needed)
  const socket = useMemo(
    () =>
      io(process.env.REACT_APP_SOCKET_URL || window.location.origin, {
        path: '/socket.io/',
        transports: ['websocket', 'polling'],
        autoConnect: true,
      }),
    []
  );

  const filterableColumns = ['batch', 'academic_year', 'semester', 'course_code', 'year', 'attribute', 'department', 'area'];

  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

  // Function to refresh data
  const refreshData = async () => {
    try {
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) {
          filters[col] = columnFilters[col].join(',');
        }
      }
      const refreshedData = await annexureStudentCoursesService.getAllAnnexureStudentCourses(currentPage, 100, filters, sortField, sortDir);
      setData(refreshedData);
    } catch (error) {
      console.error('Error refreshing data:', error);
    }
  };

  // Socket event listeners for real-time job notifications (primary notification mechanism)
  useEffect(() => {
    const handlePopulationCompleted = (data) => {
      if (data.jobId === jobId) {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        setIsPopulating(false);
        toast({
          title: 'Population Completed',
          description: 'Population done successfully. Please refresh the page to view updated data.',
          status: 'success',
          duration: 5000,
        });
      }
    };

    const handlePopulationFailed = (data) => {
      if (data.jobId === jobId) {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        setIsPopulating(false);
        toast({
          title: 'Population Failed',
          description: data.error || 'Population failed',
          status: 'error',
          duration: 5000,
        });
      }
    };

    socket.on('populationCompleted', handlePopulationCompleted);
    socket.on('populationFailed', handlePopulationFailed);

    return () => {
      socket.off('populationCompleted', handlePopulationCompleted);
      socket.off('populationFailed', handlePopulationFailed);
    };
  }, [jobId, socket, toast]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset page to 1 when filters or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [globalFilters, columnFilters, sortField, sortDir]);

  // Fetch unique values for filterable columns (initial load without search)
  useEffect(() => {
    const fetchUniques = async () => {
      const uniques = {};
      for (const col of filterableColumns) {
        try {
          uniques[col] = await annexureStudentCoursesService.getUnique(col);
        } catch (error) {
          console.error(`Error fetching unique for ${col}:`, error);
        }
      }
      setUniqueValues(uniques);
    };
    fetchUniques();
  }, []);

  // Fetch data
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
        const fetchedData = await annexureStudentCoursesService.getAllAnnexureStudentCourses(currentPage, 100, filters, sortField, sortDir);
        setData(fetchedData);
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

    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  // Handle edit click
  const handleEditClick = (record) => {
    setSelectedRecord(record);
    setEditForm({
      student_id: record.student_id || '',
      student_name: record.student_name || '',
      batch: record.batch || '',
      academic_year: record.academic_year || '',
      semester: record.semester || '',
      course_code: record.course_code || '',
      course_title: record.course_title || '',
      credits: record.credits || '',
      year: record.year || '',
      attribute: record.attribute || '',
      department: record.department || '',
      area: record.area || '',
    });
    onOpen();
  };

  // Handle form submit
  const handleSubmit = async () => {
    try {
      if (!selectedRecord?.id) {
        throw new Error('Invalid record ID');
      }
      const updated = await annexureStudentCoursesService.updateAnnexureStudentCourse(selectedRecord.id, editForm);
      const updatedData = {
        ...data,
        data: data.data.map(r => r.id === selectedRecord.id ? { ...r, ...updated.record } : r)
      };
      setData(updatedData);
      onClose();
      toast({
        title: 'Success',
        description: 'Record updated successfully',
        status: 'success',
        duration: 2000,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  // Pagination handlers
  const goToPreviousPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (currentPage < data.pages) setCurrentPage(currentPage + 1);
  };

  // Handle individual checkbox change
  const handleCheckboxChange = (column, val, isChecked) => {
    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      const valToUse = val || '';
      if (isChecked) {
        if (!current.includes(valToUse)) {
          current.push(valToUse);
        }
      } else {
        const index = current.indexOf(valToUse);
        if (index > -1) {
          current.splice(index, 1);
        }
      }
      return { ...prev, [column]: current };
    });
  };

  // Handle sort
  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };

  // Handle open criteria modal
  const handleOpenCriteria = async () => {
    try {
      const fetchedCriteria = await annexureStudentCoursesService.getCriteria();
      setCriteria(fetchedCriteria);
      criteriaOnOpen();
    } catch (error) {
      toast({
        title: 'Error',
        description: 'Failed to load criteria',
        status: 'error',
        duration: 3000,
      });
    }
  };

  // Handle criteria checkbox change
  const handleCriteriaChange = async (id, enabled) => {
    try {
      await annexureStudentCoursesService.updateCriteria(id, enabled);
      setCriteria(prev => prev.map(c => c.id === id ? { ...c, enabled } : c));
      toast({
        title: 'Success',
        description: 'Criteria updated',
        status: 'success',
        duration: 2000,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'Failed to update criteria',
        status: 'error',
        duration: 3000,
      });
    }
  };

  // Handle start population
  const handleStartPopulation = async () => {
    criteriaOnClose();
    setIsPopulating(true);
    try {
      const result = await annexureStudentCoursesService.populate();
      setJobId(result.jobId);
      toast({
        title: 'Success',
        description: 'Population job queued successfully. Job ID: ' + result.jobId,
        status: 'success',
        duration: 5000,
      });
      // Poll for status (backup to socket; socket is primary for immediate notification)
      const interval = setInterval(async () => {
        if (jobId) {
          try {
            const status = await annexureStudentCoursesService.getJobStatus(jobId);
            if (status.status === 'completed') {
              clearInterval(interval);
              intervalRef.current = null;
              // Socket should handle this, but fallback if needed
              if (isPopulating) {
                setIsPopulating(false);
                toast({
                  title: 'Population Completed',
                  description: 'Population done successfully. Please refresh the page to view updated data.',
                  status: 'success',
                  duration: 5000,
                });
              }
            } else if (status.status === 'failed') {
              clearInterval(interval);
              intervalRef.current = null;
              if (isPopulating) {
                setIsPopulating(false);
                toast({
                  title: 'Failed',
                  description: status.failedReason || 'Population failed',
                  status: 'error',
                  duration: 5000,
                });
              }
            }
          } catch (error) {
            console.error('Error checking job status:', error);
          }
        }
      }, 5000);
      intervalRef.current = interval;
    } catch (error) {
      setIsPopulating(false);
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      toast({
        title: 'Error',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  // Filter Popover Content Component
  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);

    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));

      const timer = setTimeout(async () => {
        try {
          const vals = await annexureStudentCoursesService.getUnique(column, filterText);
          const sorted = vals.sort((a, b) => {
            const aStr = '' + a;
            const bStr = '' + b;
            const aLc = aStr.toLowerCase();
            const bLc = bStr.toLowerCase();
            const aStarts = aLc.startsWith(lcFilter);
            const bStarts = bLc.startsWith(lcFilter);
            if (aStarts !== bStarts) return aStarts ? -1 : 1;
            return aStr.localeCompare(bStr);
          });
          setFilteredValues(sorted);
        } catch (error) {
          console.error(`Error fetching filtered unique for ${column}:`, error);
        }
      }, 300);

      return () => clearTimeout(timer);
    }, [filterText, column]);

    const handleSelectAll = () => {
      const fullFiltered = filteredValues.map(val => '' + val);
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
        <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
        <Input
          placeholder="Search"
          size="sm"
          value={filterText}
          onChange={e => setFilterText(e.target.value)}
        />
        <Flex justify="space-between" align="center">
          <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
          <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
          <Text fontSize="sm">{filteredValues.length + (blanksMatch ? 1 : 0)}</Text>
        </Flex>
        <Virtuoso
          style={{ height: '150px', width: '100%' }}
          data={[...(blanksMatch ? ['blank'] : []), ...filteredValues]}
          itemContent={(index, item) => {
            const isBlank = item === 'blank';
            const val = isBlank ? '' : item;
            const label = isBlank ? '(Blank)' : item;
            return (
              <Flex key={item} align="center" w="full" p={2}>
                <Checkbox
                  value={val}
                  isChecked={columnFilters[column]?.includes(val)}
                  onChange={e => handleCheckboxChange(column, val, e.target.checked)}
                >
                  {label}
                </Checkbox>
              </Flex>
            );
          }}
        />
      </VStack>
    );
  };

  // Render filter popover
  const renderFilterPopover = (column) => {
    return (
      <Popover placement="bottom-end">
        <PopoverTrigger>
          <IconButton
            icon={<FunnelIcon className="h-4 w-4" />}
            variant="ghost"
            size="sm"
            aria-label={`Filter ${column}`}
          />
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
  };

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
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
                    Allocated Courses Records
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Manage allocated courses records based on Major and Minor
                  </Text>
                </>
              )}
            </Box>

            <VStack align="flex-end" spacing={2}>
              <Tooltip label={isPopulating ? "Population in progress..." : "Populate Student Courses"} hasArrow>
                <IconButton
                  icon={<PlayIcon className="h-5 w-5" />}
                  onClick={handleOpenCriteria}
                  isDisabled={isPopulating}
                  aria-label="Populate Student Courses"
                />
              </Tooltip>
            </VStack>
          </Flex>

          {/* Search, Clear, and Pagination in one row */}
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
                    placeholder="Search records..."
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
              <ButtonGroup isAttached>
                <IconButton
                  icon={<ChevronLeftIcon className="h-5 w-5" />}
                  onClick={goToPreviousPage}
                  isDisabled={currentPage === 1}
                  aria-label="Previous page"
                />
                <Button minWidth="100px">
                  Page {currentPage} of {data.pages}
                </Button>
                <IconButton
                  icon={<ChevronRightIcon className="h-5 w-5" />}
                  onClick={goToNextPage}
                  isDisabled={currentPage === data.pages}
                  aria-label="Next page"
                />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${data.data.length} of ${data.total} records ${hasFilters && '(filtered)'}`}
          </Text>
        </Box>

        {/* Records Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Table>
                  <Thead>
                    <Tr bg={gradientBg}>
                      {[...Array(13)].map((_, i) => (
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
                  data={data.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={13} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        Student ID
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        Student Name
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Batch</Text>
                          {renderFilterPopover('batch')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Academic Year</Text>
                          {renderFilterPopover('academic_year')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Semester</Text>
                          {renderFilterPopover('semester')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Course Code</Text>
                          {renderFilterPopover('course_code')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        Course Title
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        Credits
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Year</Text>
                          {renderFilterPopover('year')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Attribute</Text>
                          {renderFilterPopover('attribute')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Department</Text>
                          {renderFilterPopover('department')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Area</Text>
                          {renderFilterPopover('area')}
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">
                        <Text color="white">Actions</Text>
                      </Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontFamily="mono" fontSize="sm" color={textColor}>
                          {record.student_id || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.student_name || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.batch || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.academic_year || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.semester || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.course_code || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.course_title || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.credits || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.year || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.attribute || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.department || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.area || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor}>
                        <HStack spacing={2}>
                          <Tooltip label="Edit record" hasArrow>
                            <IconButton
                              icon={<PencilSquareIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="blue"
                              size="sm"
                              onClick={() => handleEditClick(record)}
                            />
                          </Tooltip>
                        </HStack>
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
              ) : data.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                data.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontWeight="bold" color={textColor}>ID: {record.id}</Text>
                      <Text fontSize="sm" color={textColor}>Student ID: {record.student_id || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Student Name: {record.student_name || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Batch: {record.batch || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Academic Year: {record.academic_year || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Semester: {record.semester || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Course Code: {record.course_code || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Course Title: {record.course_title || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Credits: {record.credits || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Year: {record.year || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Attribute: {record.attribute || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Department: {record.department || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Area: {record.area || 'N/A'}</Text>
                      <HStack spacing={2}>
                        <IconButton
                          icon={<PencilSquareIcon className="h-4 w-4" />}
                          variant="outline"
                          colorScheme="blue"
                          size="sm"
                          onClick={() => handleEditClick(record)}
                        />
                      </HStack>
                    </Stack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>
      </Card>

      {/* Criteria Modal */}
      <Modal isOpen={criteriaOpen} onClose={criteriaOnClose}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Manage Population Criteria</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={3} align="stretch">
              {criteria.map((item) => (
                <Checkbox
                  key={item.id}
                  isChecked={item.enabled}
                  onChange={(e) => handleCriteriaChange(item.id, e.target.checked)}
                >
                  {item.academic_year}
                </Checkbox>
              ))}
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={criteriaOnClose}>
              Close
            </Button>
            <Button
              colorScheme="blue"
              onClick={handleStartPopulation}
              isDisabled={criteria.filter(c => c.enabled).length === 0}
            >
              Start Population
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Edit Modal */}
      <Modal isOpen={isOpen} onClose={onClose} size="xl">
        <ModalOverlay />
        <ModalContent maxH="90vh" overflowY="auto">
          <ModalHeader>Edit Annexure Student Course</ModalHeader>
          <ModalCloseButton />
          <ModalBody maxH="60vh" overflowY="auto">
            {selectedRecord && (
              <VStack spacing={4}>
                <Text fontWeight="bold">{selectedRecord.course_title}</Text>

                <FormControl>
                  <FormLabel>Student ID</FormLabel>
                  <Input
                    isReadOnly
                    value={editForm.student_id}
                    placeholder="Enter student ID"
                    bg="gray.50"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Student Name</FormLabel>
                  <Input
                    isReadOnly
                    value={editForm.student_name}
                    placeholder="Enter student name"
                    bg="gray.50"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Batch</FormLabel>
                  <Input
                    isReadOnly
                    value={editForm.batch}
                    placeholder="Enter batch"
                    bg="gray.50"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Academic Year</FormLabel>
                  <Input
                    value={editForm.academic_year}
                    onChange={e => setEditForm({ ...editForm, academic_year: e.target.value })}
                    placeholder="Enter academic year"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Semester</FormLabel>
                  <Input
                    value={editForm.semester}
                    onChange={e => setEditForm({ ...editForm, semester: e.target.value })}
                    placeholder="Enter semester"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Course Code</FormLabel>
                  <Input
                    value={editForm.course_code}
                    onChange={e => setEditForm({ ...editForm, course_code: e.target.value })}
                    placeholder="Enter course code"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Course Title</FormLabel>
                  <Input
                    value={editForm.course_title}
                    onChange={e => setEditForm({ ...editForm, course_title: e.target.value })}
                    placeholder="Enter course title"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Credits</FormLabel>
                  <Input
                    value={editForm.credits}
                    onChange={e => setEditForm({ ...editForm, credits: e.target.value })}
                    placeholder="Enter credits"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Year</FormLabel>
                  <Input
                    value={editForm.year}
                    onChange={e => setEditForm({ ...editForm, year: e.target.value })}
                    placeholder="Enter year"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Attribute</FormLabel>
                  <Input
                    value={editForm.attribute}
                    onChange={e => setEditForm({ ...editForm, attribute: e.target.value })}
                    placeholder="Enter attribute"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Department</FormLabel>
                  <Input
                    value={editForm.department}
                    onChange={e => setEditForm({ ...editForm, department: e.target.value })}
                    placeholder="Enter department"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Area</FormLabel>
                  <Input
                    value={editForm.area}
                    onChange={e => setEditForm({ ...editForm, area: e.target.value })}
                    placeholder="Enter area"
                  />
                </FormControl>
              </VStack>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={onClose}>
              Cancel
            </Button>
            <Button colorScheme="blue" onClick={handleSubmit}>
              Save Changes
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default AnnexureStudent;