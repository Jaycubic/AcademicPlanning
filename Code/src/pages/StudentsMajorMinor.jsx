// src/components/MajorMinor.jsx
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
  CloudArrowDownIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { majorminorService } from '../services/majorminorService';

function MajorMinor() {
  const [studentsData, setStudentsData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [editForm, setEditForm] = useState({ student_id: '', student_name: '', email: '', major: '', secondary_major: '', minor: '', discipline: '', discipline_description: '', cgpa: '', degree: '', batch: '' });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    major: [],
    secondary_major: [],
    minor: [],
    discipline: [],
    degree: [],
    batch: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [uniqueValues, setUniqueValues] = useState({
    major: [],
    secondary_major: [],
    minor: [],
    discipline: [],
    degree: [],
    batch: [],
  });
  const [filterTexts, setFilterTexts] = useState({});
  const [isImporting, setIsImporting] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [loadingFilters, setLoadingFilters] = useState({});

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const filterableColumns = ['major', 'secondary_major', 'minor', 'discipline', 'degree', 'batch'];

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

  // Fetch unique values for filterable columns
  useEffect(() => {
    const fetchUniques = async () => {
      const uniques = {};
      for (const col of filterableColumns) {
        try {
          uniques[col] = await majorminorService.getUnique(col);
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
        const data = await majorminorService.getStudents(currentPage, 100, filters, sortField, sortDir);
        setStudentsData(data);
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
  const handleEditClick = (student) => {
    setSelectedStudent(student);
    setEditForm({
      student_id: student.student_id || '',
      student_name: student.student_name || '',
      email: student.email || '',
      major: student.major || '',
      secondary_major: student.secondary_major || '',
      minor: student.minor || '',
      discipline: student.discipline || '',
      discipline_description: student.discipline_description || '',
      cgpa: student.cgpa || '',
      degree: student.degree || '',
      batch: student.batch || '',
    });
    onOpen();
  };

  // Handle form submit
  const handleSubmit = async () => {
    try {
      if (!selectedStudent?.id) {
        throw new Error('Invalid student ID');
      }
      const updated = await majorminorService.updateStudent(selectedStudent.id, editForm);
      const updatedData = {
        ...studentsData,
        data: studentsData.data.map(s => s.id === selectedStudent.id ? { ...s, ...updated.student } : s)
      };
      setStudentsData(updatedData);
      onClose();
      toast({
        title: 'Success',
        description: 'Student updated successfully',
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
    if (currentPage < studentsData.pages) setCurrentPage(currentPage + 1);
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

    setColumnFilters(prev => {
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

  // Handle import
  const handleImport = async () => {
    setIsImporting(true);
    try {
      const result = await majorminorService.importFromSheet();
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
      const data = await majorminorService.getStudents(currentPage, 100, filters, sortField, sortDir);
      setStudentsData(data);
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
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = {};
      current.forEach(val => {
        loadObj[val || 'blank'] = true;
      });
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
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
                      isChecked={columnFilters[column]?.includes(val)}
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
                Major/Minor Information
              </Text>
              <Text color={textColor} fontSize="sm">
                Manage student major and minor records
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
                  placeholder="Search students..."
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
            </HStack>
            <ButtonGroup isAttached>
              <IconButton
                icon={<ChevronLeftIcon className="h-5 w-5" />}
                onClick={goToPreviousPage}
                isDisabled={currentPage === 1}
                aria-label="Previous page"
              />
              <Button minWidth="100px">
                Page {currentPage} of {studentsData.pages}
              </Button>
              <IconButton
                icon={<ChevronRightIcon className="h-5 w-5" />}
                onClick={goToNextPage}
                isDisabled={currentPage === studentsData.pages}
                aria-label="Next page"
              />
            </ButtonGroup>
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {studentsData.data.length} of {studentsData.total} students
          </Text>
        </Box>

        {/* Students Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Flex justify="center" align="center" py={8}>
                  <Spinner size="sm" mr={2} /> Loading...
                </Flex>
              ) : (
                <TableVirtuoso
                  data={studentsData.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={10} textAlign="center" py={8} borderColor={borderColor}>
                          No students found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        Student ID
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Student Info</Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Major</Text>
                          {renderFilterPopover('major')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Secondary Major</Text>
                          {renderFilterPopover('secondary_major')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Minor</Text>
                          {renderFilterPopover('minor')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Discipline</Text>
                          {renderFilterPopover('discipline')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">CGPA</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Degree</Text>
                          {renderFilterPopover('degree')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Batch</Text>
                          {renderFilterPopover('batch')}
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">
                        <Text color="white">Actions</Text>
                      </Th>
                    </Tr>
                  )}
                  itemContent={(index, student) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontFamily="mono" fontSize="sm" color={textColor}>
                          {student.student_id || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <VStack align="start" spacing={1}>
                          <Text fontWeight="medium" color={textColor}>{student.student_name}</Text>
                          <Text fontSize="sm" color={textColor}>{student.email}</Text>
                        </VStack>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.major || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.secondary_major || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.minor || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Tooltip label={student.discipline_description || 'No description'}>
                          <Text fontSize="sm" color={textColor} cursor="help">
                            {student.discipline || 'N/A'}
                          </Text>
                        </Tooltip>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.cgpa ? parseFloat(student.cgpa).toFixed(2) : 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.degree || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.batch || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor}>
                        <HStack spacing={2}>
                          <Tooltip label="Edit student" hasArrow>
                            <IconButton
                              icon={<PencilSquareIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="blue"
                              size="sm"
                              onClick={() => handleEditClick(student)}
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
              ) : studentsData.data.length === 0 ? (
                <Text color={textColor}>No students found</Text>
              ) : (
                studentsData.data.map(student => (
                  <Card key={student.id} bg={bgColor} w="100%" p={4}>
                    <VStack align="start" spacing={2}>
                      <Text fontWeight="bold" color={textColor}>ID: {student.student_id}</Text>
                      <VStack align="start" spacing={1}>
                        <Text fontWeight="medium" color={textColor}>{student.student_name}</Text>
                        <Text fontSize="sm" color={textColor}>{student.email}</Text>
                      </VStack>
                      <Text fontSize="sm" color={textColor}>Major: {student.major || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Secondary Major: {student.secondary_major || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Minor: {student.minor || 'N/A'}</Text>
                      <Tooltip label={student.discipline_description || 'No description'}>
                        <Text fontSize="sm" color={textColor} cursor="help">Discipline: {student.discipline || 'N/A'}</Text>
                      </Tooltip>
                      <Text fontSize="sm" color={textColor}>CGPA: {student.cgpa ? parseFloat(student.cgpa).toFixed(2) : 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Degree: {student.degree || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Batch: {student.batch || 'N/A'}</Text>
                      <HStack spacing={2}>
                        <IconButton
                          icon={<PencilSquareIcon className="h-4 w-4" />}
                          variant="outline"
                          colorScheme="blue"
                          size="sm"
                          onClick={() => handleEditClick(student)}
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
      <Modal isOpen={isOpen} onClose={onClose} size="lg">
        <ModalOverlay />
        <ModalContent maxH="90vh" overflowY="auto">
          <ModalHeader>Edit Student Information</ModalHeader>
          <ModalCloseButton />
          <ModalBody maxH="60vh" overflowY="auto">
            {selectedStudent && (
              <VStack spacing={4}>
                <Text fontWeight="bold">{selectedStudent.student_name}</Text>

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
                  <FormLabel>Email</FormLabel>
                  <Input
                    isReadOnly
                    value={editForm.email}
                    placeholder="Enter email"
                    bg="gray.50"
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
                  <FormLabel>Secondary Major</FormLabel>
                  <Input
                    value={editForm.secondary_major}
                    onChange={e => setEditForm({ ...editForm, secondary_major: e.target.value })}
                    placeholder="Enter secondary major"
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
                  <FormLabel>Discipline</FormLabel>
                  <Input
                    value={editForm.discipline}
                    onChange={e => setEditForm({ ...editForm, discipline: e.target.value })}
                    placeholder="Enter discipline"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Discipline Description</FormLabel>
                  <Input
                    value={editForm.discipline_description}
                    onChange={e => setEditForm({ ...editForm, discipline_description: e.target.value })}
                    placeholder="Enter discipline description"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>CGPA</FormLabel>
                  <Input
                    type="number"
                    step="0.01"
                    value={editForm.cgpa}
                    onChange={e => setEditForm({ ...editForm, cgpa: e.target.value })}
                    placeholder="Enter CGPA"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Degree</FormLabel>
                  <Input
                    value={editForm.degree}
                    onChange={e => setEditForm({ ...editForm, degree: e.target.value })}
                    placeholder="Enter degree"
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

export default MajorMinor;