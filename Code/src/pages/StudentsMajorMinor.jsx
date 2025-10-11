// src/components/MajorMinor.jsx
import { useState, useEffect } from 'react';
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
  CloudArrowDownIcon,
} from '@heroicons/react/24/outline';
import { majorminorService } from '../services/majorminorService';

function MajorMinor() {
  const [studentsData, setStudentsData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [editForm, setEditForm] = useState({ student_id: '', student_name: '', email: '', major: '', minor: '', degree: '', batch: '' });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const [columnFilters, setColumnFilters] = useState({
    major: [],
    minor: [],
    degree: [],
    batch: [],
  });
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [uniqueValues, setUniqueValues] = useState({
    major: [],
    minor: [],
    degree: [],
    batch: [],
  });
  const [filterTexts, setFilterTexts] = useState({});
  const [isImporting, setIsImporting] = useState(false);

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const filterableColumns = ['major', 'minor', 'degree', 'batch'];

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
      minor: student.minor || '',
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

  // Handle column filter change
  const handleColumnFilterChange = (column, values) => {
    setColumnFilters(prev => ({ ...prev, [column]: values }));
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

  // Render filter popover
  const renderFilterPopover = (column) => {
    const filterText = filterTexts[column] || '';
    const filteredValues = uniqueValues[column]?.filter(val => (val || '').toLowerCase().includes(filterText.toLowerCase())) || [];
    const handleSelectAll = () => {
      const allValues = uniqueValues[column].map(val => val ? val.toString() : '');
      handleColumnFilterChange(column, allValues);
    };
    const handleClear = () => {
      handleColumnFilterChange(column, []);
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
                <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
                <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
                {/* Skip Filter by color and condition for simplicity */}
                <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
                <Input 
                  placeholder="Search" 
                  size="sm" 
                  value={filterText}
                  onChange={e => setFilterTexts({ ...filterTexts, [column]: e.target.value })}
                />
                <Flex justify="space-between" align="center">
                  <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
                  <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
                  <Text fontSize="sm">{uniqueValues[column]?.length || 0}</Text>
                </Flex>
                <Box overflowY="auto" maxH="150px" border="1px solid" borderColor="gray.200" borderRadius="md" p={2}>
                  <CheckboxGroup value={columnFilters[column]} onChange={(vals) => handleColumnFilterChange(column, vals)}>
                    <VStack align="start" spacing={1}>
                      <Checkbox value="">(Blanks)</Checkbox>
                      {filteredValues.map((val) => (
                        <Checkbox key={val || 'null'} value={val || ''}>{val || '(Blank)'}</Checkbox>
                      ))}
                    </VStack>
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
            </VStack>
          </Flex>

          {/* Global Search */}
          <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
            <InputGroup maxW={{ md: '300px' }}>
              <InputLeftElement pointerEvents="none">
                <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
              </InputLeftElement>
              <Input
                placeholder="Search students..."
                value={globalFilters.search}
                onChange={e => setGlobalFilters({ ...globalFilters, search: e.target.value })}
              />
            </InputGroup>
          </Stack>

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {studentsData.data.length} of {studentsData.total} students
          </Text>
        </Box>

        {/* Students Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto" maxHeight="calc(100vh - 300px)" position="relative">
              <Table>
                <Thead position="sticky" top={0} zIndex={1}>
                  <Tr bg={gradientBg}>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      Student ID
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Student Info</Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text>Major</Text>
                        {renderFilterPopover('major')}
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text>Minor</Text>
                        {renderFilterPopover('minor')}
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text>Degree</Text>
                        {renderFilterPopover('degree')}
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text>Batch</Text>
                        {renderFilterPopover('batch')}
                      </Flex>
                    </Th>
                    <Th color="white" borderBottom="1px solid white">Actions</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {isLoading ? (
                    <Tr>
                      <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor}>
                        <Spinner size="sm" mr={2} /> Loading...
                      </Td>
                    </Tr>
                  ) : studentsData.data.length === 0 ? (
                    <Tr>
                      <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor}>
                        No students found
                      </Td>
                    </Tr>
                  ) : (
                    studentsData.data.map(student => (
                      <Tr key={student.id} _hover={{ bg: 'gray.50' }}>
                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                          <Text fontFamily="mono" fontSize="sm" color={textColor}>
                            {student.student_id || 'N/A'}
                          </Text>
                        </Td>
                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                          <VStack align="start" spacing={1}>
                            <Text fontWeight="medium">{student.student_name}</Text>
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
                            {student.minor || 'N/A'}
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
                      </Tr>
                    ))
                  )}
                </Tbody>
              </Table>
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
                      <Text fontWeight="bold">ID: {student.student_id}</Text>
                      <VStack align="start" spacing={1}>
                        <Text fontWeight="medium">{student.student_name}</Text>
                        <Text fontSize="sm" color={textColor}>{student.email}</Text>
                      </VStack>
                      <Text fontSize="sm">Major: {student.major || 'N/A'}</Text>
                      <Text fontSize="sm">Minor: {student.minor || 'N/A'}</Text>
                      <Text fontSize="sm">Degree: {student.degree || 'N/A'}</Text>
                      <Text fontSize="sm">Batch: {student.batch || 'N/A'}</Text>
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
      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Edit Student Information</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {selectedStudent && (
              <VStack spacing={4}>
                <Text fontWeight="bold">{selectedStudent.student_name}</Text>

                <FormControl>
                  <FormLabel>Student ID</FormLabel>
                  <Input
                    value={editForm.student_id}
                    onChange={e => setEditForm({ ...editForm, student_id: e.target.value })}
                    placeholder="Enter student ID"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Student Name</FormLabel>
                  <Input
                    value={editForm.student_name}
                    onChange={e => setEditForm({ ...editForm, student_name: e.target.value })}
                    placeholder="Enter student name"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Email</FormLabel>
                  <Input
                    value={editForm.email}
                    onChange={e => setEditForm({ ...editForm, email: e.target.value })}
                    placeholder="Enter email"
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