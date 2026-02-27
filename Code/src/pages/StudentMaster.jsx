// src/components/StudentMaster.jsx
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
  Skeleton,
  SkeletonText,
  Textarea,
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
import { TableVirtuoso } from 'react-virtuoso';
import { studentMasterService } from '../services/studentMasterService';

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
    {[...Array(17)].map((_, i) => (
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

function StudentMaster() {
  const [studentMasterData, setStudentMasterData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStudentMaster, setSelectedStudentMaster] = useState(null);
  const [editForm, setEditForm] = useState({
    salutation: '',
    first_name: '',
    last_name: '',
    contact_id: '',
    email: '',
    mobile_number: '',
    cvue_studentno: '',
    program_version: '',
    residency_category: '',
    contact_city: '',
    religion: '',
    international_student: false,
    nationality: '',
    withdraw_req_date: '',
    withdrawn_reason: '',
    withdrawn_comment: '',
    withdrawn: false,
    gender: '',
    contact_state: '',
    residence_state: '',
    student_batch: '',
  });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    program_version: [], residency_category: [], contact_city: [], gender: [], contact_state: [], student_batch: [], nationality: [],
    international_student: [], withdrawn: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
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
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const filterableColumns = ['program_version', 'residency_category', 'contact_city', 'gender', 'contact_state', 'student_batch', 'nationality', 'international_student', 'withdrawn'];
  const booleanColumns = ['international_student', 'withdrawn'];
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
        const data = await studentMasterService.getStudentMaster(currentPage, 100, filters, sortField, sortDir);
        setStudentMasterData(data);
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
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  const handleEditClick = (studentMaster) => {
    setSelectedStudentMaster(studentMaster);
    setEditForm({
      salutation: studentMaster.salutation || '',
      first_name: studentMaster.first_name || '',
      last_name: studentMaster.last_name || '',
      contact_id: studentMaster.contact_id || '',
      email: studentMaster.email || '',
      mobile_number: studentMaster.mobile_number || '',
      cvue_studentno: studentMaster.cvue_studentno || '',
      program_version: studentMaster.program_version || '',
      residency_category: studentMaster.residency_category || '',
      contact_city: studentMaster.contact_city || '',
      religion: studentMaster.religion || '',
      international_student: !!studentMaster.international_student,
      nationality: studentMaster.nationality || '',
      withdraw_req_date: studentMaster.withdraw_req_date || '',
      withdrawn_reason: studentMaster.withdrawn_reason || '',
      withdrawn_comment: studentMaster.withdrawn_comment || '',
      withdrawn: !!studentMaster.withdrawn,
      gender: studentMaster.gender || '',
      contact_state: studentMaster.contact_state || '',
      residence_state: studentMaster.residence_state || '',
      student_batch: studentMaster.student_batch || '',
    });
    onOpen();
  };

  const handleSubmit = async () => {
    try {
      if (!selectedStudentMaster?.id) throw new Error('Invalid student master ID');
      const updated = await studentMasterService.updateStudentMaster(selectedStudentMaster.id, editForm);
      const updatedData = {
        ...studentMasterData,
        data: studentMasterData.data.map(s => s.id === selectedStudentMaster.id ? { ...s, ...updated.studentMaster } : s)
      };
      setStudentMasterData(updatedData);
      onClose();
      toast({ title: 'Success', description: 'Student master updated successfully', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
    }
  };

  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
  const goToNextPage = () => { if (currentPage < studentMasterData.pages) setCurrentPage(currentPage + 1); };

  const handleCheckboxChange = (column, val, isChecked) => {
    setLoadingFilters(prev => ({
      ...prev,
      [column]: { ...prev[column], [val || 'blank']: true }
    }));

    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val || '')) current.push(val || '');
      } else {
        const index = current.indexOf(val || '');
        if (index > -1) current.splice(index, 1);
      }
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
      const result = await studentMasterService.importFromSheet();
      toast({ title: 'Success', description: result.message, status: 'success', duration: 3000 });
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
      }
      const data = await studentMasterService.getStudentMaster(currentPage, 100, filters, sortField, sortDir);
      setStudentMasterData(data);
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
    const isBoolean = booleanColumns.includes(column);

    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      if (isBoolean) {
        setBlanksMatch(false);
        let vals = ['false', 'true'];
        if (lcFilter) {
          vals = vals.filter(v =>
            v.includes(lcFilter) ||
            (v === 'true' ? 'Yes' : 'No').toLowerCase().includes(lcFilter)
          );
        }
        const sorted = vals.sort((a, b) => a.localeCompare(b));
        setFilteredValues(sorted);
      } else {
        setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));

        const timer = setTimeout(async () => {
          try {
            const vals = await studentMasterService.getUnique(column, filterText);
            const sorted = vals.sort((a, b) => ('' + a).localeCompare('' + b));
            setFilteredValues(sorted);
          } catch (error) {
            console.error(`Error fetching filtered unique for ${column}:`, error);
          }
        }, 300);

        return () => clearTimeout(timer);
      }
    }, [filterText, column, isBoolean]);

    const handleSelectAll = () => {
      const loadObj = filteredValues.reduce((acc, val) => ({ ...acc, [val]: true }), {});
      if (blanksMatch && !isBoolean) loadObj['blank'] = true;
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      let fullFiltered = filteredValues.map(val => '' + val);
      if (blanksMatch && !isBoolean) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = current.reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), {});
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    const getDisplayValue = (val) => {
      if (isBoolean) {
        return val === 'true' ? 'Yes' : 'No';
      }
      return val;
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
          <Text fontSize="sm">{filteredValues.length + (blanksMatch && !isBoolean ? 1 : 0)}</Text>
        </Flex>
        <Box height="150px" overflowY="auto" border="1px solid" borderColor="gray.200" borderRadius="md" p={1}>
          {!isBoolean && blanksMatch && (
            <Flex align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes('')} onChange={e => handleCheckboxChange(column, '', e.target.checked)}>
                (Blanks)
              </Checkbox>
              {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
            </Flex>
          )}
          {filteredValues.map(val => (
            <Flex key={val} align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes(val)} onChange={e => handleCheckboxChange(column, val, e.target.checked)}>
                {getDisplayValue(val)}
              </Checkbox>
              {loadingFilters[column]?.[val] && <Spinner size="xs" ml="auto" />}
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

  const formatDate = (dateStr) => dateStr ? new Date(dateStr).toLocaleDateString() : 'N/A';
  const boolDisplay = (boolVal) => boolVal ? 'Yes' : 'No';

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
                    Student Master Information
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Manage student master records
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
                    placeholder="Search student master..."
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
                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} isDisabled={currentPage === 1} />
                <Button minWidth="100px">Page {currentPage} of {studentMasterData.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === studentMasterData.pages} />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${studentMasterData.data.length} of ${studentMasterData.total} records`}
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
                      {[...Array(17)].map((_, i) => (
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
                  data={studentMasterData.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={17} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Personal Details</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Contact Details</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Program Version</Text>
                          {renderFilterPopover('program_version')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Residency Category</Text>
                          {renderFilterPopover('residency_category')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Contact City</Text>
                          {renderFilterPopover('contact_city')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Religion</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">International Student</Text>
                          {renderFilterPopover('international_student')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Nationality</Text>
                          {renderFilterPopover('nationality')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Withdraw Req Date</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Withdrawn Reason</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Withdrawn Comment</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Withdrawn</Text>
                          {renderFilterPopover('withdrawn')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Gender</Text>
                          {renderFilterPopover('gender')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Contact State</Text>
                          {renderFilterPopover('contact_state')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Residence State</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Student Batch</Text>
                          {renderFilterPopover('student_batch')}
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <VStack align="start" spacing={1}>
                          <Text fontSize="md" fontWeight="semibold" color={textColor}>
                            {`${(record.salutation ? record.salutation + ' ' : '')}${record.first_name || ''} ${record.last_name || ''}`.trim() || 'N/A'}
                          </Text>
                          <Text fontSize="sm" color={textColor}>CVUE: {record.cvue_studentno || 'N/A'}</Text>
                          {record.contact_id && <Text fontSize="sm" color={textColor}>Contact ID: {record.contact_id}</Text>}
                        </VStack>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <VStack align="start" spacing={1}>
                          <Text fontSize="sm" color={textColor}>Email: {record.email || 'N/A'}</Text>
                          <Text fontSize="sm" color={textColor}>Mobile: {record.mobile_number || 'N/A'}</Text>
                        </VStack>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.program_version || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.residency_category || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.contact_city || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.religion || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{boolDisplay(record.international_student)}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.nationality || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{formatDate(record.withdraw_req_date)}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.withdrawn_reason || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.withdrawn_comment || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{boolDisplay(record.withdrawn)}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.gender || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.contact_state || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.residence_state || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.student_batch || 'N/A'}</Text>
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
              ) : studentMasterData.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                studentMasterData.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="md" fontWeight="semibold">
                        {`${(record.salutation ? record.salutation + ' ' : '')}${record.first_name || ''} ${record.last_name || ''}`.trim() || 'N/A'}
                      </Text>
                      <Text fontSize="sm">CVUE: {record.cvue_studentno || 'N/A'}</Text>
                      {record.contact_id && <Text fontSize="sm">Contact ID: {record.contact_id}</Text>}
                      <Text fontSize="sm">Email: {record.email || 'N/A'}</Text>
                      <Text fontSize="sm">Mobile: {record.mobile_number || 'N/A'}</Text>
                      <Text fontSize="sm">Program Version: {record.program_version || 'N/A'}</Text>
                      <Text fontSize="sm">Residency Category: {record.residency_category || 'N/A'}</Text>
                      <Text fontSize="sm">Contact City: {record.contact_city || 'N/A'}</Text>
                      <Text fontSize="sm">Religion: {record.religion || 'N/A'}</Text>
                      <Text fontSize="sm">International Student: {boolDisplay(record.international_student)}</Text>
                      <Text fontSize="sm">Nationality: {record.nationality || 'N/A'}</Text>
                      <Text fontSize="sm">Withdraw Req Date: {formatDate(record.withdraw_req_date)}</Text>
                      <Text fontSize="sm">Withdrawn Reason: {record.withdrawn_reason || 'N/A'}</Text>
                      <Text fontSize="sm">Withdrawn Comment: {record.withdrawn_comment || 'N/A'}</Text>
                      <Text fontSize="sm">Withdrawn: {boolDisplay(record.withdrawn)}</Text>
                      <Text fontSize="sm">Gender: {record.gender || 'N/A'}</Text>
                      <Text fontSize="sm">Contact State: {record.contact_state || 'N/A'}</Text>
                      <Text fontSize="sm">Residence State: {record.residence_state || 'N/A'}</Text>
                      <Text fontSize="sm">Student Batch: {record.student_batch || 'N/A'}</Text>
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
      <Modal isOpen={isOpen} onClose={onClose} size="xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Edit Student Master Record</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {selectedStudentMaster && (
              <Stack direction="column" spacing={4}>
                <FormControl>
                  <FormLabel>Salutation</FormLabel>
                  <Input value={editForm.salutation} onChange={e => setEditForm({ ...editForm, salutation: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>First Name</FormLabel>
                  <Input value={editForm.first_name} onChange={e => setEditForm({ ...editForm, first_name: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Last Name</FormLabel>
                  <Input value={editForm.last_name} onChange={e => setEditForm({ ...editForm, last_name: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Contact ID</FormLabel>
                  <Input value={editForm.contact_id} onChange={e => setEditForm({ ...editForm, contact_id: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Email</FormLabel>
                  <Input value={editForm.email} onChange={e => setEditForm({ ...editForm, email: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Mobile Number</FormLabel>
                  <Input value={editForm.mobile_number} onChange={e => setEditForm({ ...editForm, mobile_number: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>CVUE Student No</FormLabel>
                  <Input value={editForm.cvue_studentno} onChange={e => setEditForm({ ...editForm, cvue_studentno: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Program Version</FormLabel>
                  <Input value={editForm.program_version} onChange={e => setEditForm({ ...editForm, program_version: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Residency Category</FormLabel>
                  <Input value={editForm.residency_category} onChange={e => setEditForm({ ...editForm, residency_category: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Contact City</FormLabel>
                  <Input value={editForm.contact_city} onChange={e => setEditForm({ ...editForm, contact_city: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Religion</FormLabel>
                  <Input value={editForm.religion} onChange={e => setEditForm({ ...editForm, religion: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>International Student</FormLabel>
                  <Checkbox isChecked={editForm.international_student} onChange={e => setEditForm({ ...editForm, international_student: e.target.checked })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Nationality</FormLabel>
                  <Input value={editForm.nationality} onChange={e => setEditForm({ ...editForm, nationality: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Withdraw Req Date</FormLabel>
                  <Input type="date" value={editForm.withdraw_req_date} onChange={e => setEditForm({ ...editForm, withdraw_req_date: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Withdrawn Reason</FormLabel>
                  <Textarea value={editForm.withdrawn_reason} onChange={e => setEditForm({ ...editForm, withdrawn_reason: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Withdrawn Comment</FormLabel>
                  <Textarea value={editForm.withdrawn_comment} onChange={e => setEditForm({ ...editForm, withdrawn_comment: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Withdrawn</FormLabel>
                  <Checkbox isChecked={editForm.withdrawn} onChange={e => setEditForm({ ...editForm, withdrawn: e.target.checked })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Gender</FormLabel>
                  <Input value={editForm.gender} onChange={e => setEditForm({ ...editForm, gender: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Contact State</FormLabel>
                  <Input value={editForm.contact_state} onChange={e => setEditForm({ ...editForm, contact_state: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Residence State</FormLabel>
                  <Input value={editForm.residence_state} onChange={e => setEditForm({ ...editForm, residence_state: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormLabel>Student Batch</FormLabel>
                  <Input value={editForm.student_batch} onChange={e => setEditForm({ ...editForm, student_batch: e.target.value })} />
                </FormControl>
              </Stack>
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

export default StudentMaster;