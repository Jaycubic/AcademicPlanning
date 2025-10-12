// src/components/Annexure.jsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
  Box as ChakraBox,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  CloudArrowDownIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { annexureService } from '../services/annexureService';

function Annexure() {
  // --- state (kept same as your original)
  const [annexureData, setAnnexureData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedAnnexure, setSelectedAnnexure] = useState(null);
  const [editForm, setEditForm] = useState({
    academic_year: '', batch: '', semester: '', course_code: '', course_title: '', credits: '', capacity: '',
    major: '', minor: '', department: '', area: '', school: '', class_year: ''
  });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const [columnFilters, setColumnFilters] = useState({
    academic_year: [], batch: [], semester: [], course_code: [], course_title: [], credits: [], capacity: [],
    major: [], minor: [], department: [], area: [], school: [], class_year: [],
  });
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  // IMPORTANT: we now maintain only a small displayed list per column (max 30)
  // and an optional "fullUniqueCache" only if backend returns everything.
  const [uniqueValuesFull, setUniqueValuesFull] = useState({});        // optional full lists (not rendered)
  const [displayedValues, setDisplayedValues] = useState({});         // values actually rendered (<= 30)
  const [filterTexts, setFilterTexts] = useState({});                 // popover search text per column
  const [isImporting, setIsImporting] = useState(false);
  const [loadingFilters, setLoadingFilters] = useState({});           // per-column loading flags like { col: { val: true }}
  const [searchInput, setSearchInput] = useState('');
  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const filterableColumns = useMemo(() => ([
    'academic_year','batch','semester','course_code','course_title','credits','capacity',
    'major','minor','department','area','school','class_year'
  ]), []);

  const FILTER_DISPLAY_LIMIT = 30; // keep UI lists small to avoid rendering cost

  // Debounce global search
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

  // --- Fetch initial unique values (but request small result or slice locally)
  useEffect(() => {
    let cancelled = false;
    const fetchInitialUniques = async () => {
      const uniquesFull = {};
      const displayed = {};
      // Fetch in parallel for speed
      const promises = filterableColumns.map(col =>
        // try to ask backend for a limited result first (annexureService.getUnique may accept options)
        annexureService.getUnique(col, { limit: FILTER_DISPLAY_LIMIT })
          .then(vals => ({ col, vals }))
          .catch(async (err) => {
            // fallback: try without limit, then slice on client
            try {
              const all = await annexureService.getUnique(col);
              return { col, vals: all || [] };
            } catch (e) {
              console.error('unique fetch error', col, e);
              return { col, vals: [] };
            }
          })
      );

      try {
        const results = await Promise.all(promises);
        results.forEach(({ col, vals }) => {
          uniquesFull[col] = Array.isArray(vals) ? vals : [];
          // displayed values are the first N items (ensures <= limit)
          displayed[col] = (uniquesFull[col].slice ? uniquesFull[col].slice(0, FILTER_DISPLAY_LIMIT) : []);
        });
        if (!cancelled) {
          setUniqueValuesFull(uniquesFull);
          setDisplayedValues(displayed);
        }
      } catch (err) {
        console.error('Error fetching unique values:', err);
      }
    };
    fetchInitialUniques();
    return () => { cancelled = true; };
  }, [filterableColumns]);

  // --- Fetch data
  useEffect(() => {
    let cancelled = false;
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const filters = { ...globalFilters };
        for (const col in columnFilters) {
          if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
        }
        const data = await annexureService.getAnnexure(currentPage, 100, filters, sortField, sortDir);
        if (!cancelled) setAnnexureData(data);
      } catch (error) {
        toast({
          title: 'Error loading data',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        if (!cancelled) {
          setIsLoading(false);
          setLoadingFilters({});
        }
      }
    };
    fetchData();
    return () => { cancelled = true; };
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir, toast]);

  // --- Edit handlers (kept same)
  const handleEditClick = useCallback((annexure) => {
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
  }, [onOpen]);

  const handleSubmit = useCallback(async () => {
    try {
      if (!selectedAnnexure?.id) throw new Error('Invalid annexure ID');
      const updated = await annexureService.updateAnnexure(selectedAnnexure.id, editForm);
      setAnnexureData(prev => ({
        ...prev,
        data: prev.data.map(s => s.id === selectedAnnexure.id ? { ...s, ...updated.annexure } : s)
      }));
      onClose();
      toast({ title: 'Success', description: 'Annexure updated successfully', status: 'success', duration: 2000 });
    } catch (error) {
      toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
    }
  }, [selectedAnnexure, editForm, onClose, toast]);

  // Pagination
  const goToPreviousPage = useCallback(() => { if (currentPage > 1) setCurrentPage(p => p - 1); }, [currentPage]);
  const goToNextPage = useCallback(() => { if (currentPage < annexureData.pages) setCurrentPage(p => p + 1); }, [annexureData.pages]);

  // Checkbox change (kept same, but wrapped)
  const handleCheckboxChange = useCallback((column, val, isChecked) => {
    setLoadingFilters(prev => ({ ...prev, [column]: { ...prev[column], [val || 'blank']: true } }));
    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val || '')) current.push(val || '');
      } else {
        const idx = current.indexOf(val || '');
        if (idx > -1) current.splice(idx, 1);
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
      toast({ title: 'Success', description: result.message, status: 'success', duration: 3000 });
      // Refresh data (simple re-fetch)
      const filters = {};
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
      }
      const data = await annexureService.getAnnexure(currentPage, 100, filters, sortField, sortDir);
      setAnnexureData(data);
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 3000 });
    } finally {
      setIsImporting(false);
    }
  }, [columnFilters, currentPage, sortField, sortDir, toast]);

  // --- FILTER POPOVER: behavior to render max N values and search server for more
  // displayedValues: state with at most FILTER_DISPLAY_LIMIT items per column
  // filterTexts: search string for the popover
  // on popover search we call annexureService.searchUnique(column, q) if available, otherwise we filter client-side
  const handlePopoverSearch = useCallback(async (column, text) => {
    setFilterTexts(prev => ({ ...prev, [column]: text }));
    // If empty text, reset to initial displayed set (first 30)
    if (!text || text.trim() === '') {
      setDisplayedValues(prev => ({ ...prev, [column]: (uniqueValuesFull[column] || []).slice(0, FILTER_DISPLAY_LIMIT) }));
      return;
    }
    // debounce isn't implemented here because input will call this function repeatedly.
    // But we can add a small debounce per-call in the UI by using a timer; for brevity we'll keep it simple.
    setLoadingFilters(prev => ({ ...prev, [column]: { ...prev[column], search: true } }));
    try {
      // Prefer a backend search endpoint for uniques (annexureService.searchUnique)
      let results = [];
      if (annexureService.searchUnique) {
        // try server-side search (expected to return matching unique values)
        results = await annexureService.searchUnique(column, text, { limit: FILTER_DISPLAY_LIMIT });
      } else if (annexureService.getUnique) {
        // fallback: try getUnique with query param if supported
        try {
          results = await annexureService.getUnique(column, { q: text, limit: FILTER_DISPLAY_LIMIT });
        } catch (e) {
          // fallback to client-side filtering of cached full values
          const full = uniqueValuesFull[column] || [];
          results = full.filter(v => (v || '').toString().toLowerCase().includes(text.toLowerCase())).slice(0, FILTER_DISPLAY_LIMIT);
        }
      } else {
        // final fallback: client-side filter
        const full = uniqueValuesFull[column] || [];
        results = full.filter(v => (v || '').toString().toLowerCase().includes(text.toLowerCase())).slice(0, FILTER_DISPLAY_LIMIT);
      }

      // Ensure the currently selected filter values are included (if user has selected something not in results)
      const selected = columnFilters[column] || [];
      const merged = [...new Set([...selected, ...results])].slice(0, FILTER_DISPLAY_LIMIT);

      setDisplayedValues(prev => ({ ...prev, [column]: merged }));
    } catch (err) {
      console.error('popover search error', err);
      // fallback to client-side
      const full = uniqueValuesFull[column] || [];
      const results = full.filter(v => (v || '').toString().toLowerCase().includes((text || '').toLowerCase())).slice(0, FILTER_DISPLAY_LIMIT);
      setDisplayedValues(prev => ({ ...prev, [column]: results }));
    } finally {
      setLoadingFilters(prev => ({ ...prev, [column]: { ...prev[column], search: false } }));
    }
  }, [uniqueValuesFull, columnFilters]);

  const handleSelectAllInPopover = useCallback((column) => {
    setLoadingFilters(prev => ({ ...prev, [column]: (uniqueValuesFull[column] || []).reduce((acc, v) => ({ ...acc, [v || 'blank']: true }), {}) }));
    const allValues = (uniqueValuesFull[column] || []).map(v => v ? v.toString() : '');
    setColumnFilters(prev => ({ ...prev, [column]: allValues.slice(0, 10000) })); // caution: this may be many; you asked for select all -> keep but it's heavy
    // set displayed to first N to continue limiting render
    setDisplayedValues(prev => ({ ...prev, [column]: (uniqueValuesFull[column] || []).slice(0, FILTER_DISPLAY_LIMIT) }));
  }, [uniqueValuesFull]);

  const handleClearInPopover = useCallback((column) => {
    setLoadingFilters(prev => ({ ...prev, [column]: (columnFilters[column] || []).reduce((acc, v) => ({ ...acc, [v || 'blank']: true }), {}) }));
    setColumnFilters(prev => ({ ...prev, [column]: [] }));
  }, [columnFilters]);

  // Memoized header columns for table rendering
  const columnsMeta = useMemo(() => ([
    { key: 'academic_year', label: 'Academic Year' },
    { key: 'batch', label: 'Batch' },
    { key: 'semester', label: 'Semester' },
    { key: 'course_code', label: 'Course Code' },
    { key: 'course_title', label: 'Course Title' },
    { key: 'credits', label: 'Credits' },
    { key: 'capacity', label: 'Capacity' },
    { key: 'major', label: 'Major' },
    { key: 'minor', label: 'Minor' },
    { key: 'department', label: 'Department' },
    { key: 'area', label: 'Area' },
    { key: 'school', label: 'School' },
    { key: 'class_year', label: 'Class Year' },
  ]), []);

  // Memoized FilterPopover component to avoid re-creations
  const FilterPopover = useCallback(({ column }) => {
    const filterText = filterTexts[column] || '';
    const values = displayedValues[column] || [];
    return (
      <Popover placement="bottom-end">
        <PopoverTrigger>
          <IconButton icon={<FunnelIcon className="h-4 w-4" />} variant="ghost" size="sm" aria-label={`Filter ${column}`} />
        </PopoverTrigger>
        <Portal>
          <PopoverContent minW="260px" maxW="420px">
            <PopoverArrow />
            <PopoverBody>
              <VStack align="stretch" spacing={2}>
                <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
                <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
                <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
                <Input
                  placeholder="Search values..."
                  size="sm"
                  value={filterText}
                  onChange={e => {
                    const txt = e.target.value;
                    setFilterTexts(prev => ({ ...prev, [column]: txt }));
                    // debounce search by 250ms
                    if (FilterPopover._timers === undefined) FilterPopover._timers = {};
                    if (FilterPopover._timers[column]) clearTimeout(FilterPopover._timers[column]);
                    FilterPopover._timers[column] = setTimeout(() => handlePopoverSearch(column, txt), 250);
                  }}
                />
                <Flex justify="space-between" align="center">
                  <Button variant="link" size="sm" onClick={() => handleSelectAllInPopover(column)}>Select all</Button>
                  <Button variant="link" size="sm" onClick={() => handleClearInPopover(column)}>Clear</Button>
                  <Text fontSize="sm">{(uniqueValuesFull[column] || []).length || 0}</Text>
                </Flex>

                <Box overflowY="auto" maxH="200px" border="1px solid" borderColor="gray.200" borderRadius="md" p={2}>
                  <CheckboxGroup value={columnFilters[column]}>
                    <VStack align="start" spacing={1}>
                      {/* Blank checkbox */}
                      <Flex align="center" w="full">
                        <Checkbox
                          value=""
                          isChecked={(columnFilters[column] || []).includes('')}
                          onChange={e => handleCheckboxChange(column, '', e.target.checked)}
                        >
                          (Blanks)
                        </Checkbox>
                        {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
                      </Flex>

                      {/* Render only the small list (<= FILTER_DISPLAY_LIMIT) */}
                      {values.map(val => (
                        <Flex key={val || 'val-null'} align="center" w="full">
                          <Checkbox
                            value={val || ''}
                            isChecked={(columnFilters[column] || []).includes(val || '')}
                            onChange={e => handleCheckboxChange(column, val, e.target.checked)}
                          >
                            {val || '(Blank)'}
                          </Checkbox>
                          {loadingFilters[column]?.[val || ''] && <Spinner size="xs" ml="auto" />}
                        </Flex>
                      ))}

                      {/* If there are more values not displayed, show a hint */}
                      {((uniqueValuesFull[column] || []).length > (displayedValues[column] || []).length) && (
                        <Text fontSize="xs" color="gray.500">Showing {values.length} of {(uniqueValuesFull[column] || []).length} — search to find more</Text>
                      )}
                    </VStack>
                  </CheckboxGroup>
                </Box>
              </VStack>
            </PopoverBody>
          </PopoverContent>
        </Portal>
      </Popover>
    );
  }, [displayedValues, filterTexts, uniqueValuesFull, columnFilters, loadingFilters, handlePopoverSearch, handleCheckboxChange, handleSelectAllInPopover, handleClearInPopover, handleSort]);

  // --- Renderers for TableVirtuoso (keeps table structure & widths)
  const rowContent = useCallback((index, record) => {
    // record is the actual item
    return (
      <Tr key={record.id} _hover={{ bg: 'gray.50' }}>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.academic_year || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.batch || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.semester || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.course_code || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.course_title || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.credits || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.capacity || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.major || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.minor || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.department || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.area || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.school || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{record.class_year || 'N/A'}</Text></Td>
        <Td borderColor={borderColor}>
          <HStack spacing={2}>
            <Tooltip label="Edit record" hasArrow>
              <IconButton icon={<PencilSquareIcon className="h-4 w-4" />} variant="ghost" colorScheme="blue" size="sm" onClick={() => handleEditClick(record)} />
            </Tooltip>
          </HStack>
        </Td>
      </Tr>
    );
  }, [borderColor, textColor, handleEditClick]);

  // Header row generator for TableVirtuoso
  const headerRow = useCallback(() => (
    <Tr bg={gradientBg}>
      {columnsMeta.map(col => (
        <Th key={col.key} color="white" borderRight="1px solid white" borderBottom="1px solid white">
          <Flex justify="space-between" align="center">
            <Text>{col.label}</Text>
            <FilterPopover column={col.key} />
          </Flex>
        </Th>
      ))}
      <Th color="white" borderBottom="1px solid white">Actions</Th>
    </Tr>
  ), [columnsMeta, FilterPopover, gradientBg]);

  // --- final render
  return (
    <Box p={8}>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color="gray.700">Annexure Information</Text>
              <Text color={textColor} fontSize="sm">Manage annexure records</Text>
            </Box>

            <VStack align="flex-end" spacing={2}>
              <Tooltip label="Import from Sheet" hasArrow>
                <IconButton icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />} onClick={handleImport} isDisabled={isImporting} aria-label="Import from Sheet" />
              </Tooltip>
              <ButtonGroup isAttached>
                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} isDisabled={currentPage === 1} aria-label="Previous page" />
                <Button minWidth="100px">Page {currentPage} of {annexureData.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === annexureData.pages} aria-label="Next page" />
              </ButtonGroup>
            </VStack>
          </Flex>

          {/* Global Search */}
          <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
            <InputGroup maxW={{ md: '300px' }}>
              <InputLeftElement pointerEvents="none">
                <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
              </InputLeftElement>
              <Input placeholder="Search annexure..." value={searchInput} onChange={e => setSearchInput(e.target.value)} />
              {(isLoading || searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
            </InputGroup>
          </Stack>

          <Text color={textColor} fontSize="sm" mb={4}>Showing {annexureData.data.length} of {annexureData.total} records</Text>
        </Box>

        {/* Annexure Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto" maxHeight="calc(100vh - 300px)" position="relative">
              {/* TableVirtuoso keeps a proper table structure so widths/headers are preserved */}
              <Table variant="simple">
                <TableVirtuoso
                  style={{ height: 'calc(100vh - 340px)' }}
                  data={annexureData.data}
                  components={{
                    Table: (props) => <Table {...props} />,
                    TableRow: (props) => <Tr {...props} />,
                    TableBody: (props) => <Tbody {...props} />
                    // the header is provided by fixedHeaderContent below
                  }}
                  fixedHeaderContent={headerRow}
                  itemContent={(index, record) => rowContent(index, record)}
                />
              </Table>
              {isLoading && (
                <ChakraBox position="absolute" top="50%" left="50%" transform="translate(-50%, -50%)" bg="whiteAlpha.900" p={3} borderRadius="md" boxShadow="md">
                  <Spinner size="sm" mr={2} /> Loading...
                </ChakraBox>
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
                        <IconButton icon={<PencilSquareIcon className="h-4 w-4" />} variant="outline" colorScheme="blue" size="sm" onClick={() => handleEditClick(record)} />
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
                <FormControl><FormLabel>Academic Year</FormLabel><Input value={editForm.academic_year} onChange={e => setEditForm({ ...editForm, academic_year: e.target.value })} placeholder="Enter academic year" /></FormControl>
                <FormControl><FormLabel>Batch</FormLabel><Input value={editForm.batch} onChange={e => setEditForm({ ...editForm, batch: e.target.value })} placeholder="Enter batch" /></FormControl>
                <FormControl><FormLabel>Semester</FormLabel><Input value={editForm.semester} onChange={e => setEditForm({ ...editForm, semester: e.target.value })} placeholder="Enter semester" /></FormControl>
                <FormControl><FormLabel>Course Code</FormLabel><Input value={editForm.course_code} onChange={e => setEditForm({ ...editForm, course_code: e.target.value })} placeholder="Enter course code" /></FormControl>
                <FormControl><FormLabel>Course Title</FormLabel><Input value={editForm.course_title} onChange={e => setEditForm({ ...editForm, course_title: e.target.value })} placeholder="Enter course title" /></FormControl>
                <FormControl><FormLabel>Credits</FormLabel><Input value={editForm.credits} onChange={e => setEditForm({ ...editForm, credits: e.target.value })} placeholder="Enter credits" /></FormControl>
                <FormControl><FormLabel>Capacity</FormLabel><Input value={editForm.capacity} onChange={e => setEditForm({ ...editForm, capacity: e.target.value })} placeholder="Enter capacity" /></FormControl>
                <FormControl><FormLabel>Major</FormLabel><Input value={editForm.major} onChange={e => setEditForm({ ...editForm, major: e.target.value })} placeholder="Enter major" /></FormControl>
                <FormControl><FormLabel>Minor</FormLabel><Input value={editForm.minor} onChange={e => setEditForm({ ...editForm, minor: e.target.value })} placeholder="Enter minor" /></FormControl>
                <FormControl><FormLabel>Department</FormLabel><Input value={editForm.department} onChange={e => setEditForm({ ...editForm, department: e.target.value })} placeholder="Enter department" /></FormControl>
                <FormControl><FormLabel>Area</FormLabel><Input value={editForm.area} onChange={e => setEditForm({ ...editForm, area: e.target.value })} placeholder="Enter area" /></FormControl>
                <FormControl><FormLabel>School</FormLabel><Input value={editForm.school} onChange={e => setEditForm({ ...editForm, school: e.target.value })} placeholder="Enter school" /></FormControl>
                <FormControl><FormLabel>Class Year</FormLabel><Input value={editForm.class_year} onChange={e => setEditForm({ ...editForm, class_year: e.target.value })} placeholder="Enter class year" /></FormControl>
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

export default Annexure;
