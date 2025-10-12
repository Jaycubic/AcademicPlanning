// src/components/Annexure.jsx
import { useState, useEffect, useRef, useCallback } from 'react';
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
} from '@heroicons/react/24/outline';
import { annexureService } from '../services/annexureService';
import { TableVirtuoso } from 'react-virtuoso';
import { Virtuoso } from 'react-virtuoso';

function useFilterState(column) {
  const [filterText, setFilterText] = useState('');
  const [filteredValues, setFilteredValues] = useState([]);
  const [total, setTotal] = useState(0);
  const [isFetching, setIsFetching] = useState(false);

  useEffect(() => {
    const fetchFiltered = async () => {
      setIsFetching(true);
      try {
        const res = await annexureService.getUnique(column, filterText, 30);
        setFilteredValues(res.values);
        setTotal(res.total);
      } catch (error) {
        console.error(`Error fetching unique for ${column}:`, error);
      } finally {
        setIsFetching(false);
      }
    };

    const timer = setTimeout(fetchFiltered, 300);
    return () => clearTimeout(timer);
  }, [filterText, column]);

  return { filterText, setFilterText, filteredValues, total, isFetching };
}

const FilterPopoverComponent = ({ column, filterState, onSort, onCheckboxChange, columnFilters, loadingFilters, onSetLoadingFilters, onSetColumnFilters }) => {
  const { filterText, setFilterText, filteredValues, total, isFetching } = filterState;

  const handleSelectAll = () => {
    onSetLoadingFilters(prev => ({
      ...prev,
      [column]: filteredValues.reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), prev[column] || {})
    }));

    onSetColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      filteredValues.forEach(val => {
        if (!current.includes(val || '')) {
          current.push(val || '');
        }
      });
      return { ...prev, [column]: current };
    });
  };

  const handleClear = () => {
    onSetLoadingFilters(prev => ({
      ...prev,
      [column]: (columnFilters[column] || []).reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), {})
    }));
    onSetColumnFilters(prev => ({ ...prev, [column]: [] }));
  };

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
            <VStack align="stretch" spacing={2}>
              <Button size="sm" onClick={() => onSort(column, 'asc')}>Sort A to Z</Button>
              <Button size="sm" onClick={() => onSort(column, 'desc')}>Sort Z to A</Button>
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
                <Text fontSize="sm">{total}</Text>
              </Flex>
              <Box overflowY="auto" maxH="150px" border="1px solid" borderColor="gray.200" borderRadius="md" p={2}>
                {isFetching ? (
                  <Flex justify="center"><Spinner /></Flex>
                ) : (
                  <CheckboxGroup value={columnFilters[column] || []}>
                    <VStack align="start" spacing={1}>
                      <Flex align="center" w="full">
                        <Checkbox 
                          value=""
                          isChecked={(columnFilters[column] || []).includes('')}
                          onChange={e => onCheckboxChange(column, '', e.target.checked)}
                        >
                          (Blanks)
                        </Checkbox>
                        {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
                      </Flex>
                      {filteredValues.map((val) => (
                        <Flex key={val || 'null'} align="center" w="full">
                          <Checkbox 
                            value={val || ''}
                            isChecked={(columnFilters[column] || []).includes(val || '')}
                            onChange={e => onCheckboxChange(column, val, e.target.checked)}
                          >
                            {val || '(Blank)'}
                          </Checkbox>
                          {loadingFilters[column]?.[val || ''] && <Spinner size="xs" ml="auto" />}
                        </Flex>
                      ))}
                    </VStack>
                  </CheckboxGroup>
                )}
              </Box>
            </VStack>
          </PopoverBody>
        </PopoverContent>
      </Portal>
    </Popover>
  );
};

function Annexure() {
  const [annexureData, setAnnexureData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedAnnexure, setSelectedAnnexure] = useState(null);
  const [editForm, setEditForm] = useState({ academic_year: '', batch: '', semester: '', course_code: '', course_title: '', credits: '', capacity: '', major: '', minor: '', department: '', area: '', school: '', class_year: '' });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const [columnFilters, setColumnFilters] = useState({
    academic_year: [],
    batch: [],
    semester: [],
    course_code: [],
    course_title: [],
    credits: [],
    capacity: [],
    major: [],
    minor: [],
    department: [],
    area: [],
    school: [],
    class_year: [],
  });
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [loadingFilters, setLoadingFilters] = useState({}); // {column: {val: true}}
  const [searchInput, setSearchInput] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  const academicYearFilter = useFilterState('academic_year');
  const batchFilter = useFilterState('batch');
  const semesterFilter = useFilterState('semester');
  const courseCodeFilter = useFilterState('course_code');
  const courseTitleFilter = useFilterState('course_title');
  const creditsFilter = useFilterState('credits');
  const capacityFilter = useFilterState('capacity');
  const majorFilter = useFilterState('major');
  const minorFilter = useFilterState('minor');
  const departmentFilter = useFilterState('department');
  const areaFilter = useFilterState('area');
  const schoolFilter = useFilterState('school');
  const classYearFilter = useFilterState('class_year');

  const filterStates = {
    academic_year: academicYearFilter,
    batch: batchFilter,
    semester: semesterFilter,
    course_code: courseCodeFilter,
    course_title: courseTitleFilter,
    credits: creditsFilter,
    capacity: capacityFilter,
    major: majorFilter,
    minor: minorFilter,
    department: departmentFilter,
    area: areaFilter,
    school: schoolFilter,
    class_year: classYearFilter,
  };

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const filterableColumns = ['academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'capacity', 'major', 'minor', 'department', 'area', 'school', 'class_year'];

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
      academic_year: annexure.academic_year || '',
      batch: annexure.batch || '',
      semester: annexure.semester || '',
      course_code: annexure.course_code || '',
      course_title: annexure.course_title || '',
      credits: annexure.credits || '',
      capacity: annexure.capacity || '',
      major: annexure.major || '',
      minor: annexure.minor || '',
      department: annexure.department || '',
      area: annexure.area || '',
      school: annexure.school || '',
      class_year: annexure.class_year || '',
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

          {/* Global Search */}
          <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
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
          </Stack>

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {annexureData.data.length} of {annexureData.total} records
          </Text>
        </Box>

        {/* Annexure Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box position="relative" height="calc(100vh - 300px)" overflowX="auto">
              {isLoading ? (
                <Flex justify="center" align="center" height="100%">
                  <Spinner size="sm" mr={2} /> Loading...
                </Flex>
              ) : annexureData.data.length === 0 ? (
                <Flex justify="center" align="center" height="100%">
                  No records found
                </Flex>
              ) : (
                <TableVirtuoso
                  data={annexureData.data}
                  style={{ height: '100%', width: '100%' }}
                  components={{
                    Table: (props) => <Table {...props} />,
                    TableRow: (props) => <Tr {...props} _hover={{ bg: 'gray.50' }} />,
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Academic Year</Text>
                          <FilterPopoverComponent 
                            column="academic_year" 
                            filterState={academicYearFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Batch</Text>
                          <FilterPopoverComponent 
                            column="batch" 
                            filterState={batchFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Semester</Text>
                          <FilterPopoverComponent 
                            column="semester" 
                            filterState={semesterFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Course Code</Text>
                          <FilterPopoverComponent 
                            column="course_code" 
                            filterState={courseCodeFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Course Title</Text>
                          <FilterPopoverComponent 
                            column="course_title" 
                            filterState={courseTitleFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Credits</Text>
                          <FilterPopoverComponent 
                            column="credits" 
                            filterState={creditsFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Capacity</Text>
                          <FilterPopoverComponent 
                            column="capacity" 
                            filterState={capacityFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Major</Text>
                          <FilterPopoverComponent 
                            column="major" 
                            filterState={majorFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Minor</Text>
                          <FilterPopoverComponent 
                            column="minor" 
                            filterState={minorFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Department</Text>
                          <FilterPopoverComponent 
                            column="department" 
                            filterState={departmentFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Area</Text>
                          <FilterPopoverComponent 
                            column="area" 
                            filterState={areaFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>School</Text>
                          <FilterPopoverComponent 
                            column="school" 
                            filterState={schoolFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Class Year</Text>
                          <FilterPopoverComponent 
                            column="class_year" 
                            filterState={classYearFilter}
                            onSort={handleSort}
                            onCheckboxChange={handleCheckboxChange}
                            columnFilters={columnFilters}
                            loadingFilters={loadingFilters}
                            onSetLoadingFilters={setLoadingFilters}
                            onSetColumnFilters={setColumnFilters}
                          />
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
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
                          {record.major || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.minor || 'N/A'}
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
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.school || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.class_year || 'N/A'}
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
            <Box height="calc(100vh - 300px)" overflowY="auto" px={4} py={2}>
              {isLoading ? (
                <Flex justify="center" align="center" height="100%">
                  <Spinner size="sm" mr={2} /> Loading...
                </Flex>
              ) : annexureData.data.length === 0 ? (
                <Flex justify="center" align="center" height="100%">
                  No records found
                </Flex>
              ) : (
                <Virtuoso
                  data={annexureData.data}
                  style={{ height: '100%' }}
                  itemContent={(index, record) => (
                    <Card key={record.id} bg={bgColor} w="100%" p={4} mb={4}>
                      <Stack direction="column" align="start" spacing={2}>
                        <Text fontSize="sm">Academic Year: {record.academic_year || 'N/A'}</Text>
                        <Text fontSize="sm">Batch: {record.batch || 'N/A'}</Text>
                        <Text fontSize="sm">Semester: {record.semester || 'N/A'}</Text>
                        <Text fontSize="sm">Course Code: {record.course_code || 'N/A'}</Text>
                        <Text fontSize="sm">Course Title: {record.course_title || 'N/A'}</Text>
                        <Text fontSize="sm">Credits: {record.credits || 'N/A'}</Text>
                        <Text fontSize="sm">Capacity: {record.capacity || 'N/A'}</Text>
                        <Text fontSize="sm">Major: {record.major || 'N/A'}</Text>
                        <Text fontSize="sm">Minor: {record.minor || 'N/A'}</Text>
                        <Text fontSize="sm">Department: {record.department || 'N/A'}</Text>
                        <Text fontSize="sm">Area: {record.area || 'N/A'}</Text>
                        <Text fontSize="sm">School: {record.school || 'N/A'}</Text>
                        <Text fontSize="sm">Class Year: {record.class_year || 'N/A'}</Text>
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
                  )}
                />
              )}
            </Box>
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
                  <FormLabel>Major</FormLabel>
                  <Input
                    value={editForm.major}
                    onChange={e => setEditForm({ ...editForm, major: e.target.value })}
                    placeholder="Enter major"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Minor</FormLabel>
                  <Input
                    value={editForm.minor}
                    onChange={e => setEditForm({ ...editForm, minor: e.target.value })}
                    placeholder="Enter minor"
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

                <FormControl>
                  <FormLabel>School</FormLabel>
                  <Input
                    value={editForm.school}
                    onChange={e => setEditForm({ ...editForm, school: e.target.value })}
                    placeholder="Enter school"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Class Year</FormLabel>
                  <Input
                    value={editForm.class_year}
                    onChange={e => setEditForm({ ...editForm, class_year: e.target.value })}
                    placeholder="Enter class year"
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