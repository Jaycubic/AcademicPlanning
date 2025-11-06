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
  Skeleton,
  SkeletonText,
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
    {[...Array(10)].map((_, i) => (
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
  const [filterTexts, setFilterTexts] = useState({});
  const [isImporting, setIsImporting] = useState(false);
  const [searchInput, setSearchInput] = useState('');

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

  const handleSubmit = async () => {
    try {
      if (!selectedStudent?.id) throw new Error('Invalid student ID');
      const updated = await majorminorService.updateStudent(selectedStudent.id, editForm);
      const updatedData = {
        ...studentsData,
        data: studentsData.data.map(s => s.id === selectedStudent.id ? { ...s, ...updated.student } : s)
      };
      setStudentsData(updatedData);
      onClose();
      toast({ title: 'Success', description: 'Student updated successfully', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
    }
  };

  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
  const goToNextPage = () => { if (currentPage < studentsData.pages) setCurrentPage(currentPage + 1); };

  const handleCheckboxChange = (column, val, isChecked) => {
    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked && !current.includes(val)) current.push(val);
      else if (!isChecked) current.splice(current.indexOf(val), 1);
      return { ...prev, [column]: current };
    });
  };

  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };

  const handleImport = async () => {
    setIsImporting(true);
    try {
      const result = await majorminorService.importFromSheet();
      toast({ title: 'Success', description: result.message, status: 'success', duration: 3000 });
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
      }
      const data = await majorminorService.getStudents(currentPage, 100, filters, sortField, sortDir);
      setStudentsData(data);
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 3000 });
    } finally {
      setIsImporting(false);
    }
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
          const vals = await majorminorService.getUnique(column, filterText);
          const sorted = vals.sort((a, b) => ('' + a).localeCompare('' + b));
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
        <Input placeholder="Search" size="sm" value={filterText} onChange={e => setFilterText(e.target.value)} />
        <Flex justify="space-between" align="center">
          <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
          <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
          <Text fontSize="sm">{filteredValues.length + (blanksMatch ? 1 : 0)}</Text>
        </Flex>
        <Box height="150px" overflowY="auto" border="1px solid" borderColor="gray.200" borderRadius="md" p={1}>
          {blanksMatch && (
            <Flex align="center" p={1}>
              <Checkbox
                isChecked={columnFilters[column]?.includes('')}
                onChange={e => handleCheckboxChange(column, '', e.target.checked)}
              >
                (Blanks)
              </Checkbox>
            </Flex>
          )}
          {filteredValues.map(val => (
            <Flex key={val} align="center" p={1}>
              <Checkbox
                value={val}
                isChecked={columnFilters[column]?.includes(val)}
                onChange={e => handleCheckboxChange(column, val, e.target.checked)}
              >
                {val}
              </Checkbox>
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
                    Major/Minor Information
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Manage student major and minor records
                  </Text>
                </>
              )}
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

          {/* Controls
          <Flex justify="space-between" align="center" mb={4}>
            <HStack spacing={2}>
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                {isLoading ? (
                  <Skeleton height="40px" width="100%" borderRadius="md" />
                ) : (
                  <Input
                    placeholder="Search students..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                )}
                {(isLoading || searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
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
                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} isDisabled={currentPage === 1} />
                <Button minWidth="100px">Page {currentPage} of {studentsData.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === studentsData.pages} />
              </ButtonGroup>
            )}
          </Flex> */}

          {/* Controls */}
          <Flex justify="space-between" align="center" mb={4}>
            <HStack spacing={2}>
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>

                {isLoading ? (
                  <Skeleton height="40px" width="100%" borderRadius="md" />
                ) : (
                  <Input
                    placeholder="Search students..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                )}

                {/* FIXED SPINNER – now sits inside the Input */}
                {(isLoading || searchInput !== globalFilters.search) && (
                  <InputRightElement
                    pointerEvents="none"
                    children={<Spinner size="sm" />}
                    // ensures perfect centering
                    top="50%"
                    transform="translateY(-50%)"
                  />
                )}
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

            {/* Pagination – unchanged */}
            {isLoading ? (
              <Skeleton height="40px" width="200px" borderRadius="md" />
            ) : (
              <ButtonGroup isAttached>
                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} isDisabled={currentPage === 1} />
                <Button minWidth="100px">Page {currentPage} of {studentsData.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === studentsData.pages} />
              </ButtonGroup>
            )}
          </Flex>


          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${studentsData.data.length} of ${studentsData.total} students`}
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
                      {[...Array(10)].map((_, i) => (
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
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Student ID</Th>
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
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">CGPA</Th>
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
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, student) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontFamily="mono" fontSize="sm" color={textColor}>{student.student_id || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <VStack align="start" spacing={1}>
                          <Text fontWeight="medium" color={textColor}>{student.student_name}</Text>
                          <Text fontSize="sm" color={textColor}>{student.email}</Text>
                        </VStack>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.major || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.secondary_major || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.minor || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Tooltip label={student.discipline_description || 'No description'}>
                          <Text fontSize="sm" color={textColor} cursor="help">{student.discipline || 'N/A'}</Text>
                        </Tooltip>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.cgpa ? parseFloat(student.cgpa).toFixed(2) : 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.degree || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.batch || 'N/A'}</Text>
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
                [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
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

      {/* Edit Modal - unchanged */}
      <Modal isOpen={isOpen} onClose={onClose} size="lg">
        <ModalOverlay />
        <ModalContent maxH="90vh" overflowY="auto">
          <ModalHeader>Edit Student Information</ModalHeader>
          <ModalCloseButton />
          <ModalBody maxH="60vh" overflowY="auto">
            {selectedStudent && (
              <VStack spacing={4}>
                <Text fontWeight="bold">{selectedStudent.student_name}</Text>
                {/* All FormControls remain unchanged */}
                <FormControl><FormLabel>Student ID</FormLabel><Input isReadOnly value={editForm.student_id} bg="gray.50" /></FormControl>
                <FormControl><FormLabel>Student Name</FormLabel><Input isReadOnly value={editForm.student_name} bg="gray.50" /></FormControl>
                <FormControl><FormLabel>Email</FormLabel><Input isReadOnly value={editForm.email} bg="gray.50" /></FormControl>
                <FormControl><FormLabel>Major</FormLabel><Input value={editForm.major} onChange={e => setEditForm({ ...editForm, major: e.target.value })} /></FormControl>
                <FormControl><FormLabel>Secondary Major</FormLabel><Input value={editForm.secondary_major} onChange={e => setEditForm({ ...editForm, secondary_major: e.target.value })} /></FormControl>
                <FormControl><FormLabel>Minor</FormLabel><Input value={editForm.minor} onChange={e => setEditForm({ ...editForm, minor: e.target.value })} /></FormControl>
                <FormControl><FormLabel>Discipline</FormLabel><Input value={editForm.discipline} onChange={e => setEditForm({ ...editForm, discipline: e.target.value })} /></FormControl>
                <FormControl><FormLabel>Discipline Description</FormLabel><Input value={editForm.discipline_description} onChange={e => setEditForm({ ...editForm, discipline_description: e.target.value })} /></FormControl>
                <FormControl><FormLabel>CGPA</FormLabel><Input type="number" step="0.01" value={editForm.cgpa} onChange={e => setEditForm({ ...editForm, cgpa: e.target.value })} /></FormControl>
                <FormControl><FormLabel>Degree</FormLabel><Input value={editForm.degree} onChange={e => setEditForm({ ...editForm, degree: e.target.value })} /></FormControl>
                <FormControl><FormLabel>Batch</FormLabel><Input value={editForm.batch} onChange={e => setEditForm({ ...editForm, batch: e.target.value })} /></FormControl>
              </VStack>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={onClose}>Cancel</Button>
            <Button colorScheme="blue" onClick={handleSubmit}>Save Changes</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default MajorMinor;