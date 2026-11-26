// src/pages/DegreeProgressAudit.jsx
import React, { useState, useEffect, useRef } from 'react';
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
  Icon,
  Progress,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  CloudArrowDownIcon,
  XMarkIcon,
  ArrowPathIcon,
  BugAntIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { degreeProgressAuditService } from '../services/degreeProgressAuditService';
import { auditingService } from '../services/auditingService';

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
    {[...Array(5)].map((_, i) => (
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
      <Skeleton height="14px" width="40%" />
    </VStack>
  </Card>
);

function DegreeProgressAudit() {
  const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    student_id: [], enrollment_status: [], course_code: [], term_name: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(null); // { percent, processed, total, stage }
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [isUploadingBulk, setIsUploadingBulk] = useState(false);
  const [bulkUploadProgress, setBulkUploadProgress] = useState(0);
  const [bulkUploadStatus, setBulkUploadStatus] = useState('');
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [isRepairing, setIsRepairing] = useState(false);
  const fileInputRef = useRef(null);

  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const filterableColumns = ['student_id', 'enrollment_status', 'course_code', 'term_name'];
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

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) {
          filters[col] = columnFilters[col].join(',');
        }
      }
      const response = await degreeProgressAuditService.getDegreeProgressAudit(currentPage, 100, filters, sortField, sortDir);
      setData(response);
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

  useEffect(() => {
    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
  const goToNextPage = () => { if (currentPage < data.pages) setCurrentPage(currentPage + 1); };

  const handleCheckboxChange = (column, val, isChecked) => {
    setLoadingFilters(prev => ({
      ...prev,
      [column]: { ...prev[column], [val || 'blank']: true }
    }));

    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val)) current.push(val);
      } else {
        const index = current.indexOf(val);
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
    setImportProgress({ percent: 0, processed: 0, total: 0, stage: 'Starting...' });
    try {
      const result = await degreeProgressAuditService.importFromSheet();
      const jobId = result.jobId;

      if (!jobId) {
        toast({ title: 'Success', description: result.message, status: 'success', duration: 3000 });
        setIsImporting(false);
        return;
      }

      // Poll for status
      const pollInterval = setInterval(async () => {
        try {
          const status = await degreeProgressAuditService.getImportStatus(jobId);
          if (status.state === 'completed') {
            clearInterval(pollInterval);
            setIsImporting(false);
            setImportProgress(null);
            toast({ title: 'Import Complete', description: 'Records imported successfully.', status: 'success', duration: 5000 });
            fetchData();
          } else if (status.state === 'failed') {
            clearInterval(pollInterval);
            setIsImporting(false);
            setImportProgress(null);
            toast({ title: 'Import Failed', description: status.failedReason || 'Unknown error', status: 'error', duration: 5000 });
          } else {
            setImportProgress(status.progress || { percent: 0, processed: 0, total: 0, stage: 'Processing...' });
          }
        } catch (err) {
          console.error('Polling error:', err);
        }
      }, 1000);

    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 3000 });
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  const handleExcelImport = async (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    setIsUploadingBulk(true);
    let successCount = 0;
    let totalRows = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setBulkUploadStatus(`Processing ${i + 1} of ${files.length}: ${file.name}`);
        setBulkUploadProgress(0);

        try {
          const result = await auditingService.importExcel(file, (progress) => {
            setBulkUploadProgress(progress);
          });

          if (result.success) {
            successCount++;
            // Try to extract row count from output if available
            const summaryLine = result.output?.find(line => line.includes('SUMMARY:'));
            if (summaryLine) {
              const match = summaryLine.match(/total of (\d+) rows/);
              if (match) totalRows += parseInt(match[1]);
            }
          }
        } catch (fileError) {
          console.error(`Error importing ${file.name}:`, fileError);
          const data = fileError.response?.data;
          const errorMessage = data?.message || 'File import failed.';
          const detailedError = data?.error;
          const suggestion = data?.suggestion;

          toast({
            title: `Failed: ${file.name}`,
            description: (
              <VStack align="start" spacing={1} maxH="150px" overflowY="auto">
                {suggestion && <Text fontWeight="bold" color="yellow.200">{suggestion}</Text>}
                <Text fontSize="xs" whiteSpace="pre-wrap">{detailedError || fileError.message}</Text>
              </VStack>
            ),
            status: 'error',
            duration: 10000,
            isClosable: true,
          });
          // Continue with next file or stop? Usually stop if one fails is safer but user said "if user selects four", sequential indicates they want them all processed.
        }
      }

      if (successCount > 0) {
        toast({
          title: 'Import Complete',
          description: `Successfully processed ${successCount} of ${files.length} files. Total rows imported: ${totalRows}`,
          status: 'success',
          duration: 7000,
        });
        fetchData();
      }
    } catch (error) {
      console.error('Import Failed:', error);
      toast({
        title: 'Import Process Error',
        description: error.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsUploadingBulk(false);
      setBulkUploadProgress(0);
      setBulkUploadStatus('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadRepairReport = async () => {
    setIsDownloadingReport(true);
    try {
      const response = await degreeProgressAuditService.exportRepairReport();

      if (response && response.status === 202) {
        toast({
          title: 'Report Processing',
          description: 'A new report is being generated in the background. Please wait a moment and try again.',
          status: 'info',
          duration: 5000,
        });
        return;
      }

      const data = response?.data;
      // axios blob response might have data.size
      if (!data || data.size < 100) { // Tiny file usually means no rows found or error
        toast({
          title: 'All Good!',
          description: 'No broken specialization mappings were found. All records are currently valid.',
          status: 'success',
          duration: 5000,
        });
      } else {
        const url = window.URL.createObjectURL(new Blob([data]));
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `broken_specialization_mappings_${Date.now()}.xlsx`);
        document.body.appendChild(link);
        link.click();
        link.remove();
        toast({ title: 'Report Downloaded', description: 'Broken mappings report ready.', status: 'success', duration: 3000 });
      }
    } catch (error) {
      toast({
        title: 'Error',
        description: 'Failed to access the report. Please try again.',
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsDownloadingReport(false);
    }
  };

  const handleTriggerRepair = async () => {
    setIsRepairing(true);
    try {
      const result = await degreeProgressAuditService.triggerRepair();
      toast({
        title: 'Repair Started',
        description: 'A background job has been enqueued to repair specialization mappings. This may take a few minutes.',
        status: 'success',
        duration: 5000,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'Failed to trigger mapping repair. Please try again.',
        status: 'error',
        duration: 5000,
      });
    } finally {
      setIsRepairing(false);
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
          const vals = await degreeProgressAuditService.getUnique(column, filterText);
          const sorted = vals.sort((a, b) => a.value.localeCompare(b.value));
          setFilteredValues(sorted);
        } catch (error) {
          console.error(`Error fetching filtered unique for ${column}:`, error);
        }
      }, 300);

      return () => clearTimeout(timer);
    }, [filterText, column]);

    const handleSelectAll = () => {
      const loadObj = filteredValues.reduce((acc, val) => ({ ...acc, [val.value]: true }), {});
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      const fullFiltered = filteredValues.map(val => val.value);
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = current.reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), {});
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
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
              <Checkbox isChecked={columnFilters[column]?.includes('')} onChange={e => handleCheckboxChange(column, '', e.target.checked)}>
                (Blanks)
              </Checkbox>
              {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
            </Flex>
          )}
          {filteredValues.map(val => (
            <Flex key={val.value} align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes(val.value)} onChange={e => handleCheckboxChange(column, val.value, e.target.checked)}>
                {val.value}
              </Checkbox>
              {loadingFilters[column]?.[val.value] && <Spinner size="xs" ml="auto" />}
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
          <Flex justify="space-between" align="center" mb={4} gap={4}>
            <Box flexShrink={0}>
              {isLoading ? (
                <>
                  <Skeleton height="32px" width="280px" mb={2} />
                  <Skeleton height="20px" width="200px" />
                </>
              ) : (
                <>
                  <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                    UG Audit Records
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    View UG audit records
                  </Text>
                </>
              )}
            </Box>

            <VStack align="flex-end" spacing={2} flex="1">
              {isImporting && importProgress && (
                <Box width="100%" maxW="400px">
                  <Flex justify="space-between" mb={1}>
                    <Text fontSize="xs" fontWeight="bold">
                      {importProgress.stage}: {importProgress.processed || 0} / {importProgress.total || '?'}
                    </Text>
                    <Text fontSize="xs" fontWeight="bold">{importProgress.percent || 0}%</Text>
                  </Flex>
                  <Box height="8px" bg="gray.100" borderRadius="full" overflow="hidden">
                    <Box
                      height="100%"
                      bg="blue.500"
                      width={`${importProgress.percent || 0}%`}
                      transition="width 0.5s ease-in-out"
                    />
                  </Box>
                </Box>
              )}
              {isUploadingBulk && (
                <Box width="100%" maxW="400px">
                  <Flex justify="space-between" mb={1}>
                    <Text fontSize="xs" fontWeight="bold" color="orange.600" noOfLines={1}>
                      {bulkUploadStatus}: {bulkUploadProgress}%
                    </Text>
                  </Flex>
                  <Progress value={bulkUploadProgress} size="xs" colorScheme="orange" borderRadius="full" />
                </Box>
              )}
              <HStack spacing={2}>
                <Tooltip label="Bulk Excel Import" hasArrow>
                  <IconButton
                    icon={isUploadingBulk ? <Spinner size="sm" /> : <Icon as={ArrowPathIcon} className="h-5 w-5" />}
                    onClick={() => fileInputRef.current?.click()}
                    isDisabled={isUploadingBulk}
                    aria-label="Bulk Excel Import"
                    colorScheme="orange"
                    variant="outline"
                  />
                </Tooltip>
                <Tooltip label="Import from Sheet" hasArrow>
                  <IconButton
                    icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
                    onClick={handleImport}
                    isDisabled={isImporting}
                    aria-label="Import from Sheet"
                  />
                </Tooltip>
                <Tooltip label="Repair Report" hasArrow>
                  <IconButton
                    icon={isDownloadingReport ? <Spinner size="sm" /> : <Icon as={BugAntIcon} className="h-5 w-5" />}
                    onClick={handleDownloadRepairReport}
                    isDisabled={isDownloadingReport || isImporting || isUploadingBulk || isRepairing}
                    aria-label="Repair Report"
                    colorScheme="teal"
                    variant="outline"
                  />
                </Tooltip>
                <Tooltip label="Fix Mappings" hasArrow>
                  <IconButton
                    icon={isRepairing ? <Spinner size="sm" /> : <Icon as={WrenchScrewdriverIcon} className="h-5 w-5" />}
                    onClick={handleTriggerRepair}
                    isDisabled={isRepairing || isImporting || isUploadingBulk || isDownloadingReport}
                    aria-label="Fix Mappings"
                    colorScheme="purple"
                    variant="solid"
                  />
                </Tooltip>
              </HStack>
              <input
                type="file"
                ref={fileInputRef}
                style={{ display: 'none' }}
                accept=".xlsx,.xls,.xlsb"
                multiple
                onChange={handleExcelImport}
              />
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
                    placeholder="Search records..."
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
                <Button minWidth="100px">Page {currentPage} of {data.pages}</Button>
                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === data.pages} />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${data.data.length} of ${data.total} records`}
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
                      {[...Array(5)].map((_, i) => (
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
                  data={data.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={5} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Student ID</Text>
                          {renderFilterPopover('student_id')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Student Name</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Course Code</Text>
                          {renderFilterPopover('course_code')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Course Title</Text>
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Enrollment Status</Text>
                          {renderFilterPopover('enrollment_status')}
                        </Flex>
                      </Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.student_id || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.student_name || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.course_code || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.course_title || 'N/A'}</Text>
                      </Td>
                      <Td borderColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>{record.enrollment_status || 'N/A'}</Text>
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
              ) : data.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                data.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="sm">Student ID: {record.student_id || 'N/A'}</Text>
                      <Text fontSize="sm">Student Name: {record.student_name || 'N/A'}</Text>
                      <Text fontSize="sm">Course Code: {record.course_code || 'N/A'}</Text>
                      <Text fontSize="sm">Course Title: {record.course_title || 'N/A'}</Text>
                      <Text fontSize="sm">Enrollment Status: {record.enrollment_status || 'N/A'}</Text>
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

export default DegreeProgressAudit;
