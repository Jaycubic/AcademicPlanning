// src/pages/VisitingFacultyPayment.jsx
import React, { useState, useEffect } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, IconButton,
  Flex, Text, Card, useToast, useColorModeValue,
  Input, InputGroup, InputLeftElement, InputRightElement,
  Stack, Spinner, Tooltip, HStack, useBreakpointValue,
  Button, ButtonGroup, Popover, PopoverTrigger, PopoverContent,
  PopoverArrow, PopoverBody, Portal, VStack, Checkbox, Skeleton,
  Badge, Tabs, TabList, Tab, TabPanels, TabPanel,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon, ChevronRightIcon, MagnifyingGlassIcon,
  FunnelIcon, XMarkIcon, ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { visitingFacultyPaymentService } from '../services/visitingFacultyPaymentService';

// ── Shimmer skeleton ──────────────────────────────────────────────────────────
const Shimmer = () => (
  <Box position="absolute" top={0} left="-150%" height="100%" width="150%"
    background="linear-gradient(90deg,transparent,rgba(255,255,255,0.4),transparent)"
    animation="shimmer 2s infinite" />
);
const SkeletonRow = ({ cols = 10 }) => (
  <Tr>
    {[...Array(cols)].map((_, i) => (
      <Td key={i} borderColor="gray.200">
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="20px" /><Shimmer />
        </Box>
      </Td>
    ))}
  </Tr>
);

// ── Helper: derive Academic Year from semester string ─────────────────────────
function deriveAcademicYear(semester) {
  if (!semester) return '';
  const match = semester.match(/\d{4}/);
  if (!match) return '';
  const yr = parseInt(match[0]);
  const lower = semester.toLowerCase();
  if (lower.includes('monsoon') || lower.includes('autumn') || lower.includes('fall')) {
    return `${yr}-${String(yr + 1).slice(-2)}`;
  }
  return `${yr - 1}-${String(yr).slice(-2)}`;
}

// ── Helper: derive Reference No from sn ──────────────────────────────────────
function deriveRefNo(sn) {
  if (!sn && sn !== 0) return '';
  return `VFP-${String(sn).padStart(4, '0')}`;
}

// ── Enrich record with derived fields ────────────────────────────────────────
function enrichRecord(record) {
  return {
    ...record,
    _academic_year: deriveAcademicYear(record.semester),
    _reference_no:  deriveRefNo(record.sn),
  };
}

// ── Column definitions ────────────────────────────────────────────────────────

// COURSE DETAILS tab — general course info columns
const DETAIL_COLUMNS = [
  { key: 'sn',                    label: 'S.N.',                          filterable: false },
  { key: '_academic_year',        label: 'Academic Year',                  filterable: false },
  { key: '_reference_no',         label: 'Reference No',                   filterable: false },
  { key: 'faculty_name',          label: 'Faculty Name',                   filterable: true  },
  { key: 'name_as_per_bank',      label: 'Name as per Bank Record',        filterable: false },
  { key: 'semester',              label: 'Sem',                            filterable: true  },
  { key: 'course_code',           label: 'Course Code',                    filterable: true  },
  { key: 'section',               label: 'Section',                        filterable: true  },
  { key: 'course_offering_id',    label: 'Course Offering ID',             filterable: false },
  { key: 'course_title',          label: 'Course Title',                   filterable: false },
  { key: 'ug_pg',                 label: 'Undergraduate/Postgraduate',     filterable: true  },
  { key: 'area',                  label: 'Area',                           filterable: true  },
  { key: 'duration',              label: 'Duration',                       filterable: false },
  { key: 'course_level',          label: 'Course Level',                   filterable: true  },
  { key: 'credits',               label: 'Credits',                        filterable: false },
  { key: 'sessions',              label: 'Sessions Planned',               filterable: false },
  { key: 'min_sessions',          label: 'Min Sessions',                   filterable: false },
  { key: 'faculty_coming_from',   label: 'Faculty Coming From',            filterable: true  },
  { key: 'signing_authority',     label: "Signing Authorities Name",       filterable: false },
  { key: 'designation',           label: 'Designation',                    filterable: true  },
  { key: 'school',                label: 'School',                         filterable: true  },
  { key: 'program_manager',       label: 'Program Manager',                filterable: true  },
];

// COURSE PAYMENTS tab — full payment detail columns (as requested)
const PAYMENT_COLUMNS = [
  { key: 'sn',                        label: 'S.N.',                            filterable: false },
  { key: '_academic_year',            label: 'Academic Year',                    filterable: false },
  { key: '_reference_no',             label: 'Reference No',                     filterable: false },
  { key: 'payment_date',              label: 'Date',                             filterable: false },
  { key: 'faculty_name',              label: 'Faculty Name',                     filterable: true  },
  { key: 'name_as_per_bank',          label: 'Name as per Bank Record',          filterable: false },
  { key: 'semester',                  label: 'Sem',                              filterable: true  },
  { key: 'course_code',               label: 'Course Code',                      filterable: true  },
  { key: 'section',                   label: 'Section',                          filterable: true  },
  { key: 'course_offering_id',        label: 'Course Offering ID',               filterable: false },
  { key: 'course_title',              label: 'Course Title',                     filterable: false },
  { key: 'ug_pg',                     label: 'Undergraduate/Postgraduate',       filterable: true  },
  { key: 'area',                      label: 'Area',                             filterable: true  },
  { key: 'duration',                  label: 'Duration',                         filterable: false },
  { key: 'course_level',              label: 'Course Level',                     filterable: true  },
  { key: 'credits',                   label: 'Credits',                          filterable: false },
  { key: 'sessions',                  label: 'Sessions Planned',                 filterable: false },
  { key: 'min_sessions',              label: 'Min Sessions',                     filterable: false },
  { key: 'honorarium_per_session',    label: 'Honorarium Per Session',           filterable: false },
  { key: 'honorarium',                label: 'Honorarium',                       filterable: false },
  { key: 'convenience',               label: 'Convenience',                      filterable: false },
  { key: 'gst_applicable',            label: 'GST Applicable',                   filterable: true  },
  { key: 'faculty_coming_from',       label: 'Faculty Coming From',              filterable: true  },
  { key: 'signing_authority',         label: "Signing Authorities Name",         filterable: false },
  { key: 'designation',               label: 'Designation',                      filterable: true  },
  { key: 'school',                    label: 'School',                           filterable: true  },
  { key: 'program_manager',           label: 'Program Manager',                  filterable: true  },
];

// All filterable keys across both tabs (union)
const ALL_FILTERABLE_KEYS = [...new Set([
  ...DETAIL_COLUMNS.filter(c => c.filterable).map(c => c.key),
  ...PAYMENT_COLUMNS.filter(c => c.filterable).map(c => c.key),
])];
const buildInitialFilters = () => ALL_FILTERABLE_KEYS.reduce((acc, k) => ({ ...acc, [k]: [] }), {});

// ── Main component ────────────────────────────────────────────────────────────
function VisitingFacultyPayment() {
  const [paymentData, setPaymentData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading]   = useState(true);
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const [columnFilters, setColumnFilters] = useState(buildInitialFilters());
  const [sortField, setSortField]   = useState('sn');
  const [sortDir, setSortDir]       = useState('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const [isImporting, setIsImporting] = useState(false);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');

  const toast       = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor     = useColorModeValue('white', 'gray.800');
  const textColor   = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg  = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor  = useColorModeValue('gray.700', 'white');
  const hoverBg     = useColorModeValue('gray.50', 'gray.700');
  const tabBorderColor = useColorModeValue('gray.200', 'gray.600');

  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => setGlobalFilters(prev => ({ ...prev, search: searchInput })), 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => { setCurrentPage(1); }, [globalFilters, columnFilters, sortField, sortDir]);

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const filters = { ...globalFilters };
        for (const col in columnFilters) {
          if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
        }
        const data = await visitingFacultyPaymentService.getPayments(currentPage, 100, filters, sortField, sortDir);
        setPaymentData({
          ...data,
          data: (data.data || []).map(enrichRecord),
        });
      } catch (error) {
        toast({ title: 'Error loading data', description: error.message, status: 'error', duration: 3000 });
      } finally {
        setIsLoading(false);
        setLoadingFilters({});
      }
    };
    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir, toast]);

  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
  const goToNextPage = () => { if (currentPage < paymentData.pages) setCurrentPage(currentPage + 1); };

  const handleCheckboxChange = (column, val, isChecked) => {
    setLoadingFilters(prev => ({ ...prev, [column]: { ...prev[column], [val || 'blank']: true } }));
    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) { if (!current.includes(val || '')) current.push(val || ''); }
      else { const idx = current.indexOf(val || ''); if (idx > -1) current.splice(idx, 1); }
      return { ...prev, [column]: current };
    });
  };

  const handleSort = (column, dir) => { setSortField(column); setSortDir(dir); };

  const handleImport = async () => {
    setIsImporting(true);
    try {
      const result = await visitingFacultyPaymentService.importFromSheet();
      toast({ title: 'Sync complete', description: result.message, status: 'success', duration: 3000 });
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) filters[col] = columnFilters[col].join(',');
      }
      const data = await visitingFacultyPaymentService.getPayments(currentPage, 100, filters, sortField, sortDir);
      setPaymentData({ ...data, data: (data.data || []).map(enrichRecord) });
    } catch (error) {
      toast({ title: 'Sync failed', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    } finally {
      setIsImporting(false);
    }
  };

  // ── Filter popover ──────────────────────────────────────────────────────────
  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);

    useEffect(() => {
      const lc = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lc));
      const timer = setTimeout(async () => {
        try {
          const vals = await visitingFacultyPaymentService.getUnique(column, filterText);
          setFilteredValues((vals || []).sort((a, b) => ('' + a).localeCompare('' + b)));
        } catch (_e) { /* silently ignore filter fetch errors */ }
      }, 300);
      return () => clearTimeout(timer);
    }, [filterText, column]);

    const handleSelectAll = () => {
      const loadObj = filteredValues.reduce((acc, v) => ({ ...acc, [v]: true }), {});
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      const full = filteredValues.map(v => '' + v);
      if (blanksMatch) full.push('');
      setColumnFilters(prev => ({ ...prev, [column]: full }));
    };
    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = current.reduce((acc, v) => ({ ...acc, [v || 'blank']: true }), {});
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A → Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z → A</Button>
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
              <Checkbox isChecked={columnFilters[column]?.includes('')} onChange={e => handleCheckboxChange(column, '', e.target.checked)}>
                (Blanks)
              </Checkbox>
              {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
            </Flex>
          )}
          {filteredValues.map(val => (
            <Flex key={val} align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes(val)} onChange={e => handleCheckboxChange(column, val, e.target.checked)}>
                {val}
              </Checkbox>
              {loadingFilters[column]?.[val] && <Spinner size="xs" ml="auto" />}
            </Flex>
          ))}
        </Box>
      </VStack>
    );
  };

  const renderFilterPopover = (colKey) => (
    <Popover placement="bottom-end">
      <PopoverTrigger>
        <IconButton
          icon={<FunnelIcon className="h-4 w-4" />}
          variant="ghost" size="sm"
          color={columnFilters[colKey]?.length > 0 ? 'blue.300' : 'white'}
          aria-label={`Filter ${colKey}`}
        />
      </PopoverTrigger>
      <Portal>
        <PopoverContent>
          <PopoverArrow />
          <PopoverBody><FilterPopoverContent column={colKey} /></PopoverBody>
        </PopoverContent>
      </Portal>
    </Popover>
  );

  // ── Table renderer ──────────────────────────────────────────────────────────
  const renderTable = (columns) => (
    <Box overflowX="auto">
      {isLoading ? (
        <Table size="sm">
          <Thead>
            <Tr bg={gradientBg}>
              {columns.map((_, i) => (
                <Th key={i} color="white"><Skeleton height="18px" width="70%" /></Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>{[...Array(8)].map((_, i) => <SkeletonRow key={i} cols={columns.length} />)}</Tbody>
        </Table>
      ) : (
        <TableVirtuoso
          data={paymentData.data || []}
          style={{ height: 'calc(100vh - 370px)' }}
          components={{
            Table: ({ style, ...props }) => <Table {...props} size="sm" style={{ ...style }} />,
            TableHead: Thead,
            TableRow: ({ item: _i, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />, // eslint-disable-line no-unused-vars
            TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
            EmptyPlaceholder: () => (
              <Tr>
                <Td colSpan={columns.length} textAlign="center" py={10} color={textColor}>
                  No payment records found. Use &quot;Sync with Sheet&quot; to import data.
                </Td>
              </Tr>
            ),
          }}
          fixedHeaderContent={() => (
            <Tr bg={gradientBg}>
              {columns.map(col => (
                <Th
                  key={col.key}
                  color="white"
                  borderRight="1px solid rgba(255,255,255,0.2)"
                  borderBottom="1px solid rgba(255,255,255,0.3)"
                  whiteSpace="nowrap"
                  minW={col.key === 'faculty_name' || col.key === 'course_title' ? '180px' : '100px'}
                >
                  <Flex justify="space-between" align="center">
                    <Text color="white" fontSize="xs">{col.label}</Text>
                    {col.filterable && col.key !== '_academic_year' && col.key !== '_reference_no' && renderFilterPopover(col.key)}
                  </Flex>
                </Th>
              ))}
            </Tr>
          )}
          itemContent={(_index, record) => (
            <>
              {columns.map(col => (
                <Td
                  key={col.key}
                  borderColor={borderColor}
                  borderRight="1px solid"
                  borderRightColor={borderColor}
                  whiteSpace="nowrap"
                  maxW={col.key === 'course_title' ? '220px' : undefined}
                  overflow="hidden"
                  textOverflow="ellipsis"
                >
                  {col.key === 'type_of_payment' && record[col.key] ? (
                    <Badge
                      colorScheme={
                        record[col.key]?.toLowerCase().includes('final') ? 'green' :
                        record[col.key]?.toLowerCase().includes('partial') ? 'orange' : 'blue'
                      }
                      fontSize="xs"
                    >
                      {record[col.key]}
                    </Badge>
                  ) : (
                    <Text fontSize="xs" color={textColor}>
                      {record[col.key] || ''}
                    </Text>
                  )}
                </Td>
              ))}
            </>
          )}
        />
      )}
    </Box>
  );

  // ── Mobile card renderer ────────────────────────────────────────────────────
  const renderMobileCards = (columns) => (
    <Stack spacing={3} px={4} py={2}>
      {isLoading ? (
        [...Array(5)].map((_, i) => (
          <Card key={i} p={4}><VStack align="start" spacing={2}>
            {[...Array(6)].map((__, j) => <Skeleton key={j} height="14px" width={`${60 + j * 5}%`} />)}
          </VStack></Card>
        ))
      ) : paymentData.data.length === 0 ? (
        <Text color={textColor} textAlign="center" py={6}>
          No records found. Use &quot;Sync with Sheet&quot; to import data.
        </Text>
      ) : (
        paymentData.data.map((record, idx) => (
          <Card key={record.sn || idx} bg={bgColor} w="100%" p={4} variant="outline">
            <Stack direction="column" align="start" spacing={1}>
              <HStack justify="space-between" w="100%">
                <Text fontWeight="bold" fontSize="sm">{record.faculty_name || '—'}</Text>
              </HStack>
              <Text fontSize="xs" color={textColor}>Course: {record.course_title || '—'} ({record.course_code || '—'})</Text>
              <Text fontSize="xs" color={textColor}>Sem: {record.semester || '—'} | AY: {record._academic_year || '—'}</Text>
              <Text fontSize="xs" color={textColor}>Ref: {record._reference_no || '—'}</Text>
              {columns.map(col => {
                if (['faculty_name', 'course_title', 'course_code', 'semester', '_academic_year', '_reference_no'].includes(col.key)) return null;
                return (
                  <Text key={col.key} fontSize="xs" color={textColor}>{col.label}: {record[col.key] || '—'}</Text>
                );
              })}
            </Stack>
          </Card>
        ))
      )}
    </Stack>
  );

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <style>{`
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
                <><Skeleton height="32px" width="320px" mb={2} /><Skeleton height="20px" width="220px" /></>
              ) : (
                <>
                  <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                    Visiting Faculty Payment
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Payment details synced from the Visiting Faculty Payment sheet
                  </Text>
                </>
              )}
            </Box>

            <VStack align="flex-end" spacing={2}>
              <Tooltip label="Sync with Google Sheet" hasArrow>
                <Button
                  leftIcon={isImporting ? <Spinner size="sm" /> : <ArrowPathIcon className="h-4 w-4" />}
                  colorScheme="blue"
                  size="sm"
                  onClick={handleImport}
                  isDisabled={isImporting}
                >
                  {isImporting ? 'Syncing…' : 'Sync with Sheet'}
                </Button>
              </Tooltip>
            </VStack>
          </Flex>

          {/* Controls */}
          <Flex justify="space-between" align="center" mb={4} wrap="wrap" gap={2}>
            <HStack spacing={2}>
              <InputGroup maxW="320px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                </InputLeftElement>
                {isLoading ? (
                  <Skeleton height="40px" flex="1" />
                ) : (
                  <Input
                    placeholder="Search faculty, course, semester…"
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                )}
                {(!isLoading && searchInput !== globalFilters.search) &&
                  <InputRightElement><Spinner size="sm" /></InputRightElement>}
              </InputGroup>

              {hasFilters && !isLoading && (
                <Tooltip label="Clear all filters" hasArrow>
                  <IconButton
                    icon={<XMarkIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={() => setColumnFilters(buildInitialFilters())}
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
                <Button minWidth="120px">Page {currentPage} of {paymentData.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === paymentData.pages} />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={2}>
            {isLoading
              ? <Skeleton height="20px" width="200px" />
              : `Showing ${paymentData.data.length} of ${paymentData.total} records`}
          </Text>
        </Box>

        {/* ── Tabs ── */}
        <Tabs colorScheme="blue" isLazy variant="line">
          <Box borderBottom="1px solid" borderColor={tabBorderColor} px={6}>
            <TabList border="none">
              <Tab
                fontSize="sm"
                fontWeight="600"
                _selected={{
                  color: 'blue.600',
                  borderBottomColor: 'blue.500',
                  borderBottomWidth: '2px',
                }}
                pb={3}
                mr={2}
              >
                Course Details
              </Tab>
              <Tab
                fontSize="sm"
                fontWeight="600"
                _selected={{
                  color: 'blue.600',
                  borderBottomColor: 'blue.500',
                  borderBottomWidth: '2px',
                }}
                pb={3}
              >
                Course Payments
              </Tab>
            </TabList>
          </Box>

          <TabPanels>
            {/* ── Course Details tab ── */}
            <TabPanel p={0}>
              {displayMode === 'desktop'
                ? renderTable(DETAIL_COLUMNS)
                : renderMobileCards(DETAIL_COLUMNS)}
            </TabPanel>

            {/* ── Course Payments tab ── */}
            <TabPanel p={0}>
              {displayMode === 'desktop'
                ? renderTable(PAYMENT_COLUMNS)
                : renderMobileCards(PAYMENT_COLUMNS)}
            </TabPanel>
          </TabPanels>
        </Tabs>
      </Card>
    </Box>
  );
}

export default VisitingFacultyPayment;
