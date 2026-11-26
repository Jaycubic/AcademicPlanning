// src/components/EndTermSemFacultyFeedback.jsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  SparklesIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { endTermSemFacultyFeedbackService } from '../services/endTermSemFacultyFeedbackService';
import { authService } from '../../../services/authService';
import { Navigate } from 'react-router-dom';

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

const SkeletonRow = ({ numColumns = 30 }) => (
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

// Role guard as its own component so the page's hooks run in the same order on every render.
function EndTermSemFacultyFeedback() {
  const user = authService.getCurrentUser();
  if (user?.role === 'Faculty' || user?.role === 'Visiting Faculty') return <Navigate to="/my-end-term-feedback" replace />;
  return <EndTermSemFacultyFeedbackPage />;
}

function EndTermSemFacultyFeedbackPage() {
  const cmv1 = useColorModeValue('white', 'gray.800'); // hoisted: Rules of Hooks
  const cmv2 = useColorModeValue('gray.600', 'gray.300'); // hoisted: Rules of Hooks
  const cmv3 = useColorModeValue('gray.200', 'gray.600'); // hoisted: Rules of Hooks
  const cmv4 = useColorModeValue('gray.700', 'white'); // hoisted: Rules of Hooks
  const cmv5 = useColorModeValue('gray.50', 'gray.700'); // hoisted: Rules of Hooks
  const cmv6 = useColorModeValue('yellow.50', 'gray.700'); // hoisted: Rules of Hooks
  const cmv7 = useColorModeValue('orange.400', 'orange.600'); // hoisted: Rules of Hooks

  const columns = [
    { key: 'term', label: 'Term', filterable: true, formatter: 'text', width: '80px' },
    { key: 'course_offering', label: 'Course Offering', filterable: true, formatter: 'text', width: '130px' },
    { key: 'credits', label: 'Credits', filterable: false, formatter: 'text', width: '60px' },
    { key: 'booked_places', label: 'Booked Places', filterable: false, formatter: 'text', width: '80px' },
    { key: 'department_account_name', label: 'Department', filterable: true, formatter: 'text', width: '120px' },
    { key: 'avg_rating', label: 'Avg Rating (Q1-22)', filterable: false, formatter: 'average', computed: true, width: '100px' },
    { key: 'primary_faculty_full_name', label: 'Primary Faculty', filterable: true, formatter: 'text', width: '140px' },
    { key: 'pf_visiting', label: 'Primary Visiting', filterable: true, formatter: 'bool', width: '90px' },
    { key: 'primary_endterm_instructor_average', label: 'Primary Instr Avg', filterable: false, formatter: 'average', width: '100px' },
    { key: 'primary_endterm_course_average', label: 'Primary Course Avg', filterable: false, formatter: 'average', width: '100px' },
    { key: 'primary_endterm_response_count', label: 'Primary Response Count', filterable: false, formatter: 'text', width: '100px' },
    { key: 'primary_faculty_credits', label: 'Primary Faculty Credits', filterable: false, formatter: 'text', width: '100px' },
    { key: 'secondary_faculty_full_name', label: 'Secondary Faculty', filterable: false, formatter: 'text', width: '140px' },
    { key: 'sf_visiting', label: 'Secondary Visiting', filterable: false, formatter: 'bool', width: '110px' },
    { key: 'secondary_endterm_instructor_average', label: 'Secondary Instr Avg', filterable: false, formatter: 'average', width: '100px' },
    { key: 'secondary_endterm_course_average', label: 'Secondary Course Avg', filterable: false, formatter: 'average', width: '100px' },
    { key: 'secondary_endterm_response_count', label: 'Secondary Response Count', filterable: false, formatter: 'text', width: '100px' },
    { key: 'secondary_faculty_credits', label: 'Secondary Faculty Credits', filterable: false, formatter: 'text', width: '100px' },
    { key: 'third_faculty_full_name', label: 'Third Faculty', filterable: false, formatter: 'text', width: '140px' },
    { key: 'tf_visiting', label: 'Third Visiting', filterable: false, formatter: 'bool', width: '110px' },
    { key: 'third_endterm_instructor_average', label: 'Third Instr Avg', filterable: false, formatter: 'average', width: '100px' },
    { key: 'third_endterm_course_average', label: 'Third Course Avg', filterable: false, formatter: 'average', width: '100px' },
    { key: 'third_endterm_response_count', label: 'Third Response Count', filterable: false, formatter: 'text', width: '100px' },
    { key: 'third_faculty_credits', label: 'Third Faculty Credits', filterable: false, formatter: 'text', width: '100px' },
    { key: 'fourth_faculty_full_name', label: 'Fourth Faculty', filterable: false, formatter: 'text', width: '140px' },
    { key: 'ff_visiting', label: 'Fourth Visiting', filterable: false, formatter: 'bool', width: '110px' },
    { key: 'fourth_endterm_course_average', label: 'Fourth Course Avg', filterable: false, formatter: 'average', width: '100px' },
    { key: 'fourth_endterm_instructor_average', label: 'Fourth Instr Avg', filterable: false, formatter: 'average', width: '100px' },
    { key: 'fourth_endterm_response_count', label: 'Fourth Response Count', filterable: false, formatter: 'text', width: '100px' },
    { key: 'fourth_faculty_credits', label: 'Fourth Faculty Credits', filterable: false, formatter: 'text', width: '100px' },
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
  const [importProgress, setImportProgress] = useState({ processed: 0, total: 0 });
  const [importError, setImportError] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [sentimentStatus, setSentimentStatus] = useState(null);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [hiddenColumns, setHiddenColumns] = useState(new Set());

  const pollRef = useRef(null);
  const activeJobRef = useRef(null);

  const toast = useToast();
  const { isOpen: isEditOpen, onOpen: onEditOpen, onClose: onEditClose } = useDisclosure();
  const { isOpen: isQuestionsOpen, onOpen: onQuestionsOpen, onClose: onQuestionsClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = cmv1;
  const textColor = cmv2;
  const borderColor = cmv3;
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = cmv4;
  const hoverBg = cmv5;
  const hiddenBg = cmv6;
  const hiddenBorderColor = cmv7;

  const filterableColumns = ['term', 'department_account_name', 'pf_visiting', 'primary_faculty_full_name', 'course_offering'];
  const booleanColumns = ['pf_visiting'];
  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

  // Cleanup polling on unmount or page reload
  useEffect(() => {
    const handleUnload = () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const handleHideColumn = useCallback((colKey, colLabel) => {
    if (!hiddenColumns.has(colKey)) {
      setHiddenColumns(prev => new Set([...prev, colKey]));
      toast({
        title: `${colLabel} hidden`,
        status: 'info',
        duration: 1500,
        isClosable: true,
      });
    }
  }, [hiddenColumns, toast]);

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
    setImportError(null);
    setImportProgress({ processed: 0, total: 0 });

    try {
      const result = await endTermSemFacultyFeedbackService.importFromSheet();
      const jobId = result.jobId;
      activeJobRef.current = jobId;

      pollRef.current = setInterval(async () => {
        try {
          const status = await endTermSemFacultyFeedbackService.getImportJobStatus(jobId);
          const prog = status.progress;

          if (prog && typeof prog === 'number') {
            setImportProgress({ processed: prog, total: 100 });
          }

          if (status.state === 'completed') {
            clearInterval(pollRef.current);
            pollRef.current = null;
            activeJobRef.current = null;
            setIsImporting(false);
            setImportProgress({ processed: 100, total: 100 });

            toast({ title: 'Success', description: status.result.message || 'Import completed', status: 'success', duration: 3000 });

            const filters = { ...globalFilters };
            for (const col in columnFilters) {
              if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
            }
            const data = await endTermSemFacultyFeedbackService.getEndTermSemFacultyFeedback(currentPage, 100, filters, sortField, sortDir);
            setFeedbackData(data);
          } else if (status.state === 'failed') {
            clearInterval(pollRef.current);
            pollRef.current = null;
            activeJobRef.current = null;
            setIsImporting(false);
            setImportError(status.error || 'Import failed');
            toast({ title: 'Error', description: status.error || 'Import failed', status: 'error', duration: 3000 });
          }
        } catch (pollErr) {
          clearInterval(pollRef.current);
          pollRef.current = null;
          activeJobRef.current = null;
          setIsImporting(false);
          setImportError(pollErr.message);
        }
      }, 2000);

    } catch (error) {
      setIsImporting(false);
      setImportError(error.response?.data?.message || error.message);
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 3000 });
    }
  };

  const fetchSentimentStatus = useCallback(async () => {
    try {
      const status = await endTermSemFacultyFeedbackService.getSentimentStatus();
      setSentimentStatus(status);
    } catch {
      // status fetch is non-critical; silently ignore
    }
  }, []);

  // Call once on mount so the tooltip shows live numbers immediately
  useEffect(() => { fetchSentimentStatus(); }, [fetchSentimentStatus]);

  const handleRunSentimentAnalysis = async ({ forceRerun = false } = {}) => {
    setIsAnalyzing(true);
    try {
      const result = forceRerun
        ? await endTermSemFacultyFeedbackService.rerunSentimentAnalysis()
        : await endTermSemFacultyFeedbackService.runSentimentAnalysis();

      toast({
        title: forceRerun ? 'Full re-analysis started' : 'Sentiment analysis started',
        description: result.message,
        status: 'info',
        duration: 5000,
        isClosable: true,
      });

      // Poll status every 8 s until pending reaches 0
      const poll = setInterval(async () => {
        try {
          const status = await endTermSemFacultyFeedbackService.getSentimentStatus();
          setSentimentStatus(status);
          if (status.pending === 0) {
            clearInterval(poll);
            setIsAnalyzing(false);
            toast({
              title: 'Analysis complete',
              description: `${status.analysed.toLocaleString()} comments analysed.`,
              status: 'success',
              duration: 4000,
              isClosable: true,
            });
          }
        } catch {
          clearInterval(poll);
          setIsAnalyzing(false);
        }
      }, 8000);

    } catch (error) {
      toast({
        title: 'Analysis failed',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
      setIsAnalyzing(false);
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
        <IconButton icon={<FunnelIcon className="h-3 w-3" />} variant="ghost" size="xs" aria-label={`Filter ${column}`} />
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

  const buildHeaderCells = useCallback((hiddenColumns) => {
    const cells = [];
    let hiddenCount = 0;
    const skipHidden = hiddenColumns.size > 0;
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      if (skipHidden && hiddenColumns.has(col.key)) {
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
        <Th
          key={col.key}
          color="white"
          borderRight={borderRight}
          borderBottom="1px solid white"
          width={col.width}
        >
          <Flex justify="space-between" align="center" w="100%">
            <Box
              flex="1"
              px={1}
              py={0.5}
              onContextMenu={(e) => {
                e.preventDefault();
                handleHideColumn(col.key, col.label);
              }}
            >
              <Text color="white" fontSize="xs" whiteSpace="nowrap">
                {col.label}
              </Text>
            </Box>
            {col.filterable && renderFilterPopover(col.key)}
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
  }, [gradientBg, handleHideColumn]);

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
      const textProps = col.key === 'comments'
        ? { fontSize: 'sm', color: textColor, whiteSpace: 'normal', wordBreak: 'break-word' }
        : { fontSize: 'sm', color: textColor, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
      cells.push(
        <Td key={col.key} borderColor={borderColor} borderRight={borderRight} borderRightColor={borderColor} width={col.width}>
          <Text {...textProps}>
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
      {buildHeaderCells(hiddenColumns)}
    </Tr>
  ), [gradientBg, hiddenColumns, buildHeaderCells]);

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>

      {/* Import Progress Banner */}
      {(isImporting || importError) && (
        <Box
          position="fixed"
          bottom={4}
          right={4}
          zIndex={1500}
          bg={importError ? 'red.600' : 'blue.700'}
          color="white"
          borderRadius="xl"
          boxShadow="2xl"
          p={4}
          minW="320px"
          maxW="400px"
        >
          {importError ? (
            <>
              <Flex justify="space-between" align="center" mb={1}>
                <Text fontWeight="bold">⚠ Import Failed</Text>
                <IconButton
                  size="xs"
                  variant="ghost"
                  colorScheme="whiteAlpha"
                  icon={<XMarkIcon className="h-4 w-4" />}
                  onClick={() => setImportError(null)}
                  aria-label="Close"
                />
              </Flex>
              <Text fontSize="sm" whiteSpace="pre-wrap">{importError}</Text>
              <Button mt={2} size="sm" colorScheme="whiteAlpha" onClick={() => setImportError(null)}>Dismiss</Button>
            </>
          ) : (
            <>
              <Flex justify="space-between" align="center" mb={2}>
                <Text fontWeight="bold" fontSize="sm">Importing Data from Sheet...</Text>
                <Text fontSize="sm" fontWeight="mono">
                  {importProgress.processed}%
                </Text>
              </Flex>
              <Box bg="blue.900" borderRadius="full" h="6px" overflow="hidden">
                <Box
                  bg="blue.300"
                  h="100%"
                  borderRadius="full"
                  transition="width 0.4s ease"
                  w={`${importProgress.processed}%`}
                />
              </Box>
              <Text fontSize="xs" mt={1} color="blue.200">
                {importProgress.processed}% complete
              </Text>
            </>
          )}
        </Box>
      )}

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

            <HStack spacing={2} align="center">
              {/* Import from Sheet */}
              <Tooltip label="Import from Sheet" hasArrow>
                <IconButton
                  icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
                  onClick={handleImport}
                  isDisabled={isImporting || isAnalyzing}
                  aria-label="Import from Sheet"
                />
              </Tooltip>

              {/* Run AI Sentiment Analysis */}
              <Popover placement="bottom-end" isLazy>
                <PopoverTrigger>
                  <Box>
                    <Tooltip
                      label={
                        sentimentStatus
                          ? `AI Sentiment Analysis · ${sentimentStatus.percent_complete}% done (${sentimentStatus.pending.toLocaleString()} pending)`
                          : 'AI Sentiment Analysis'
                      }
                      hasArrow
                    >
                      <IconButton
                        icon={isAnalyzing ? <Spinner size="sm" /> : <SparklesIcon className="h-5 w-5" />}
                        isDisabled={isImporting || isAnalyzing}
                        aria-label="Run AI sentiment analysis"
                        colorScheme={isAnalyzing ? 'yellow' : 'purple'}
                        variant={isAnalyzing ? 'solid' : 'outline'}
                      />
                    </Tooltip>
                  </Box>
                </PopoverTrigger>
                <Portal>
                  <PopoverContent width="220px">
                    <PopoverArrow />
                    <PopoverBody p={3}>
                      <VStack align="stretch" spacing={2}>
                        {sentimentStatus && (
                          <Box>
                            <Text fontSize="xs" color="gray.500" mb={1}>
                              {sentimentStatus.analysed.toLocaleString()} analysed
                              {sentimentStatus.pending > 0 && ` · ${sentimentStatus.pending.toLocaleString()} pending`}
                            </Text>
                            {/* Progress bar */}
                            <Box bg="gray.100" borderRadius="full" h="4px" overflow="hidden">
                              <Box
                                bg="purple.400"
                                h="100%"
                                width={`${sentimentStatus.percent_complete}%`}
                                transition="width 0.4s ease"
                              />
                            </Box>
                          </Box>
                        )}
                        <Button
                          size="sm"
                          leftIcon={<SparklesIcon className="h-4 w-4" />}
                          colorScheme="purple"
                          onClick={() => handleRunSentimentAnalysis({ forceRerun: false })}
                          isDisabled={isAnalyzing || sentimentStatus?.pending === 0}
                        >
                          Analyse new
                        </Button>
                        <Button
                          size="sm"
                          leftIcon={<ArrowPathIcon className="h-4 w-4" />}
                          variant="outline"
                          colorScheme="red"
                          onClick={() => handleRunSentimentAnalysis({ forceRerun: true })}
                          isDisabled={isAnalyzing}
                        >
                          Re-run all
                        </Button>
                      </VStack>
                    </PopoverBody>
                  </PopoverContent>
                </Portal>
              </Popover>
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
              {displayMode === 'desktop' && hiddenColumns.size > 0 && (
                <Tooltip label="Show all hidden columns" hasArrow>
                  <IconButton
                    icon={<EyeIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={() => setHiddenColumns(new Set())}
                    aria-label="Show all columns"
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
              <Box mb={4} p={3} bg={cmv5} borderRadius="md" border="1px" borderColor={borderColor}>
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
            {selectedRowForQuestions && (
              <Box p={4} border="1px" borderColor="gray.200" borderRadius="md">
                <Text fontWeight="bold" mb={2}>Comments</Text>
                <Text color={textColor}>{selectedRowForQuestions.comments || 'No comment'}</Text>
              </Box>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default EndTermSemFacultyFeedback;
