// src/components/EndTermSemFacultyFeedback.jsx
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
  Skeleton,
  SkeletonText,
  Textarea,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  CloudArrowDownIcon,
  XMarkIcon,
  EyeIcon,
  EyeSlashIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { endTermSemFacultyFeedbackService } from '../services/endTermSemFacultyFeedbackService';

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

const SkeletonRow = ({ numColumns = 31 }) => (
  <Tr>
    {[...Array(numColumns)].map((_, i) => (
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

function EndTermSemFacultyFeedback() {
  const columns = [
    { key: 'term', label: 'Term', filterable: true, formatter: 'text' },
    { key: 'course_offering', label: 'Course Offering', filterable: true, formatter: 'text' },
    { key: 'credits', label: 'Credits', filterable: false, formatter: 'text' },
    { key: 'booked_places', label: 'Booked Places', filterable: false, formatter: 'text' },
    { key: 'department_account_name', label: 'Department', filterable: true, formatter: 'text' },
    { key: 'avg_rating', label: 'Avg Rating (Q1-22)', filterable: false, formatter: 'average', computed: true },
    { key: 'primary_faculty_full_name', label: 'Primary Faculty', filterable: true, formatter: 'text' },
    { key: 'pf_visiting', label: 'Primary Visiting', filterable: true, formatter: 'bool' },
    { key: 'primary_endterm_instructor_average', label: 'Primary Instr Avg', filterable: false, formatter: 'average' },
    { key: 'primary_endterm_course_average', label: 'Primary Course Avg', filterable: false, formatter: 'average' },
    { key: 'primary_endterm_response_count', label: 'Primary Response Count', filterable: false, formatter: 'text' },
    { key: 'primary_faculty_credits', label: 'Primary Faculty Credits', filterable: false, formatter: 'text' },
    { key: 'secondary_faculty_full_name', label: 'Secondary Faculty', filterable: false, formatter: 'text' },
    { key: 'sf_visiting', label: 'Secondary Visiting', filterable: false, formatter: 'bool' },
    { key: 'secondary_endterm_instructor_average', label: 'Secondary Instr Avg', filterable: false, formatter: 'average' },
    { key: 'secondary_endterm_course_average', label: 'Secondary Course Avg', filterable: false, formatter: 'average' },
    { key: 'secondary_endterm_response_count', label: 'Secondary Response Count', filterable: false, formatter: 'text' },
    { key: 'secondary_faculty_credits', label: 'Secondary Faculty Credits', filterable: false, formatter: 'text' },
    { key: 'third_faculty_full_name', label: 'Third Faculty', filterable: false, formatter: 'text' },
    { key: 'tf_visiting', label: 'Third Visiting', filterable: false, formatter: 'bool' },
    { key: 'third_endterm_instructor_average', label: 'Third Instr Avg', filterable: false, formatter: 'average' },
    { key: 'third_endterm_course_average', label: 'Third Course Avg', filterable: false, formatter: 'average' },
    { key: 'third_endterm_response_count', label: 'Third Response Count', filterable: false, formatter: 'text' },
    { key: 'third_faculty_credits', label: 'Third Faculty Credits', filterable: false, formatter: 'text' },
    { key: 'fourth_faculty_full_name', label: 'Fourth Faculty', filterable: false, formatter: 'text' },
    { key: 'ff_visiting', label: 'Fourth Visiting', filterable: false, formatter: 'bool' },
    { key: 'fourth_endterm_course_average', label: 'Fourth Course Avg', filterable: false, formatter: 'average' },
    { key: 'fourth_endterm_instructor_average', label: 'Fourth Instr Avg', filterable: false, formatter: 'average' },
    { key: 'fourth_endterm_response_count', label: 'Fourth Response Count', filterable: false, formatter: 'text' },
    { key: 'fourth_faculty_credits', label: 'Fourth Faculty Credits', filterable: false, formatter: 'text' },
    { key: 'comments', label: 'Comments', filterable: false, formatter: 'text' },
  ];

  const [feedbackData, setFeedbackData] = useState({ data: [], total: 0, page: 1, pages: 1, questions: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedFeedback, setSelectedFeedback] = useState(null);
  const [selectedRowForQuestions, setSelectedRowForQuestions] = useState(null);
  const [editForm, setEditForm] = useState({
    pf_visiting: false,
    primary_faculty_full_name: '',
    primary_endterm_instructor_average: 0,
    primary_endterm_course_average: 0,
    primary_endterm_response_count: 0,
    primary_faculty_credits: 0,
    sf_visiting: false,
    secondary_faculty_full_name: '',
    secondary_endterm_instructor_average: 0,
    secondary_endterm_course_average: 0,
    secondary_endterm_response_count: 0,
    secondary_faculty_credits: 0,
    tf_visiting: false,
    third_faculty_full_name: '',
    third_endterm_instructor_average: 0,
    third_endterm_course_average: 0,
    third_endterm_response_count: 0,
    third_faculty_credits: 0,
    ff_visiting: false,
    fourth_faculty_full_name: '',
    fourth_endterm_course_average: 0,
    fourth_endterm_instructor_average: 0,
    fourth_endterm_response_count: 0,
    fourth_faculty_credits: 0,
    comments: '',
  });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    term: [], department_account_name: [], pf_visiting: [], primary_faculty_full_name: [], course_offering: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [isImporting, setIsImporting] = useState(false);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [altPressed, setAltPressed] = useState(false);
  const [selectedForHide, setSelectedForHide] = useState(new Set());
  const [isHiding, setIsHiding] = useState(false);

  const hiddenColumns = isHiding ? selectedForHide : new Set();

  const toast = useToast();
  const { isOpen: isEditOpen, onOpen: onEditOpen, onClose: onEditClose } = useDisclosure();
  const { isOpen: isQuestionsOpen, onOpen: onQuestionsOpen, onClose: onQuestionsClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');
  const hiddenBg = useColorModeValue('yellow.50', 'gray.700');
  const hiddenBorderColor = useColorModeValue('orange.400', 'orange.600');

  const filterableColumns = ['term', 'department_account_name', 'pf_visiting', 'primary_faculty_full_name', 'course_offering'];
  const booleanColumns = ['pf_visiting'];
  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

  const toggleColumnSelection = useCallback((key) => {
    setSelectedForHide((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(key)) {
        newSet.delete(key);
      } else {
        newSet.add(key);
      }
      return newSet;
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Alt') {
        setAltPressed(true);
      }
    };
    const handleKeyUp = (e) => {
      if (e.key === 'Alt') {
        setAltPressed(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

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
        const data = await endTermSemFacultyFeedbackService.getEndTermSemFacultyFeedback(currentPage, 100, filters, sortField, sortDir);
        setFeedbackData(data);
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

  const computeAvgRating = (record) => {
    const qs = [record.q1, record.q2, record.q3, record.q4, record.q5, record.q6, record.q7, record.q8, record.q9, record.q10,
                record.q11, record.q12, record.q13, record.q14, record.q15, record.q16, record.q17, record.q18, record.q19, record.q20,
                record.q21, record.q22].map(q => Number(q)).filter(q => !isNaN(q));
    return qs.length > 0 ? (qs.reduce((a, b) => a + b, 0) / qs.length).toFixed(2) : 'N/A';
  };

  const handleRowDoubleClick = useCallback((record) => {
    setSelectedRowForQuestions(record);
    onQuestionsOpen();
  }, [onQuestionsOpen]);

  const handleEditClick = (feedback) => {
    setSelectedFeedback(feedback);
    setEditForm({
      pf_visiting: !!feedback.pf_visiting,
      primary_faculty_full_name: feedback.primary_faculty_full_name || '',
      primary_endterm_instructor_average: Number(feedback.primary_endterm_instructor_average) || 0,
      primary_endterm_course_average: Number(feedback.primary_endterm_course_average) || 0,
      primary_endterm_response_count: Number(feedback.primary_endterm_response_count) || 0,
      primary_faculty_credits: Number(feedback.primary_faculty_credits) || 0,
      sf_visiting: !!feedback.sf_visiting,
      secondary_faculty_full_name: feedback.secondary_faculty_full_name || '',
      secondary_endterm_instructor_average: Number(feedback.secondary_endterm_instructor_average) || 0,
      secondary_endterm_course_average: Number(feedback.secondary_endterm_course_average) || 0,
      secondary_endterm_response_count: Number(feedback.secondary_endterm_response_count) || 0,
      secondary_faculty_credits: Number(feedback.secondary_faculty_credits) || 0,
      tf_visiting: !!feedback.tf_visiting,
      third_faculty_full_name: feedback.third_faculty_full_name || '',
      third_endterm_instructor_average: Number(feedback.third_endterm_instructor_average) || 0,
      third_endterm_course_average: Number(feedback.third_endterm_course_average) || 0,
      third_endterm_response_count: Number(feedback.third_endterm_response_count) || 0,
      third_faculty_credits: Number(feedback.third_faculty_credits) || 0,
      ff_visiting: !!feedback.ff_visiting,
      fourth_faculty_full_name: feedback.fourth_faculty_full_name || '',
      fourth_endterm_course_average: Number(feedback.fourth_endterm_course_average) || 0,
      fourth_endterm_instructor_average: Number(feedback.fourth_endterm_instructor_average) || 0,
      fourth_endterm_response_count: Number(feedback.fourth_endterm_response_count) || 0,
      fourth_faculty_credits: Number(feedback.fourth_faculty_credits) || 0,
      comments: feedback.comments || '',
    });
    onEditOpen();
  };

  const handleSubmit = async () => {
    try {
      if (!selectedFeedback?.id) throw new Error('Invalid feedback ID');
      const updated = await endTermSemFacultyFeedbackService.updateEndTermSemFacultyFeedback(selectedFeedback.id, editForm);
      const updatedData = {
        ...feedbackData,
        data: feedbackData.data.map(f => f.id === selectedFeedback.id ? { ...f, ...updated.endTermSemFacultyFeedback } : f)
      };
      setFeedbackData(updatedData);
      onEditClose();
      toast({ title: 'Success', description: 'Feedback updated successfully', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
    }
  };

  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
  const goToNextPage = () => { if (currentPage < feedbackData.pages) setCurrentPage(currentPage + 1); };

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
      const result = await endTermSemFacultyFeedbackService.importFromSheet();
      toast({ title: 'Success', description: result.message, status: 'success', duration: 3000 });
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
      }
      const data = await endTermSemFacultyFeedbackService.getEndTermSemFacultyFeedback(currentPage, 100, filters, sortField, sortDir);
      setFeedbackData(data);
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
            const vals = await endTermSemFacultyFeedbackService.getUnique(column, filterText);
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

  const buildHeaderCells = useCallback((altPressed, hiddenColumns, selectedForHide, toggleColumnSelection) => {
    const cells = [];
    let hiddenCount = 0;
    const shouldHide = !altPressed && hiddenColumns.size > 0;
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      if (shouldHide && hiddenColumns.has(col.key)) {
        hiddenCount++;
        continue;
      }
      if (hiddenCount > 0) {
        cells.push(
          <Th
            key={`hidden-h-${i}`}
            colSpan={hiddenCount}
            color="white"
            borderBottom="1px solid white"
            bg={gradientBg}
            fontWeight="bold"
            textAlign="center"
            px={2}
            py={1}
          >
            Hidden Columns ({hiddenCount})
          </Th>
        );
        hiddenCount = 0;
      }
      const isLast = i === columns.length - 1;
      const borderRight = isLast ? "none" : "1px solid white";
      cells.push(
        <Th key={col.key} color="white" borderRight={borderRight} borderBottom="1px solid white">
          <Flex justify="space-between" align="center" w="100%">
            <Box
              flex="1"
              cursor={altPressed ? "pointer" : "default"}
              onClick={altPressed ? () => toggleColumnSelection(col.key) : undefined}
              _hover={altPressed ? { bg: 'whiteAlpha.100' } : {}}
              px={1}
              py={0.5}
              borderRadius="sm"
              position="relative"
              title={altPressed ? "Click to select for hiding" : ""}
            >
              <Text color="white" fontSize="xs" whiteSpace="nowrap">
                {col.label}
              </Text>
              {altPressed && selectedForHide.has(col.key) && (
                <Box
                  position="absolute"
                  top={0}
                  right={0}
                  w={2}
                  h={2}
                  bg="green.300"
                  borderRadius="full"
                />
              )}
            </Box>
            {col.filterable && (
              <IconButton
                icon={<FunnelIcon className="h-3 w-3" />}
                variant="ghost"
                size="xs"
                aria-label={`Filter ${col.label}`}
                onClick={(e) => e.stopPropagation()}
              />
            )}
          </Flex>
        </Th>
      );
    }
    if (hiddenCount > 0) {
      cells.push(
        <Th
          key="hidden-h-end"
          colSpan={hiddenCount}
          color="white"
          borderBottom="1px solid white"
          bg={gradientBg}
          fontWeight="bold"
          textAlign="center"
          px={2}
          py={1}
        >
          Hidden Columns ({hiddenCount})
        </Th>
      );
    }
    return cells;
  }, [gradientBg]);

  const buildBodyCells = useCallback((record, hiddenColumns) => {
    const cells = [];
    let hiddenCount = 0;
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      if (hiddenColumns.has(col.key)) {
        hiddenCount++;
        continue;
      }
      if (hiddenCount > 0) {
        cells.push(
          <Td
            key={`hidden-b-${i}`}
            colSpan={hiddenCount}
            borderColor={borderColor}
            bg={hiddenBg}
            fontWeight="bold"
            textAlign="center"
            color={textColor}
            py={2}
            borderLeftWidth="3px"
            borderLeftColor={hiddenBorderColor}
          >
            Hidden Columns
          </Td>
        );
        hiddenCount = 0;
      }
      const value = col.computed ? computeAvgRating(record) : (record[col.key] || 'N/A');
      let displayValue = value;
      if (col.formatter === 'bool') {
        displayValue = boolDisplay(value);
      } else if (col.formatter === 'average') {
        displayValue = formatAverage(value);
      }
      const isLast = i === columns.length - 1;
      const borderRight = isLast ? "none" : "1px solid";
      cells.push(
        <Td key={col.key} borderColor={borderColor} borderRight={borderRight} borderRightColor={borderColor}>
          <Text fontSize="sm" color={textColor} noOfLines={col.key === 'comments' ? 2 : 1}>
            {displayValue}
          </Text>
        </Td>
      );
    }
    if (hiddenCount > 0) {
      cells.push(
        <Td
          key="hidden-b-end"
          colSpan={hiddenCount}
          borderColor={borderColor}
          bg={hiddenBg}
          fontWeight="bold"
          textAlign="center"
          color={textColor}
          py={2}
          borderLeftWidth="3px"
          borderLeftColor={hiddenBorderColor}
        >
          Hidden Columns
        </Td>
      );
    }
    return cells;
  }, [borderColor, textColor, hiddenBg, hiddenBorderColor]);

  const boolDisplay = (boolVal) => boolVal ? 'Yes' : 'No';

  const formatAverage = (val) => {
    const numVal = Number(val);
    return !isNaN(numVal) ? numVal.toFixed(2) : 'N/A';
  };

  const fixedHeaderContent = useCallback(() => (
    <Tr bg={gradientBg}>
      {buildHeaderCells(altPressed, hiddenColumns, selectedForHide, toggleColumnSelection)}
    </Tr>
  ), [gradientBg, altPressed, hiddenColumns, selectedForHide, toggleColumnSelection, buildHeaderCells]);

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
                    End Term Semester Faculty Feedback
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Manage faculty feedback records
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
                    placeholder="Search feedback..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                )}
                {(!isLoading && searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
              </InputGroup>
              {displayMode === 'desktop' && selectedForHide.size > 0 && (
                <Tooltip label={isHiding ? "Show hidden columns" : "Hide selected columns"} hasArrow>
                  <IconButton
                    icon={isHiding ? <EyeIcon className="h-5 w-5" /> : <EyeSlashIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={() => setIsHiding(prev => !prev)}
                    aria-label={isHiding ? "Show columns" : "Hide columns"}
                  />
                </Tooltip>
              )}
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
                <Button minWidth="100px">Page {currentPage} of {feedbackData.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === feedbackData.pages} />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${feedbackData.data.length} of ${feedbackData.total} records`}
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
                      {columns.map((_, i) => (
                        <Th key={i} color="white">
                          <Skeleton height="20px" width="80%" />
                        </Th>
                      ))}
                    </Tr>
                  </Thead>
                  <Tbody>
                    {[...Array(8)].map((_, i) => (
                      <SkeletonRow key={i} numColumns={columns.length} />
                    ))}
                  </Tbody>
                </Table>
              ) : (
                <TableVirtuoso
                  data={feedbackData.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => (
                      <Tr 
                        {...props} 
                        _hover={{ bg: hoverBg }} 
                        onDoubleClick={() => handleRowDoubleClick(record)}
                        style={{ cursor: 'pointer' }}
                      />
                    ),
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={columns.length} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={fixedHeaderContent}
                  itemContent={(index, record) => buildBodyCells(record, hiddenColumns)}
                />
              )}
            </Box>
          ) : (
            <Stack spacing={4} px={4} py={2}>
              {isLoading ? (
                [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
              ) : feedbackData.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                feedbackData.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4} onDoubleClick={() => handleRowDoubleClick(record)} style={{ cursor: 'pointer' }}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="md" fontWeight="semibold">
                        {record.course_offering || 'N/A'} - {record.term || 'N/A'}
                      </Text>
                      <Text fontSize="sm">Credits: {record.credits || 'N/A'}</Text>
                      <Text fontSize="sm">Booked Places: {record.booked_places || 'N/A'}</Text>
                      <Text fontSize="sm">Department: {record.department_account_name || 'N/A'}</Text>
                      <Text fontSize="sm">Avg Rating: {computeAvgRating(record)}</Text>
                      <Text fontSize="sm">Primary Faculty: {record.primary_faculty_full_name || 'N/A'} ({boolDisplay(record.pf_visiting)})</Text>
                      <Text fontSize="sm">Primary Instr Avg: {formatAverage(record.primary_endterm_instructor_average)}</Text>
                      <Text fontSize="sm">Primary Course Avg: {formatAverage(record.primary_endterm_course_average)}</Text>
                      <Text fontSize="sm">Comments: {record.comments || 'N/A'}</Text>
                    </Stack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>
      </Card>

      {/* Edit Modal - Simplified and Fixed Height */}
      <Modal isOpen={isEditOpen} onClose={onEditClose} size="4xl" blockScrollOnMount={false}>
        <ModalOverlay />
        <ModalContent maxH="80vh" overflow="hidden">
          <ModalHeader>Edit Faculty & Comments</ModalHeader>
          <ModalCloseButton />
          <ModalBody overflowY="auto" maxH="60vh" p={6}>
            {selectedFeedback && (
              <Flex direction="row" spacing={6} wrap="wrap" justify="space-between">
                {/* Primary Faculty - 1/4 width */}
                <Box flex="1" minW="300px" maxW="300px" p={4} border="1px" borderColor="gray.200" borderRadius="md">
                  <Text fontSize="lg" fontWeight="bold" mb={3}>Primary Faculty</Text>
                  <Stack spacing={3}>
                    <FormControl>
                      <FormLabel>Visiting</FormLabel>
                      <Checkbox isChecked={editForm.pf_visiting} onChange={e => setEditForm({ ...editForm, pf_visiting: e.target.checked })} />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Full Name</FormLabel>
                      <Input value={editForm.primary_faculty_full_name} onChange={e => setEditForm({ ...editForm, primary_faculty_full_name: e.target.value })} />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Instructor Average</FormLabel>
                      <NumberInput value={editForm.primary_endterm_instructor_average} onChange={(v) => setEditForm({ ...editForm, primary_endterm_instructor_average: parseFloat(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Course Average</FormLabel>
                      <NumberInput value={editForm.primary_endterm_course_average} onChange={(v) => setEditForm({ ...editForm, primary_endterm_course_average: parseFloat(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Response Count</FormLabel>
                      <NumberInput value={editForm.primary_endterm_response_count} onChange={(v) => setEditForm({ ...editForm, primary_endterm_response_count: parseInt(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Faculty Credits</FormLabel>
                      <NumberInput value={editForm.primary_faculty_credits} onChange={(v) => setEditForm({ ...editForm, primary_faculty_credits: parseInt(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                  </Stack>
                </Box>

                {/* Secondary Faculty - 1/4 width */}
                <Box flex="1" minW="300px" maxW="300px" p={4} border="1px" borderColor="gray.200" borderRadius="md">
                  <Text fontSize="lg" fontWeight="bold" mb={3}>Secondary Faculty</Text>
                  <Stack spacing={3}>
                    <FormControl>
                      <FormLabel>Visiting</FormLabel>
                      <Checkbox isChecked={editForm.sf_visiting} onChange={e => setEditForm({ ...editForm, sf_visiting: e.target.checked })} />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Full Name</FormLabel>
                      <Input value={editForm.secondary_faculty_full_name} onChange={e => setEditForm({ ...editForm, secondary_faculty_full_name: e.target.value })} />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Instructor Average</FormLabel>
                      <NumberInput value={editForm.secondary_endterm_instructor_average} onChange={(v) => setEditForm({ ...editForm, secondary_endterm_instructor_average: parseFloat(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Course Average</FormLabel>
                      <NumberInput value={editForm.secondary_endterm_course_average} onChange={(v) => setEditForm({ ...editForm, secondary_endterm_course_average: parseFloat(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Response Count</FormLabel>
                      <NumberInput value={editForm.secondary_endterm_response_count} onChange={(v) => setEditForm({ ...editForm, secondary_endterm_response_count: parseInt(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Faculty Credits</FormLabel>
                      <NumberInput value={editForm.secondary_faculty_credits} onChange={(v) => setEditForm({ ...editForm, secondary_faculty_credits: parseInt(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                  </Stack>
                </Box>

                {/* Third Faculty - 1/4 width */}
                <Box flex="1" minW="300px" maxW="300px" p={4} border="1px" borderColor="gray.200" borderRadius="md">
                  <Text fontSize="lg" fontWeight="bold" mb={3}>Third Faculty</Text>
                  <Stack spacing={3}>
                    <FormControl>
                      <FormLabel>Visiting</FormLabel>
                      <Checkbox isChecked={editForm.tf_visiting} onChange={e => setEditForm({ ...editForm, tf_visiting: e.target.checked })} />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Full Name</FormLabel>
                      <Input value={editForm.third_faculty_full_name} onChange={e => setEditForm({ ...editForm, third_faculty_full_name: e.target.value })} />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Instructor Average</FormLabel>
                      <NumberInput value={editForm.third_endterm_instructor_average} onChange={(v) => setEditForm({ ...editForm, third_endterm_instructor_average: parseFloat(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Course Average</FormLabel>
                      <NumberInput value={editForm.third_endterm_course_average} onChange={(v) => setEditForm({ ...editForm, third_endterm_course_average: parseFloat(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Response Count</FormLabel>
                      <NumberInput value={editForm.third_endterm_response_count} onChange={(v) => setEditForm({ ...editForm, third_endterm_response_count: parseInt(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Faculty Credits</FormLabel>
                      <NumberInput value={editForm.third_faculty_credits} onChange={(v) => setEditForm({ ...editForm, third_faculty_credits: parseInt(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                  </Stack>
                </Box>

                {/* Fourth Faculty - 1/4 width */}
                <Box flex="1" minW="300px" maxW="300px" p={4} border="1px" borderColor="gray.200" borderRadius="md">
                  <Text fontSize="lg" fontWeight="bold" mb={3}>Fourth Faculty</Text>
                  <Stack spacing={3}>
                    <FormControl>
                      <FormLabel>Visiting</FormLabel>
                      <Checkbox isChecked={editForm.ff_visiting} onChange={e => setEditForm({ ...editForm, ff_visiting: e.target.checked })} />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Full Name</FormLabel>
                      <Input value={editForm.fourth_faculty_full_name} onChange={e => setEditForm({ ...editForm, fourth_faculty_full_name: e.target.value })} />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Course Average</FormLabel>
                      <NumberInput value={editForm.fourth_endterm_course_average} onChange={(v) => setEditForm({ ...editForm, fourth_endterm_course_average: parseFloat(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Instructor Average</FormLabel>
                      <NumberInput value={editForm.fourth_endterm_instructor_average} onChange={(v) => setEditForm({ ...editForm, fourth_endterm_instructor_average: parseFloat(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Response Count</FormLabel>
                      <NumberInput value={editForm.fourth_endterm_response_count} onChange={(v) => setEditForm({ ...editForm, fourth_endterm_response_count: parseInt(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Faculty Credits</FormLabel>
                      <NumberInput value={editForm.fourth_faculty_credits} onChange={(v) => setEditForm({ ...editForm, fourth_faculty_credits: parseInt(v) })}>
                        <NumberInputField />
                      </NumberInput>
                    </FormControl>
                  </Stack>
                </Box>

                {/* Comments - Full width below */}
                <Box flex="full" mt={6} p={4} border="1px" borderColor="gray.200" borderRadius="md">
                  <Text fontSize="lg" fontWeight="bold" mb={3}>Comments</Text>
                  <FormControl>
                    <Textarea 
                      value={editForm.comments} 
                      onChange={e => setEditForm({ ...editForm, comments: e.target.value })} 
                      placeholder="Enter comments or suggestions..."
                      rows={4}
                    />
                  </FormControl>
                </Box>
              </Flex>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={onEditClose}>Cancel</Button>
            <Button colorScheme="blue" onClick={handleSubmit}>Save Changes</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Questions Modal - Fixed Height */}
      <Modal isOpen={isQuestionsOpen} onClose={onQuestionsClose} size="3xl" blockScrollOnMount={false}>
        <ModalOverlay />
        <ModalContent maxH="70vh" overflow="hidden">
          <ModalHeader>Feedback Questions & Scores</ModalHeader>
          <ModalCloseButton />
          <ModalBody overflowY="auto" maxH="50vh" p={6}>
            {selectedRowForQuestions && (
              <Box mb={4} p={3} bg={useColorModeValue('gray.50', 'gray.700')} borderRadius="md" border="1px" borderColor={borderColor}>
                <Flex direction={{ base: 'column', md: 'row' }} align="start" justify="space-between" gap={2}>
                  <Text fontWeight="semibold" color={textColor}>
                    Primary Faculty: {selectedRowForQuestions.primary_faculty_full_name || 'N/A'}
                  </Text>
                  <Text fontWeight="semibold" color={textColor}>
                    Department: {selectedRowForQuestions.department_account_name || 'N/A'}
                  </Text>
                </Flex>
              </Box>
            )}
            {selectedRowForQuestions && feedbackData.questions.length > 0 && (
              <VStack align="stretch" spacing={4}>
                {feedbackData.questions.map((q, index) => (
                  <Box key={q.question_order} p={4} border="1px" borderColor="gray.200" borderRadius="md">
                    <Text fontWeight="bold" mb={2}>{`Q${q.question_order}: ${q.question_text}`}</Text>
                    <Text color={textColor}>Score: {selectedRowForQuestions[`q${q.question_order}`] || 'N/A'}</Text>
                  </Box>
                ))}
              </VStack>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default EndTermSemFacultyFeedback;