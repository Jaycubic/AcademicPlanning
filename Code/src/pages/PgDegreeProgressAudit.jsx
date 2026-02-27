// src/pages/PgDegreeProgressAudit.jsx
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
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { pgDegreeProgressAuditService } from '../services/pgDegreeProgressAuditService';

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

function PgDegreeProgressAudit() {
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
    const [importProgress, setImportProgress] = useState(null);
    const [loadingFilters, setLoadingFilters] = useState({});
    const [searchInput, setSearchInput] = useState('');
    const [isUploadingBulk, setIsUploadingBulk] = useState(false);
    const [bulkUploadProgress, setBulkUploadProgress] = useState(0);
    const [bulkUploadStatus, setBulkUploadStatus] = useState('');
    const fileInputRef = useRef(null);

    const toast = useToast();
    const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
    const bgColor = useColorModeValue('white', 'gray.800');
    const textColor = useColorModeValue('gray.600', 'gray.300');
    const borderColor = useColorModeValue('gray.200', 'gray.600');
    const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)'; // Purple theme for PG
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
            const response = await pgDegreeProgressAuditService.getPgDegreeProgressAudit(currentPage, 100, filters, sortField, sortDir);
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
            const result = await pgDegreeProgressAuditService.importFromSheet();
            const jobId = result.jobId;

            if (!jobId) {
                toast({ title: 'Success', description: result.message, status: 'success', duration: 3000 });
                setIsImporting(false);
                return;
            }

            const pollInterval = setInterval(async () => {
                try {
                    const status = await pgDegreeProgressAuditService.getImportStatus(jobId);
                    if (status.state === 'completed') {
                        clearInterval(pollInterval);
                        setIsImporting(false);
                        setImportProgress(null);
                        toast({ title: 'PG Import Complete', description: 'Records imported successfully.', status: 'success', duration: 5000 });
                        fetchData();
                    } else if (status.state === 'failed') {
                        clearInterval(pollInterval);
                        setIsImporting(false);
                        setImportProgress(null);
                        toast({ title: 'PG Import Failed', description: status.failedReason || 'Unknown error', status: 'error', duration: 5000 });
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
                setBulkUploadStatus(`Processing PG ${i + 1} of ${files.length}: ${file.name}`);
                setBulkUploadProgress(0);

                try {
                    const result = await pgDegreeProgressAuditService.importLocal(file);

                    if (result.success) {
                        successCount++;
                        const summaryLine = result.output?.find(line => line.includes('SUMMARY:'));
                        if (summaryLine) {
                            const match = summaryLine.match(/total of (\d+) rows/);
                            if (match) totalRows += parseInt(match[1]);
                        }
                    }
                } catch (fileError) {
                    console.error(`Error importing ${file.name}:`, fileError);
                    const data = fileError.response?.data;
                    toast({
                        title: `Failed: ${file.name}`,
                        description: data?.error || fileError.message,
                        status: 'error',
                        duration: 10000,
                        isClosable: true,
                    });
                }
            }

            if (successCount > 0) {
                toast({
                    title: 'Import Complete',
                    description: `Successfully processed ${successCount} PG files. Total rows: ${totalRows}`,
                    status: 'success',
                    duration: 7000,
                });
                fetchData();
            }
        } catch (error) {
            toast({ title: 'Import Process Error', description: error.message, status: 'error', duration: 5000 });
        } finally {
            setIsUploadingBulk(false);
            setBulkUploadProgress(0);
            setBulkUploadStatus('');
            if (fileInputRef.current) fileInputRef.current.value = '';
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
                    const vals = await pgDegreeProgressAuditService.getUnique(column, filterText);
                    const sorted = vals.sort((a, b) => a.value.localeCompare(b.value));
                    setFilteredValues(sorted);
                } catch (error) {
                    console.error(`Error fetching filtered unique for ${column}:`, error);
                }
            }, 300);

            return () => clearTimeout(timer);
        }, [filterText, column]);

        const handleSelectAll = () => {
            const fullFiltered = filteredValues.map(val => val.value);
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
                            <Checkbox isChecked={columnFilters[column]?.includes('')} onChange={e => handleCheckboxChange(column, '', e.target.checked)}>
                                (Blanks)
                            </Checkbox>
                        </Flex>
                    )}
                    {filteredValues.map(val => (
                        <Flex key={val.value} align="center" p={1}>
                            <Checkbox isChecked={columnFilters[column]?.includes(val.value)} onChange={e => handleCheckboxChange(column, val.value, e.target.checked)}>
                                {val.value}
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
                <PopoverContent shadow="xl">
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
                    <Flex justify="space-between" align="center" mb={4}>
                        <Box>
                            {isLoading ? (
                                <>
                                    <Skeleton height="32px" width="350px" mb={2} />
                                    <Skeleton height="20px" width="250px" />
                                </>
                            ) : (
                                <>
                                    <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                                        PG Degree Progress Audit
                                    </Text>
                                    <Text color={textColor} fontSize="sm">
                                        Manage PG degree progress audit records
                                    </Text>
                                </>
                            )}
                        </Box>

                        <VStack align="flex-end" spacing={2} width="100%">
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
                                            bg="purple.500"
                                            width={`${importProgress.percent || 0}%`}
                                            transition="width 0.5s ease-in-out"
                                        />
                                    </Box>
                                </Box>
                            )}
                            {isUploadingBulk && (
                                <Box width="100%" maxW="400px">
                                    <Flex justify="space-between" mb={1}>
                                        <Text fontSize="xs" fontWeight="bold" color="purple.600" noOfLines={1}>
                                            {bulkUploadStatus}: {bulkUploadProgress}%
                                        </Text>
                                    </Flex>
                                    <Progress value={bulkUploadProgress} size="xs" colorScheme="purple" borderRadius="full" />
                                </Box>
                            )}
                            <HStack spacing={2}>
                                <Tooltip label="Local Excel Import" hasArrow>
                                    <IconButton
                                        icon={isUploadingBulk ? <Spinner size="sm" /> : <Icon as={ArrowPathIcon} className="h-5 w-5" />}
                                        onClick={() => fileInputRef.current?.click()}
                                        isDisabled={isUploadingBulk}
                                        aria-label="Local Excel Import"
                                        colorScheme="purple"
                                        variant="outline"
                                    />
                                </Tooltip>
                                <Tooltip label="Import from G-Sheet" hasArrow>
                                    <IconButton
                                        icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
                                        onClick={handleImport}
                                        isDisabled={isImporting}
                                        colorScheme="purple"
                                        aria-label="Import from Sheet"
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

                <Box>
                    {displayMode === 'desktop' ? (
                        <Box overflowX="auto">
                            {isLoading ? (
                                <Table>
                                    <Thead>
                                        <Tr bg={gradientBg}>
                                            {[...Array(5)].map((_, i) => (
                                                <Th key={i} color="white"><Skeleton height="20px" width="80%" /></Th>
                                            ))}
                                        </Tr>
                                    </Thead>
                                    <Tbody>
                                        {[...Array(8)].map((_, i) => <SkeletonRow key={i} />)}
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
                                                <Td colSpan={5} textAlign="center" py={8} borderColor={borderColor}>No records found</Td>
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
                            ) : (
                                data.data.map(record => (
                                    <Card key={record.id} bg={bgColor} w="100%" p={4}>
                                        <Stack direction="column" align="start" spacing={2}>
                                            <Text fontSize="sm">ID: {record.student_id || 'N/A'}</Text>
                                            <Text fontSize="sm">Name: {record.student_name || 'N/A'}</Text>
                                            <Text fontSize="sm">Course: {record.course_code || 'N/A'}</Text>
                                            <Text fontSize="sm">Status: {record.enrollment_status || 'N/A'}</Text>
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

export default PgDegreeProgressAudit;
