import React, { useState, useEffect, useCallback } from 'react';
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
import { TableVirtuoso, Virtuoso } from 'react-virtuoso';
import { annexureService } from '../services/annexureService';

function Annexure() {
  const [annexureData, setAnnexureData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedAnnexure, setSelectedAnnexure] = useState(null);
  const [editForm, setEditForm] = useState({
    academic_year: '',
    batch: '',
    semester: '',
    course_code: '',
    course_title: '',
    credits: '',
    capacity: '',
    major: '',
    minor: '',
    department: '',
    area: '',
    school: '',
    class_year: '',
  });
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
  const [uniqueValues, setUniqueValues] = useState({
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
  const [filterTexts, setFilterTexts] = useState({});
  const [isImporting, setIsImporting] = useState(false);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const filterableColumns = [
    'academic_year',
    'batch',
    'semester',
    'course_code',
    'course_title',
    'credits',
    'capacity',
    'major',
    'minor',
    'department',
    'area',
    'school',
    'class_year',
  ];

  const columns = [
    { label: 'Academic Year', field: 'academic_year', width: 150 },
    { label: 'Batch', field: 'batch', width: 100 },
    { label: 'Semester', field: 'semester', width: 100 },
    { label: 'Course Code', field: 'course_code', width: 120 },
    { label: 'Course Title', field: 'course_title', width: 300 },
    { label: 'Credits', field: 'credits', width: 80 },
    { label: 'Capacity', field: 'capacity', width: 80 },
    { label: 'Major', field: 'major', width: 200 },
    { label: 'Minor', field: 'minor', width: 200 },
    { label: 'Department', field: 'department', width: 200 },
    { label: 'Area', field: 'area', width: 150 },
    { label: 'School', field: 'school', width: 150 },
    { label: 'Class Year', field: 'class_year', width: 120 },
    { label: 'Actions', field: 'actions', width: 100 },
  ];

  const totalWidth = columns.reduce((acc, col) => acc + col.width, 0);
  const tableHeight = 600;
  const filterListHeight = 150;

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

  // Fetch unique values for filterable columns in parallel
  useEffect(() => {
    const fetchUniques = async () => {
      try {
        const promises = filterableColumns.map(col =>
          annexureService.getUnique(col).then(values => ({ col, values }))
        );
        const results = await Promise.all(promises);
        const uniques = results.reduce((acc, { col, values }) => {
          acc[col] = values;
          return acc;
        }, {});
        setUniqueValues(uniques);
      } catch (error) {
        console.error('Error fetching unique values:', error);
      }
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
        setLoadingFilters({});
      }
    };

    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir, toast]);

  // Memoized handlers
  const handleEditClick = useCallback(
    (annexure) => {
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
    },
    [onOpen]
  );

  const handleSubmit = useCallback(async () => {
    try {
      if (!selectedAnnexure?.id) {
        throw new Error('Invalid annexure ID');
      }
      const updated = await annexureService.updateAnnexure(selectedAnnexure.id, editForm);
      const updatedData = {
        ...annexureData,
        data: annexureData.data.map(s =>
          s.id === selectedAnnexure.id ? { ...s, ...updated.annexure } : s
        ),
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
  }, [selectedAnnexure, editForm, annexureData, onClose, toast]);

  const goToPreviousPage = useCallback(() => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  }, [currentPage]);

  const goToNextPage = useCallback(() => {
    if (currentPage < annexureData.pages) setCurrentPage(currentPage + 1);
  }, [currentPage, annexureData.pages]);

  const handleCheckboxChange = useCallback((column, val, isChecked) => {
    setLoadingFilters(prev => ({
      ...prev,
      [column]: {
        ...prev[column],
        [val || 'blank']: true,
      },
    }));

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
  }, []);

  const handleSort = useCallback((column, dir) => {
    setSortField(column);
    setSortDir(dir);
  }, []);

  const handleImport = useCallback(async () => {
    setIsImporting(true);
    try {
      const result = await annexureService.importFromSheet();
      toast({
        title: 'Success',
        description: result.message,
        status: 'success',
        duration: 3000,
      });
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
  }, [globalFilters, columnFilters, currentPage, sortField, sortDir, toast]);

  // Render filter popover
  const renderFilterPopover = (column) => {
    const filterText = filterTexts[column] || '';
    const filteredValues = uniqueValues[column]?.filter(val =>
      (val || '').toLowerCase().includes(filterText.toLowerCase())
    ) || [];
    const handleSelectAll = () => {
      setLoadingFilters(prev => ({
        ...prev,
        [column]: uniqueValues[column].reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), {}),
      }));
      const allValues = uniqueValues[column].map(val => (val ? val.toString() : ''));
      setColumnFilters(prev => ({ ...prev, [column]: allValues }));
    };
    const handleClear = () => {
      setLoadingFilters(prev => ({
        ...prev,
        [column]: (columnFilters[column] || []).reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), {}),
      }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    return (
      <Popover placement="bottom-end">
        <PopoverTrigger>
          <IconButton
            icon={<FunnelIcon className="h-4 w-4" />}
            variant="ghost"
            size="sm"
            aria-label={`Filter ${column}`}
            ml={2}
          />
        </PopoverTrigger>
        <Portal>
          <PopoverContent>
            <PopoverArrow />
            <PopoverBody>
              <VStack align="stretch" spacing={2}>
                <Button size="sm" onClick={() => handleSort(column, 'asc')}>
                  Sort A to Z
                </Button>
                <Button size="sm" onClick={() => handleSort(column, 'desc')}>
                  Sort Z to A
                </Button>
                <Text fontSize="sm" fontWeight="bold">
                  Filter by values
                </Text>
                <Input
                  placeholder="Search"
                  size="sm"
                  value={filterText}
                  onChange={e => setFilterTexts({ ...filterTexts, [column]: e.target.value })}
                />
                <Flex justify="space-between" align="center">
                  <Button variant="link" size="sm" onClick={handleSelectAll}>
                    Select all
                  </Button>
                  <Button variant="link" size="sm" onClick={handleClear}>
                    Clear
                  </Button>
                  <Text fontSize="sm">{uniqueValues[column]?.length || 0}</Text>
                </Flex>
                <Box
                  border="1px solid"
                  borderColor="gray.200"
                  borderRadius="md"
                  p={2}
                  overflow="hidden"
                  maxH={filterListHeight}
                >
                  <CheckboxGroup value={columnFilters[column]}>
                    <Virtuoso
                      style={{ height: filterListHeight }}
                      totalCount={filteredValues.length + 1}
                      itemContent={(index) => {
                        if (index === 0) {
                          return (
                            <Flex align="center" w="full" py={1}>
                              <Checkbox
                                value=""
                                isChecked={columnFilters[column]?.includes('')}
                                onChange={e => handleCheckboxChange(column, '', e.target.checked)}
                              >
                                (Blanks)
                              </Checkbox>
                              {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
                            </Flex>
                          );
                        } else {
                          const val = filteredValues[index - 1];
                          return (
                            <Flex align="center" w="full" py={1}>
                              <Checkbox
                                value={val || ''}
                                isChecked={columnFilters[column]?.includes(val || '')}
                                onChange={e => handleCheckboxChange(column, val, e.target.checked)}
                              >
                                {val || '(Blank)'}
                              </Checkbox>
                              {loadingFilters[column]?.[val || ''] && <Spinner size="xs" ml="auto" />}
                            </Flex>
                          );
                        }
                      }}
                    />
                  </CheckboxGroup>
                </Box>
              </VStack>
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
              {(isLoading || searchInput !== globalFilters.search) && (
                <InputRightElement>
                  <Spinner size="sm" />
                </InputRightElement>
              )}
            </InputGroup>
          </Stack>

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {annexureData.data.length} of {annexureData.total} records
          </Text>
        </Box>

        {/* Annexure Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto" position="relative">
              {isLoading ? (
                <Flex justify="center" align="center" h={tableHeight} w={totalWidth}>
                  <Spinner size="sm" mr={2} /> Loading...
                </Flex>
              ) : annexureData.data.length === 0 ? (
                <Flex justify="center" align="center" h={tableHeight} w={totalWidth} bg={bgColor}>
                  <Text color={textColor}>No records found</Text>
                </Flex>
              ) : (
                <TableVirtuoso
                  style={{ height: tableHeight }}
                  data={annexureData.data}
                  components={{
                    Table: ({ style, ...props }) => (
                      <Table {...props} style={{ ...style, width: totalWidth, tableLayout: 'fixed' }} />
                    ),
                    TableHead: ({ ...props }) => <Thead {...props} position="sticky" top={0} zIndex={1} />,
                    TableBody: Tbody,
                    TableRow: ({ item: _, ...props }) => (
                      <Tr {...props} _hover={{ bg: 'gray.50' }} borderBottom={`1px solid ${borderColor}`} />
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      {columns.map((col, idx) => (
                        <Th
                          key={col.field}
                          color="white"
                          borderBottom="1px solid white"
                          borderRight={idx < columns.length - 1 ? '1px solid white' : 'none'}
                          width={col.width}
                          px={4}
                          py={2}
                        >
                          <Flex justify="space-between" align="center">
                            <Text>{col.label}</Text>
                            {filterableColumns.includes(col.field) && renderFilterPopover(col.field)}
                          </Flex>
                        </Th>
                      ))}
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      {columns.map((col, idx) => (
                        <Td
                          key={col.field}
                          borderBottom={`1px solid ${borderColor}`}
                          borderRight={idx < columns.length - 1 ? `1px solid ${borderColor}` : 'none'}
                          px={4}
                          py={2}
                        >
                          {col.field === 'actions' ? (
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
                          ) : (
                            <Text fontSize="sm" color={textColor}>
                              {record[col.field] || 'N/A'}
                            </Text>
                          )}
                        </Td>
                      ))}
                    </>
                  )}
                />
              )}
            </Box>
          ) : (
            <Stack spacing={4} px={4} py={2}>
              {isLoading ? (
                <Flex justify="center" align="center" py={8}>
                  <Spinner size="sm" mr={2} />
                  <Text>Loading...</Text>
                </Flex>
              ) : annexureData.data.length === 0 ? (
                <Flex justify="center" align="center" py={8}>
                  <Text color={textColor}>No records found</Text>
                </Flex>
              ) : (
                annexureData.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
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