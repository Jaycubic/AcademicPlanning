// src/components/AnnexureStudent.jsx
import React, { useState, useEffect } from 'react';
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
  CheckboxGroup,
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
import { TableVirtuoso } from 'react-virtuoso';
import { annexureStudentCoursesService } from '../services/annexureStudentCoursesService';

const SOCKET_URL = 'https://flameprogramoffice.in:5050'; // Adjust if needed

function AnnexureStudent() {
  const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [displayedData, setDisplayedData] = useState([]);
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
  const [clientColumnFilters, setClientColumnFilters] = useState(initialColumnFilters);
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
  const [loadingFilters, setLoadingFilters] = useState({});
  const [socket, setSocket] = useState(null);

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const filterableColumns = ['batch', 'academic_year', 'semester', 'course_code', 'year', 'attribute', 'department', 'area'];

  const hasFilters = Object.values(clientColumnFilters).some(arr => arr.length > 0);

  // Socket setup
  useEffect(() => {
    const newSocket = io(SOCKET_URL);
    setSocket(newSocket);

    newSocket.on('populationCompleted', (payload) => {
      console.log('Received population completed event:', payload);
      toast({
        title: 'Population Completed',
        description: payload.result?.message || 'Data refreshed automatically',
        status: 'success',
        duration: 3000,
      });
      // Reset to unfiltered page 1
      setSearchInput('');
      setClientColumnFilters(initialColumnFilters);
      setSortField('');
      setSortDir('');
      setCurrentPage(1);
    });

    newSocket.on('populationFailed', (payload) => {
      console.error('Population failed:', payload);
      toast({
        title: 'Population Failed',
        description: payload.error || 'Population failed',
        status: 'error',
        duration: 5000,
      });
    });

    return () => newSocket.close();
  }, []);

  // Function to refresh data
  const refreshData = async () => {
    try {
      const filters = { ...globalFilters };
      const refreshedData = await annexureStudentCoursesService.getAllAnnexureStudentCourses(currentPage, 100, filters);
      setData(refreshedData);
    } catch (error) {
      console.error('Error refreshing data:', error);
    }
  };

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset client filters and sort, and page to 1 when global search changes
  useEffect(() => {
    setClientColumnFilters(initialColumnFilters);
    setSortField('');
    setSortDir('');
    setCurrentPage(1);
  }, [globalFilters.search]);

  // Fetch unique values for filterable columns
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

  // Fetch data (server-side only for pagination and global search)
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const filters = { ...globalFilters };
        const fetchedData = await annexureStudentCoursesService.getAllAnnexureStudentCourses(currentPage, 100, filters);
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
  }, [currentPage, globalFilters.search]);

  // Apply client-side filters and sorting to fetched data for current page efficiency
  useEffect(() => {
    let processed = [...(data.data || [])];

    // Apply column filters (client-side, AND between columns, OR within column)
    const hasClientFilters = Object.values(clientColumnFilters).some(arr => arr.length > 0);
    if (hasClientFilters) {
      processed = processed.filter(record => {
        for (const [col, vals] of Object.entries(clientColumnFilters)) {
          if (vals.length === 0) continue;
          const recordVal = record[col] ?? '';
          const nonBlankVals = vals.filter(v => v !== '');
          const includesBlank = vals.includes('');
          let colMatches = false;
          if (nonBlankVals.length > 0 && nonBlankVals.includes(recordVal)) {
            colMatches = true;
          }
          if (includesBlank && (!recordVal || recordVal === '')) {
            colMatches = true;
          }
          if (!colMatches) return false;
        }
        return true;
      });
    }

    // Apply sorting (client-side)
    if (sortField && sortDir) {
      processed.sort((a, b) => {
        let aVal = a[sortField] ?? '';
        let bVal = b[sortField] ?? '';
        if (sortDir === 'DESC') [aVal, bVal] = [bVal, aVal];
        return aVal.localeCompare(bVal);
      });
    }

    setDisplayedData(processed);
  }, [data.data, clientColumnFilters, sortField, sortDir]);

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
    setLoadingFilters(prev => ({
      ...prev,
      [column]: {
        ...prev[column],
        [val || 'blank']: true,
      }
    }));

    setClientColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val)) {
          current.push(val);
        }
      } else {
        const index = current.indexOf(val);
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

  // Handle populate
  const handlePopulate = async () => {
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
      // Optionally poll for status (fallback, since socket will handle refresh)
      const interval = setInterval(async () => {
        if (jobId) {
          try {
            const status = await annexureStudentCoursesService.getJobStatus(jobId);
            if (status.status === 'completed') {
              clearInterval(interval);
              // Socket will handle the refresh, but fallback
              refreshData();
            } else if (status.status === 'failed') {
              clearInterval(interval);
              toast({
                title: 'Failed',
                description: status.failedReason || 'Population failed',
                status: 'error',
                duration: 5000,
              });
            }
          } catch (error) {
            console.error('Error checking job status:', error);
          }
        }
      }, 5000);
    } catch (error) {
      toast({
        title: 'Error',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsPopulating(false);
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
          const vals = uniqueValues[column] || [];
          const sorted = vals
            .filter(val => (val || '').toLowerCase().includes(lcFilter))
            .sort((a, b) => {
              const aStr = a || '';
              const bStr = b || '';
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
      const loadObj = {};
      filteredValues.forEach(item => {
        loadObj[String(item)] = true;
      });
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));

      const fullFiltered = [...filteredValues];
      if (blanksMatch) fullFiltered.push('');
      setClientColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      const current = clientColumnFilters[column] || [];
      const loadObj = {};
      current.forEach(val => {
        loadObj[val || 'blank'] = true;
      });
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));
      setClientColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    const data = [...(blanksMatch ? [''] : []), ...filteredValues];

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
          <Text fontSize="sm">{data.length}</Text>
        </Flex>
        <TableVirtuoso
          style={{ height: '150px', width: '100%' }}
          data={data}
          components={{
            Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
            TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
          }}
          itemContent={(index, val) => {
            const key = val || 'blank';
            return (
              <Tr key={key}>
                <Td>
                  <Flex align="center" w="full">
                    <Checkbox 
                      value={val}
                      isChecked={clientColumnFilters[column]?.includes(val)}
                      onChange={e => handleCheckboxChange(column, val, e.target.checked)}
                    >
                      {val || '(Blank)'}
                    </Checkbox>
                    {loadingFilters[column]?.[val || 'blank'] && <Spinner size="xs" ml="auto" />}
                  </Flex>
                </Td>
              </Tr>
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
    <Box p={8}>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                Annexure Student Courses
              </Text>
              <Text color={textColor} fontSize="sm">
                Manage student course records based on majors/minors
              </Text>
            </Box>

            <VStack align="flex-end" spacing={2}>
              <Tooltip label="Populate Student Courses" hasArrow>
                <IconButton
                  icon={isPopulating ? <Spinner size="sm" /> : <PlayIcon className="h-5 w-5" />}
                  onClick={handlePopulate}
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
                <Input
                  placeholder="Search records..."
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                />
                {(isLoading || searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
              </InputGroup>
              {hasFilters && (
                <Tooltip label="Clear all filters" hasArrow>
                  <IconButton
                    icon={<XMarkIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={() => setClientColumnFilters(initialColumnFilters)}
                    aria-label="Clear all filters"
                  />
                </Tooltip>
              )}
            </HStack>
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
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {displayedData.length} of {data.data.length} records on page {currentPage} of {data.pages} {hasFilters && '(filtered)'}
          </Text>
        </Box>

        {/* Records Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Flex justify="center" align="center" py={8}>
                  <Spinner size="sm" mr={2} /> Loading...
                </Flex>
              ) : (
                <TableVirtuoso
                  data={displayedData || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={13} textAlign="center" py={8} borderColor={borderColor}>
                          {data.data.length === 0 ? 'No records found' : 'No matching records on this page'}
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
            <VStack spacing={4} px={4} py={2}>
              {isLoading ? (
                <Flex justify="center" align="center" py={8}>
                  <Spinner size="sm" mr={2} /><Text>Loading...</Text>
                </Flex>
              ) : displayedData.length === 0 ? (
                <Text color={textColor}>
                  {data.data.length === 0 ? 'No records found' : 'No matching records on this page'}
                </Text>
              ) : (
                displayedData.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
                    <VStack align="start" spacing={2}>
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
                    </VStack>
                  </Card>
                ))
              )}
            </VStack>
          )}
        </Box>
      </Card>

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