// src/components/SportsRegisteredStudents.jsx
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
  Select,
  Checkbox,
  Skeleton,
  SkeletonText,
  AlertDialog,
  AlertDialogOverlay,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogBody,
  AlertDialogFooter,
  Badge,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  TrashIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  PlusIcon,
  MinusIcon,
  CalendarIcon,
  CloudArrowDownIcon,
  XMarkIcon,
  ArrowPathRoundedSquareIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { sportsRegisteredStudentsService } from '../services/sportsRegisteredStudentsService';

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
    {[...Array(7)].map((_, i) => (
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

const triggerTextDownload = (filename, content) => {
  if (!content) return;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'ineligible_records.txt';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

function SportsRegisteredStudents() {
  const [studentsData, setStudentsData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [isEditModal, setIsEditModal] = useState(true); // true for edit, false for add/drop
  const [editForm, setEditForm] = useState({ stu_num: '', student_name: '', sports_course: '', coach_name: '', term: '', add_drop_date: '', old_sports_course: '' });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    sports_course: [],
    term: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [filterTexts, setFilterTexts] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [sportsCourses, setSportsCourses] = useState([]);
  const [courseSearch, setCourseSearch] = useState('');
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deleteId, setDeleteId] = useState(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isImportingRescheduled, setIsImportingRescheduled] = useState(false);

  // ...

  const handleImport = async () => {
    setIsImporting(true);
    try {
      // Import Students
      const studentResult = await sportsRegisteredStudentsService.importFromSheet();
      toast({ title: 'Students Imported', description: studentResult.message, status: 'success', duration: 3000 });

      // Automatically download text dump if there are ineligible records
      if (studentResult?.reportText) {
        triggerTextDownload(
          studentResult.reportFileName || `sports_registered_students_ineligible_${Date.now()}.txt`,
          studentResult.reportText
        );
        toast({
          title: 'Ineligible Records Report Downloaded',
          description: `Downloaded text report with ${studentResult.ineligibleCount} ineligible student record(s).`,
          status: 'warning',
          duration: 7000,
          isClosable: true,
        });
      }

      // Import Schedule
      const scheduleResult = await sportsRegisteredStudentsService.importScheduleFromSheet();
      toast({ title: 'Schedule Imported', description: scheduleResult.message, status: 'success', duration: 3000 });

      // Refresh data
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
      }
      const data = await sportsRegisteredStudentsService.getSportsRegisteredStudents(currentPage, 100, filters, sortField, sortDir);
      setStudentsData(data);
    } catch (error) {
      const errorData = error.response?.data;
      if (errorData?.reportText) {
        triggerTextDownload(
          errorData.reportFileName || `sports_registered_students_ineligible_${Date.now()}.txt`,
          errorData.reportText
        );
      }
      toast({ title: 'Error', description: errorData?.message || error.message, status: 'error', duration: 5000, isClosable: true });
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportRescheduled = async () => {
    setIsImportingRescheduled(true);
    try {
      const result = await sportsRegisteredStudentsService.importRescheduledSportsData();
      toast({ title: 'Rescheduled Classes Imported', description: result.message, status: 'success', duration: 3000 });
      // Schedule doesn't usually need a table refresh since this page is for students registrations,
      // but if the user wants it to trigger a refresh we can.
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 3000 });
    } finally {
      setIsImportingRescheduled(false);
    }
  };

  const handleImportAddDrop = async () => {
    try {
      toast({ title: 'Add/Drop Process Started', description: 'The intelligent Add/Drop process has started in the background.', status: 'info', duration: 3000 });

      const response = await sportsRegisteredStudentsService.importAddDropData();

      toast({ title: 'Add/Drop Completed', description: response.message || 'Add/Drop process finished.', status: 'success', duration: 4000 });

      // Automatically download text dump if there are ineligible records
      if (response?.reportText) {
        triggerTextDownload(
          response.reportFileName || `sports_add_drop_ineligible_${Date.now()}.txt`,
          response.reportText
        );
        toast({
          title: 'Add/Drop Ineligible Report Downloaded',
          description: `Downloaded text report with ${response.ineligibleCount} ineligible/skipped record(s).`,
          status: 'warning',
          duration: 7000,
          isClosable: true,
        });
      }

      // Refresh data
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
      }
      const data = await sportsRegisteredStudentsService.getSportsRegisteredStudents(currentPage, 100, filters, sortField, sortDir);
      setStudentsData(data);
    } catch (error) {
      console.error('Error with Add/Drop process:', error);
      const errorData = error.response?.data;
      if (errorData?.reportText) {
        triggerTextDownload(
          errorData.reportFileName || `sports_add_drop_ineligible_${Date.now()}.txt`,
          errorData.reportText
        );
      }
      const errorMsg = errorData?.message || errorData?.error || error.message || 'Process failed';
      toast({
        title: 'Add/Drop Failed',
        description: errorMsg,
        status: 'error',
        duration: 8000,
        isClosable: true,
      });
    }
  };

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { isOpen: isDeleteOpen, onOpen: onDeleteOpen, onClose: onDeleteClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const filterableColumns = ['sports_course', 'term'];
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
        const data = await sportsRegisteredStudentsService.getSportsRegisteredStudents(currentPage, 100, filters, sortField, sortDir);
        setStudentsData(data);
      } catch (error) {
        toast({
          title: 'Error loading data',
          description: error.response?.data?.message || error.response?.data?.error || error.message,
          status: 'error',
          duration: 4000,
          isClosable: true,
        });
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  useEffect(() => {
    const fetchCourses = async () => {
      try {
        const courses = await sportsRegisteredStudentsService.getUniqueSportsCoursesWithCoaches(courseSearch);
        setSportsCourses(courses);
      } catch (error) {
        console.error('Error fetching sports courses:', error);
      }
    };
    fetchCourses();
  }, [courseSearch]);

  const handleEditClick = (student) => {
    setSelectedStudent(student);
    setEditForm({
      stu_num: student.stu_num || '',
      student_name: student.student_name || '',
      sports_course: student.sports_course || '',
      coach_name: student.coach_name || '',
      term: student.term || '',
      add_drop_date: student.add_drop_date || '',
      old_sports_course: '',
    });
    setIsEditModal(true);
    onOpen();
  };

  const handleAddDropClick = (student) => {
    setSelectedStudent(student);
    setEditForm({
      stu_num: student.stu_num || '',
      student_name: student.student_name || '',
      sports_course: '',
      coach_name: '',
      term: student.term || '',
      add_drop_date: '',
      old_sports_course: student.sports_course || '',
    });
    setIsEditModal(false);
    onOpen();
  };

  const handleCourseChange = (e) => {
    const selectedCourse = e.target.value;
    setEditForm(prev => ({ ...prev, sports_course: selectedCourse }));
    const selected = sportsCourses.find(c => c.sports_course === selectedCourse);
    if (selected) {
      setEditForm(prev => ({ ...prev, coach_name: selected.coach_name }));
    }
  };

  const handleSubmit = async () => {
    try {
      if (isEditModal) {
        if (!selectedStudent?.id) throw new Error('Invalid student ID');
        const updated = await sportsRegisteredStudentsService.updateSportsRegisteredStudent(selectedStudent.id, editForm);
        const updatedData = {
          ...studentsData,
          data: studentsData.data.map(s => s.id === selectedStudent.id ? { ...s, ...updated.record } : s)
        };
        setStudentsData(updatedData);
        toast({ title: 'Success', description: 'Record updated successfully', status: 'success', duration: 2000 });
      } else {
        if (!editForm.add_drop_date || !editForm.sports_course || editForm.sports_course === editForm.old_sports_course) {
          throw new Error('Please select a different sports course and date');
        }
        const recordData = {
          stu_num: editForm.stu_num,
          student_name: editForm.student_name,
          term: editForm.term,
          sports_course: editForm.sports_course,
          add_drop_date: editForm.add_drop_date,
          old_sports_course: editForm.old_sports_course,
        };
        const newRecord = await sportsRegisteredStudentsService.createAddDropRecord(recordData);
        // Refresh data after create
        const filters = { ...globalFilters };
        for (const col in columnFilters) {
          if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
        }
        const refreshedData = await sportsRegisteredStudentsService.getSportsRegisteredStudents(currentPage, 100, filters, sortField, sortDir);
        setStudentsData(refreshedData);
        toast({ title: 'Success', description: 'Enrollment updated successfully', status: 'success', duration: 2000 });
      }
      onClose();
    } catch (error) {
      toast({
        title: 'Error',
        description: error.response?.data?.message || error.response?.data?.error || error.message,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    }
  };

  const handleDeleteClick = (id) => {
    setDeleteId(id);
    onDeleteOpen();
  };

  const confirmDelete = async () => {
    try {
      await sportsRegisteredStudentsService.deleteSportsRegisteredStudent(deleteId);
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
      }
      const refreshedData = await sportsRegisteredStudentsService.getSportsRegisteredStudents(currentPage, 100, filters, sortField, sortDir);
      setStudentsData(refreshedData);
      toast({ title: 'Success', description: 'Record deleted successfully', status: 'success', duration: 2000 });
    } catch (error) {
      toast({
        title: 'Error',
        description: error.response?.data?.message || error.response?.data?.error || error.message,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    }
    onDeleteClose();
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

  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);

    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));

      const timer = setTimeout(async () => {
        try {
          if (column === 'sports_course') {
            const vals = await sportsRegisteredStudentsService.getUniqueSportsCoursesWithCoaches(filterText);
            setFilteredValues(vals.map(c => c.sports_course));
          } else {
            // For term, assume getUnique endpoint if added, else fallback to full data unique
            const data = await sportsRegisteredStudentsService.getSportsRegisteredStudents(1, 1000, {}, '', ''); // Temp fetch for unique
            const uniqueTerms = [...new Set(data.data.map(d => d.term).filter(t => t !== null && t !== ''))];
            const filtered = uniqueTerms.filter(t => ('' + t).toLowerCase().includes(lcFilter));
            setFilteredValues(filtered);
          }
        } catch (error) {
          console.error(`Error fetching filtered unique for ${column}:`, error);
        }
      }, 300);

      return () => clearTimeout(timer);
    }, [filterText, column]);

    const handleSelectAll = () => {
      const fullFiltered = [...filteredValues];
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

  const renderAddDropDate = (dateVal) => {
    if (!dateVal || dateVal === 'N/A') {
      return <Text fontSize="sm" color={textColor}>N/A</Text>;
    }
    const parts = dateVal.split(' - ');
    if (parts.length === 2) {
      const [dateStr, status] = parts;
      const colorScheme = status.toUpperCase() === 'ENROLLED' ? 'green' : 'red';
      return (
        <Badge colorScheme={colorScheme} fontSize="sm">
          {status} on {dateStr}
        </Badge>
      );
    }
    return <Text fontSize="sm" color={textColor}>{dateVal}</Text>;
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
                    Sports-Registered Students Records
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Manage sports-registered students records
                  </Text>
                </>
              )}
            </Box>

            <HStack align="flex-end" spacing={2}>
              <Button
                leftIcon={<CalendarIcon className="h-5 w-5" />}
                onClick={handleImportRescheduled}
                isDisabled={isImportingRescheduled || isImporting}
                colorScheme="orange"
                variant="solid"
                size="sm"
              >
                Rescheduled Classes
              </Button>
              <Button
                leftIcon={<ArrowPathRoundedSquareIcon className="h-5 w-5" />}
                onClick={handleImportAddDrop}
                isDisabled={isImporting}
                colorScheme="purple"
                variant="solid"
                size="sm"
              >
                Add/Drop
              </Button>
              <Tooltip label="Import from Sheet" hasArrow>
                <IconButton
                  icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
                  onClick={handleImport}
                  isDisabled={isImporting}
                  aria-label="Import from Sheet"
                />
              </Tooltip>
            </HStack>
          </Flex>

          {/* Controls */}
          <Flex justify="space-between" align="center" mb={4}>
            <HStack spacing={2}>
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                {isLoading ? (
                  <Skeleton height="40px" flex="1" startColor="gray.100" endColor="gray.200" />
                ) : (
                  <Input
                    placeholder="Search by student name or stu_num..."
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
                <Button minWidth="100px">Page {currentPage} of {studentsData.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === studentsData.pages} />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${studentsData.data.length} of ${studentsData.total} records`}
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
                      {[...Array(7)].map((_, i) => (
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
                        <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Stu Num</Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Student Name</Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Sports Course</Text>
                          {renderFilterPopover('sports_course')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Coach Name</Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Term</Text>
                          {renderFilterPopover('term')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Add/Drop Date</Th>
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, student) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontFamily="mono" fontSize="sm" color={textColor}>{student.stu_num || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.student_name || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.sports_course || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.coach_name || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{student.term || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        {renderAddDropDate(student.add_drop_date)}
                      </Td>
                      <Td borderColor={borderColor}>
                        <HStack spacing={2}>
                          <Tooltip label="Edit record" hasArrow>
                            <IconButton
                              icon={<PencilSquareIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="blue"
                              size="sm"
                              onClick={() => handleEditClick(student)}
                            />
                          </Tooltip>
                          <Tooltip label="Delete record" hasArrow>
                            <IconButton
                              icon={<TrashIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="red"
                              size="sm"
                              onClick={() => handleDeleteClick(student.id)}
                            />
                          </Tooltip>
                          <Tooltip label="Add/Drop record" hasArrow>
                            <IconButton
                              icon={<PlusIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="green"
                              size="sm"
                              onClick={() => handleAddDropClick(student)}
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
                <Text color={textColor}>No records found</Text>
              ) : (
                studentsData.data.map(student => (
                  <Card key={student.id} bg={bgColor} w="100%" p={4}>
                    <VStack align="start" spacing={2}>
                      <Text fontWeight="bold" color={textColor}>Stu Num: {student.stu_num}</Text>
                      <Text fontSize="sm" color={textColor}>Name: {student.student_name}</Text>
                      <Text fontSize="sm" color={textColor}>Sports Course: {student.sports_course || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Coach: {student.coach_name || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Term: {student.term || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Add/Drop Date: {renderAddDropDate(student.add_drop_date)}</Text>
                      <HStack spacing={2}>
                        <IconButton
                          icon={<PencilSquareIcon className="h-4 w-4" />}
                          variant="outline"
                          colorScheme="blue"
                          size="sm"
                          onClick={() => handleEditClick(student)}
                        />
                        <IconButton
                          icon={<TrashIcon className="h-4 w-4" />}
                          variant="outline"
                          colorScheme="red"
                          size="sm"
                          onClick={() => handleDeleteClick(student.id)}
                        />
                        <IconButton
                          icon={<PlusIcon className="h-4 w-4" />}
                          variant="outline"
                          colorScheme="green"
                          size="sm"
                          onClick={() => handleAddDropClick(student)}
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

      {/* Edit/AddDrop Modal */}
      <Modal isOpen={isOpen} onClose={onClose} size="lg">
        <ModalOverlay />
        <ModalContent maxH="90vh" overflowY="auto">
          <ModalHeader>{isEditModal ? 'Edit Record' : 'Add/Drop Record'}</ModalHeader>
          <ModalCloseButton />
          <ModalBody maxH="60vh" overflowY="auto">
            {selectedStudent && (
              <VStack spacing={4}>
                <Text fontWeight="bold">{selectedStudent.student_name} ({selectedStudent.stu_num})</Text>
                <FormControl isDisabled={!isEditModal}>
                  <FormLabel>Stu Num</FormLabel>
                  <Input isReadOnly value={editForm.stu_num} bg="gray.50" />
                </FormControl>
                <FormControl isDisabled={!isEditModal}>
                  <FormLabel>Student Name</FormLabel>
                  <Input isReadOnly value={editForm.student_name} bg="gray.50" />
                </FormControl>
                <FormControl>
                  <FormLabel>Sports Course</FormLabel>
                  <Select value={editForm.sports_course} onChange={handleCourseChange} placeholder="Select course">
                    {sportsCourses.map(course => (
                      <option key={course.sports_course} value={course.sports_course}>
                        {course.sports_course}
                      </option>
                    ))}
                  </Select>
                </FormControl>
                <FormControl>
                  <FormLabel>Coach Name</FormLabel>
                  <Input value={editForm.coach_name} isReadOnly bg="gray.50" />
                </FormControl>
                <FormControl isDisabled={!isEditModal}>
                  <FormLabel>Term</FormLabel>
                  <Input value={editForm.term} bg="gray.50" />
                </FormControl>
                <FormControl isRequired={!isEditModal}>
                  <FormLabel>Add/Drop Date</FormLabel>
                  <InputGroup>
                    <InputLeftElement pointerEvents="none">
                      <CalendarIcon className="h-5 w-5 text-gray.400" />
                    </InputLeftElement>
                    {isEditModal ? (
                      <Input
                        value={editForm.add_drop_date}
                        onChange={e => setEditForm({ ...editForm, add_drop_date: e.target.value })}
                        placeholder="Enter date"
                      />
                    ) : (
                      <Input
                        type="date"
                        value={editForm.add_drop_date}
                        onChange={e => setEditForm({ ...editForm, add_drop_date: e.target.value })}
                        placeholder="Select date"
                      />
                    )}
                  </InputGroup>
                </FormControl>
              </VStack>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={onClose}>Cancel</Button>
            <Button colorScheme="blue" onClick={handleSubmit}>Save Changes</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Delete Confirmation Dialog */}
      <AlertDialog isOpen={isDeleteOpen} onClose={onDeleteClose}>
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              Delete Record
            </AlertDialogHeader>
            <AlertDialogBody>
              Are you sure? You can't undo this action.
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button variant="outline" mr={3} onClick={onDeleteClose}>
                Cancel
              </Button>
              <Button colorScheme="red" onClick={confirmDelete}>
                Delete
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Box>
  );
}

export default SportsRegisteredStudents;
