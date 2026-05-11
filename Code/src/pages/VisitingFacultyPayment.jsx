// src/pages/VisitingFacultyPayment.jsx
import React, { useState, useEffect } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, IconButton,
  Flex, Text, Card, useToast, useColorModeValue,
  Input, InputGroup, InputLeftElement, InputRightElement,
  Stack, Spinner, Tooltip, HStack, useBreakpointValue,
  Button, ButtonGroup, Popover, PopoverTrigger, PopoverContent,
  PopoverArrow, PopoverBody, Portal, VStack, Checkbox, Skeleton,
  Badge,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon, ChevronRightIcon, MagnifyingGlassIcon,
  FunnelIcon, CloudArrowDownIcon, XMarkIcon,
  ArrowPathIcon,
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

// ── Column definitions ────────────────────────────────────────────────────────
const COLUMNS = [
  // ── Basic info ──────────────────────────────────────────────────────────────
  { key: 'sn',                       label: 'S.N.',                                          filterable: false },
  { key: 'payment_date',             label: 'Payment Date',                                  filterable: false },
  { key: 'faculty_name',             label: 'Faculty Name',                                  filterable: true  },
  { key: 'name_as_per_bank',         label: 'Name as per Bank Record',                       filterable: false },
  { key: 'semester',                 label: 'Semester',                                      filterable: true  },
  { key: 'course_code',              label: 'Course Code',                                   filterable: true  },
  { key: 'section',                  label: 'Section',                                       filterable: true  },
  { key: 'course_offering_id',       label: 'Course Offering ID',                            filterable: false },
  { key: 'academic_year',            label: 'Academic Year',                                 filterable: false },
  { key: 'reference_number',         label: 'Reference Number',                              filterable: false },
  { key: 'course_title',             label: 'Course Title',                                  filterable: false },
  { key: 'ug_pg',                    label: 'Undergraduate/Postgraduate',                    filterable: true  },
  { key: 'area',                     label: 'Area',                                          filterable: true  },
  { key: 'duration',                 label: 'Duration',                                      filterable: false },
  { key: 'course_level',             label: 'Course Level',                                  filterable: true  },
  { key: 'credits',                  label: 'Credits',                                       filterable: false },
  { key: 'sessions',                 label: 'Sessions',                                      filterable: false },
  { key: 'min_sessions',             label: 'Min Sessions',                                  filterable: false },
  { key: 'honorarium_per_session',   label: 'Honorarium Per Session',                        filterable: false },
  // ── Partial payment ─────────────────────────────────────────────────────────
  { key: 'actual_sessions_conducted',label: 'Number of Actual Sessions Conducted',            filterable: false },
  { key: 'partial_payment_sessions', label: 'No. of Sessions for Partial Payment',            filterable: false },
  { key: 'honorarium',               label: 'Honorarium',                                    filterable: false },
  { key: 'gst_applicable',           label: 'GST Applicable',                                filterable: true  },
  { key: 'gst_18',                   label: 'GST 18%',                                       filterable: false },
  { key: 'total_honorarium',         label: 'Total Honorarium',                              filterable: false },
  { key: 'actual_convenience',       label: 'Actual Convenience',                            filterable: false },
  { key: 'convenience',              label: 'Convenience',                                   filterable: false },
  { key: 'total_amount_to_be_paid',  label: 'Total Amount to be Paid',                       filterable: false },
  { key: 'tds_10',                   label: 'TDS 10%',                                       filterable: false },
  { key: 'amount_credited_to_bank',  label: 'Amount Credited to Bank',                       filterable: false },
  // ── Final payment ───────────────────────────────────────────────────────────
  { key: 'final_payment_sessions',   label: 'Number of Sessions for Final Payment',           filterable: false },
  { key: 'honorarium_f',             label: 'Honorarium (F)',                                filterable: false },
  { key: 'gst_18_f',                 label: 'GST 18% (F)',                                   filterable: false },
  { key: 'total_honorarium_f',       label: 'Total Honorarium (F)',                          filterable: false },
  { key: 'convenience_f',            label: 'Convenience (F)',                               filterable: false },
  { key: 'total_amount_f',           label: 'Total Amount to be Paid (F)',                   filterable: false },
  { key: 'petrol_invoice',           label: 'Petrol Invoice',                                filterable: false },
  { key: 'tds_10_1',                 label: 'TDS 10% (F)',                                   filterable: false },
  { key: 'total_amount_credited',    label: 'Total Amount Credited to Bank',                 filterable: false },
  // ── Metadata / authorities ──────────────────────────────────────────────────
  { key: 'as_per_account',           label: 'As per Account Department',                     filterable: false },
  { key: 'faculty_coming_from',      label: 'Faculty Coming From',                           filterable: true  },
  { key: 'signing_authority',        label: 'Signing Authorities Name',                      filterable: false },
  { key: 'designation',              label: 'Designation',                                   filterable: true  },
  { key: 'school',                   label: 'School',                                        filterable: true  },
  { key: 'program_manager',          label: 'Program Manager',                               filterable: true  },
  { key: 'type_of_payment',          label: 'Type of Payment',                               filterable: true  },
  { key: 'remarks',                  label: 'Remarks',                                       filterable: false },
];


const filterableColumns = COLUMNS.filter(c => c.filterable).map(c => c.key);
const buildInitialFilters = () => filterableColumns.reduce((acc, k) => ({ ...acc, [k]: [] }), {});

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
        setPaymentData(data);
      } catch (error) {
        toast({ title: 'Error loading data', description: error.message, status: 'error', duration: 3000 });
      } finally {
        setIsLoading(false);
        setLoadingFilters({});
      }
    };
    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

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
      setPaymentData(data);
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
        } catch {}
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

  // ── Render ──────────────────────────────────────────────────────────────────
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
                  loadingText="Syncing…"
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

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading
              ? <Skeleton height="20px" width="200px" />
              : `Showing ${paymentData.data.length} of ${paymentData.total} records`}
          </Text>
        </Box>

        {/* Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Table size="sm">
                  <Thead>
                    <Tr bg={gradientBg}>
                      {COLUMNS.map((_, i) => (
                        <Th key={i} color="white"><Skeleton height="18px" width="70%" /></Th>
                      ))}
                    </Tr>
                  </Thead>
                  <Tbody>{[...Array(8)].map((_, i) => <SkeletonRow key={i} cols={COLUMNS.length} />)}</Tbody>
                </Table>
              ) : (
                <TableVirtuoso
                  data={paymentData.data || []}
                  style={{ height: 'calc(100vh - 310px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} size="sm" style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: _record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={COLUMNS.length} textAlign="center" py={10} color={textColor}>
                          No payment records found. Use &quot;Sync with Sheet&quot; to import data.
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      {COLUMNS.map(col => (
                        <Th
                          key={col.key}
                          color="white"
                          borderRight="1px solid rgba(255,255,255,0.2)"
                          borderBottom="1px solid rgba(255,255,255,0.3)"
                          whiteSpace="nowrap"
                          minW={col.key === 'faculty_name' || col.key === 'course_title' ? '180px' : col.key === 'remarks' ? '200px' : '100px'}
                        >
                          <Flex justify="space-between" align="center">
                            <Text color="white" fontSize="xs">{col.label}</Text>
                            {col.filterable && renderFilterPopover(col.key)}
                          </Flex>
                        </Th>
                      ))}
                    </Tr>
                  )}
                  itemContent={(_index, record) => (
                    <>
                      {COLUMNS.map(col => (
                        <Td
                          key={col.key}
                          borderColor={borderColor}
                          borderRight="1px solid"
                          borderRightColor={borderColor}
                          whiteSpace="nowrap"
                          maxW={col.key === 'remarks' || col.key === 'course_title' ? '220px' : undefined}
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
          ) : (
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
                  <Card key={record.id || idx} bg={bgColor} w="100%" p={4} variant="outline">
                    <Stack direction="column" align="start" spacing={1}>
                      <HStack justify="space-between" w="100%">
                        <Text fontWeight="bold" fontSize="sm">{record.faculty_name || '—'}</Text>
                        {record.type_of_payment && (
                          <Badge colorScheme={record.type_of_payment?.toLowerCase().includes('final') ? 'green' : 'orange'} fontSize="xs">
                            {record.type_of_payment}
                          </Badge>
                        )}
                      </HStack>
                      <Text fontSize="xs" color={textColor}>Course: {record.course_title || '—'} ({record.course_code || '—'})</Text>
                      <Text fontSize="xs" color={textColor}>Semester: {record.semester || '—'} | Section: {record.section || '—'}</Text>
                      <Text fontSize="xs" color={textColor}>Payment Date: {record.payment_date || '—'}</Text>
                      <Text fontSize="xs" color={textColor}>Total Honorarium: {record.total_honorarium || '—'}</Text>
                      <Text fontSize="xs" color={textColor}>Amount Credited: {record.amount_credited_to_bank || '—'}</Text>
                      <Text fontSize="xs" color={textColor}>School: {record.school || '—'}</Text>
                      {record.remarks && <Text fontSize="xs" color="gray.500" fontStyle="italic">{record.remarks}</Text>}
                    </Stack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>
      </Card>
    </Box>
  );
}

export default VisitingFacultyPayment;
