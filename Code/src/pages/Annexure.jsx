// src/components/Annexure.jsx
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
  VStack,
  Checkbox,
  CheckboxGroup,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  CloudArrowDownIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso, Virtuoso } from 'react-virtuoso';
import { annexureService } from '../services/annexureService';

function Annexure() {
  const [annexureData, setAnnexureData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedAnnexure, setSelectedAnnexure] = useState(null);
  const [editForm, setEditForm] = useState({ code: '', academic_year: '', batch: '', semester: '', course_code: '', course_title: '', credits: '', capacity: '', year: '', attribute: '', category: '', short_name: '', department: '', area: '' });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    code: [],
    academic_year: [],
    batch: [],
    semester: [],
    course_code: [],
    course_title: [],
    credits: [],
    capacity: [],
    year: [],
    attribute: [],
    category: [],
    short_name: [],
    department: [],
    area: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [isImporting, setIsImporting] = useState(false);
  const [loadingFilters, setLoadingFilters] = useState({}); // {column: {val: true}}
  const [searchInput, setSearchInput] = useState('');

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const filterableColumns = ['code', 'academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'capacity', 'year', 'attribute', 'category', 'short_name', 'department', 'area'];

  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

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
        const data = await annexureService.getAnnexure(currentPage, 100, filters, sortField, sortDir);
        setAnnexureData(data);
      } catch (error) {
        toast({
          title: 'Error loading data',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        setIsLoading(false);
        setLoadingFilters({}); // Clear all loading after fetch
      }
    };

    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  // Handle edit click
  const handleEditClick = (annexure) => {
    setSelectedAnnexure(annexure);
    setEditForm({
      code: annexure.code || '',
      academic_year: annexure.academic_year || '',
      batch: annexure.batch || '',
      semester: annexure.semester || '',
      course_code: annexure.course_code || '',
      course_title: annexure.course_title || '',
      credits: annexure.credits || '',
      capacity: annexure.capacity || '',
      year: annexure.year || '',
      attribute: annexure.attribute || '',
      category: annexure.category || '',
      short_name: annexure.short_name || '',
      department: annexure.department || '',
      area: annexure.area || '',
    });
    onOpen();
  };

  // Handle form submit
  const handleSubmit = async () => {
    try {
      if (!selectedAnnexure?.id) {
        throw new Error('Invalid annexure ID');
      }
      const updated = await annexureService.updateAnnexure(selectedAnnexure.id, editForm);
      const updatedData = {
        ...annexureData,
        data: annexureData.data.map(s => s.id === selectedAnnexure.id ? { ...s, ...updated.annexure } : s)
      };
      setAnnexureData(updatedData);
      onClose();
      toast({
        title: 'Success',
        description: 'Annexure updated successfully',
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
    if (currentPage < annexureData.pages) setCurrentPage(currentPage + 1);
  };

  // Handle individual checkbox change
  const handleCheckboxChange = (column, val, isChecked) => {
    // Start loading for this value
    setLoadingFilters(prev => ({
      ...prev,
      [column]: {
        ...prev[column],
        [val || 'blank']: true,
      }
    }));

    // Update filters immediately for visual feedback
    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val || '')) {
          current.push(val || '');
        }
      } else {
        const index = current.indexOf(val || '');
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

  // Handle import
  const handleImport = async () => {
    setIsImporting(true);
    try {
      const result = await annexureService.importFromSheet();
      toast({
        title: 'Success',
        description: result.message,
        status: 'success',
        duration: 3000,
      });
      // Refresh data
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) {
          filters[col] = columnFilters[col].join(',');
        }
      }
      const data = await annexureService.getAnnexure(currentPage, 100, filters, sortField, sortDir);
      setAnnexureData(data);
    } catch (error) {
      toast({
        title: 'Error',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsImporting(false);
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
          const vals = await annexureService.getUnique(column, filterText);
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
      const loadObj = filteredValues.reduce((acc, val) => ({ ...acc, [val]: true }), {});
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));

      const fullFiltered = filteredValues.map(val => '' + val);
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = current.reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), {});
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
        {/* Skip Filter by color and condition for simplicity */}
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
            const label = isBlank ? '(Blanks)' : item;
            return (
              <Flex key={item} align="center" w="full">
                <Checkbox 
                  value={val}
                  isChecked={columnFilters[column]?.includes(val)}
                  onChange={e => handleCheckboxChange(column, val, e.target.checked)}
                >
                  {label}
                </Checkbox>
                {loadingFilters[column]?.[isBlank ? 'blank' : val] && <Spinner size="xs" ml="auto" />}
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
    <Box p={8}>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color="gray.700">
                Annexure Information
              </Text>
              <Text color={textColor} fontSize="sm">
                Manage annexure records
              </Text>
            </Box>

            <VStack align="flex-end" spacing={2}>
              <Tooltip label="Import from Sheet" hasArrow>
                <IconButton
                  icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
                  onClick={handleImport}
                  isDisabled={isImporting}
                  aria-label="Import from Sheet"
                />
              </Tooltip>
              <ButtonGroup isAttached>
                <IconButton
                  icon={<ChevronLeftIcon className="h-5 w-5" />}
                  onClick={goToPreviousPage}
                  isDisabled={currentPage === 1}
                  aria-label="Previous page"
                />
                <Button minWidth="100px">
                  Page {currentPage} of {annexureData.pages}
                </Button>
                <IconButton
                  icon={<ChevronRightIcon className="h-5 w-5" />}
                  onClick={goToNextPage}
                  isDisabled={currentPage === annexureData.pages}
                  aria-label="Next page"
                />
              </ButtonGroup>
            </VStack>
          </Flex>

          {/* Global Search and Clear Filters */}
          <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6} align="center">
            <InputGroup maxW={{ md: '300px' }}>
              <InputLeftElement pointerEvents="none">
                <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
              </InputLeftElement>
              <Input
                placeholder="Search annexure..."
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
                  onClick={() => setColumnFilters(initialColumnFilters)}
                  aria-label="Clear all filters"
                />
              </Tooltip>
            )}
          </Stack>

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {annexureData.data.length} of {annexureData.total} records
          </Text>
        </Box>

        {/* Annexure Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Flex justify="center" align="center" py={8}>
                  <Spinner size="sm" mr={2} /> Loading...
                </Flex>
              ) : (
                <TableVirtuoso
                  data={annexureData.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: 'gray.50' }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={15} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Code</Text>
                          {renderFilterPopover('code')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Academic Year</Text>
                          {renderFilterPopover('academic_year')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Batch</Text>
                          {renderFilterPopover('batch')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Semester</Text>
                          {renderFilterPopover('semester')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Course Code</Text>
                          {renderFilterPopover('course_code')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Course Title</Text>
                          {renderFilterPopover('course_title')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Credits</Text>
                          {renderFilterPopover('credits')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Capacity</Text>
                          {renderFilterPopover('capacity')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Year</Text>
                          {renderFilterPopover('year')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Attribute</Text>
                          {renderFilterPopover('attribute')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Category</Text>
                          {renderFilterPopover('category')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Short Name</Text>
                          {renderFilterPopover('short_name')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Department</Text>
                          {renderFilterPopover('department')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Area</Text>
                          {renderFilterPopover('area')}
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.code || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.academic_year || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.batch || 'N/A'}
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
                          {record.capacity || 'N/A'}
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
                          {record.category || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.short_name || 'N/A'}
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
                <Flex justify="center" align="center" py={8}>
                  <Spinner size="sm" mr={2} /><Text>Loading...</Text>
                </Flex>
              ) : annexureData.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                annexureData.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="sm">Code: {record.code || 'N/A'}</Text>
                      <Text fontSize="sm">Academic Year: {record.academic_year || 'N/A'}</Text>
                      <Text fontSize="sm">Batch: {record.batch || 'N/A'}</Text>
                      <Text fontSize="sm">Semester: {record.semester || 'N/A'}</Text>
                      <Text fontSize="sm">Course Code: {record.course_code || 'N/A'}</Text>
                      <Text fontSize="sm">Course Title: {record.course_title || 'N/A'}</Text>
                      <Text fontSize="sm">Credits: {record.credits || 'N/A'}</Text>
                      <Text fontSize="sm">Capacity: {record.capacity || 'N/A'}</Text>
                      <Text fontSize="sm">Year: {record.year || 'N/A'}</Text>
                      <Text fontSize="sm">Attribute: {record.attribute || 'N/A'}</Text>
                      <Text fontSize="sm">Category: {record.category || 'N/A'}</Text>
                      <Text fontSize="sm">Short Name: {record.short_name || 'N/A'}</Text>
                      <Text fontSize="sm">Department: {record.department || 'N/A'}</Text>
                      <Text fontSize="sm">Area: {record.area || 'N/A'}</Text>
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

      {/* Edit Modal */}
      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Edit Annexure Record</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {selectedAnnexure && (
              <Stack direction="column" spacing={4}>
                <FormControl>
                  <FormLabel>Code</FormLabel>
                  <Input
                    value={editForm.code}
                    onChange={e => setEditForm({ ...editForm, code: e.target.value })}
                    placeholder="Enter code"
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
                  <FormLabel>Batch</FormLabel>
                  <Input
                    value={editForm.batch}
                    onChange={e => setEditForm({ ...editForm, batch: e.target.value })}
                    placeholder="Enter batch"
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
                  <FormLabel>Capacity</FormLabel>
                  <Input
                    value={editForm.capacity}
                    onChange={e => setEditForm({ ...editForm, capacity: e.target.value })}
                    placeholder="Enter capacity"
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
                  <FormLabel>Category</FormLabel>
                  <Input
                    value={editForm.category}
                    onChange={e => setEditForm({ ...editForm, category: e.target.value })}
                    placeholder="Enter category"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Short Name</FormLabel>
                  <Input
                    value={editForm.short_name}
                    onChange={e => setEditForm({ ...editForm, short_name: e.target.value })}
                    placeholder="Enter short name"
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
              </Stack>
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

export default Annexure;