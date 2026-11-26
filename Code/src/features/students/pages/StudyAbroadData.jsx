// src/pages/StudyAbroadData.jsx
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
    Progress,
    Icon,
    CardBody
} from '@chakra-ui/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    MagnifyingGlassIcon,
    FunnelIcon,
    ArrowPathIcon,
    XMarkIcon,
    CloudArrowUpIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { studyAbroadService } from '../services/studyAbroadService';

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
        {[...Array(8)].map((_, i) => (
            <Td key={i} borderColor="gray.200">
                <Box position="relative" overflow="hidden" borderRadius="md">
                    <Skeleton height="20px" />
                    <Shimmer />
                </Box>
            </Td>
        ))}
    </Tr>
);

function StudyAbroadData() {
    const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
    const [isLoading, setIsLoading] = useState(true);
    const [globalFilters, setGlobalFilters] = useState({ search: '' });
    const initialColumnFilters = {
        course_code: [], category: [], flame_course_mapped: [], batch: [],
    };
    const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
    const [sortField, setSortField] = useState('id');
    const [sortDir, setSortDir] = useState('DESC');
    const [currentPage, setCurrentPage] = useState(1);
    const [loadingFilters, setLoadingFilters] = useState({});
    const [searchInput, setSearchInput] = useState('');
    const [isUploading, setIsUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [uploadStatus, setUploadStatus] = useState('');
    const fileInputRef = useRef(null);
    const [isGoogleImporting, setIsGoogleImporting] = useState(false);

    const toast = useToast();
    const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
    const bgColor = useColorModeValue('white', 'gray.800');
    const textColor = useColorModeValue('gray.600', 'gray.300');
    const borderColor = useColorModeValue('gray.200', 'gray.600');
    const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
    const titleColor = useColorModeValue('gray.700', 'white');
    const hoverBg = useColorModeValue('gray.50', 'gray.700');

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
            const response = await studyAbroadService.fetchStudyAbroadData(currentPage, 100, filters, sortField, sortDir);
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

    const handleFileUpload = async (e) => {
        const files = Array.from(e.target.files);
        if (files.length === 0) return;

        setIsUploading(true);
        let successCount = 0;
        let totalRows = 0;

        try {
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                setUploadStatus(`Processing ${i + 1} of ${files.length}: ${file.name}`);
                setUploadProgress(0);

                try {
                    const result = await studyAbroadService.uploadStudyAbroadData(file, (progress) => {
                        setUploadProgress(progress);
                    });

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
                    toast({
                        title: `Failed: ${file.name}`,
                        description: fileError.response?.data?.error || fileError.message,
                        status: 'error',
                        duration: 10000,
                        isClosable: true,
                    });
                }
            }

            if (successCount > 0) {
                toast({
                    title: 'Import Complete',
                    description: `Successfully processed ${successCount} of ${files.length} files. Total rows: ${totalRows}`,
                    status: 'success',
                    duration: 7000,
                });
                fetchData();
            }
        } catch (error) {
            toast({
                title: 'Upload Failed',
                description: error.response?.data?.message || 'File import failed.',
                status: 'error',
                duration: 5000,
            });
        } finally {
            setIsUploading(false);
            setUploadProgress(0);
            setUploadStatus('');
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleGoogleImport = async () => {
        setIsGoogleImporting(true);
        try {
            const result = await studyAbroadService.importFromGoogleSheet();
            toast({
                title: 'Google Sheet Import Complete',
                description: result.message || 'Records imported successfully.',
                status: 'success',
                duration: 7000,
                isClosable: true,
            });
            fetchData();
        } catch (error) {
            toast({
                title: 'Google Sheet Import Failed',
                description: error.response?.data?.message || error.message || 'Import failed.',
                status: 'error',
                duration: 7000,
                isClosable: true,
            });
        } finally {
            setIsGoogleImporting(false);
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
                    const vals = await studyAbroadService.fetchUniqueStudyAbroadValues(column, filterText);
                    const sorted = vals.sort((a, b) => (a.value || '').localeCompare(b.value || ''));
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
                <Button size="sm" onClick={() => handleSort(column, 'ASC')}>Sort A to Z</Button>
                <Button size="sm" onClick={() => handleSort(column, 'DESC')}>Sort Z to A</Button>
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

    const renderFilterPopover = (column, label) => (
        <Popover placement="bottom-end">
            <PopoverTrigger>
                <Flex align="center" cursor="pointer">
                    <Text color="white">{label}</Text>
                    <IconButton icon={<FunnelIcon className="h-3 w-3" />} variant="ghost" size="xs" aria-label={`Filter ${column}`} color="white" _hover={{ bg: 'whiteAlpha.200' }} ml={1} />
                </Flex>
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
                    <Flex justify="space-between" align="center" mb={4} gap={4}>
                        <Box flexShrink={0}>
                            <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                                Study Abroad Student Records
                            </Text>
                            <Text color={textColor} fontSize="sm">
                                View and manage study abroad student records imported locally
                            </Text>
                        </Box>

                        <VStack align="flex-end" spacing={2} flex="1">
                            {isUploading && (
                                <Box width="100%" maxW="400px">
                                    <Flex justify="space-between" mb={1}>
                                        <Text fontSize="xs" fontWeight="bold" color="blue.600" noOfLines={1}>
                                            {uploadStatus}: {uploadProgress}%
                                        </Text>
                                    </Flex>
                                    <Progress value={uploadProgress} size="xs" colorScheme="blue" borderRadius="full" />
                                </Box>
                            )}
                            <HStack spacing={2}>
                                <Tooltip label="Import from Google Sheet" hasArrow>
                                    <IconButton
                                        icon={isGoogleImporting ? <Spinner size="sm" /> : <Icon as={CloudArrowUpIcon} className="h-5 w-5" />}
                                        onClick={handleGoogleImport}
                                        isDisabled={isGoogleImporting || isUploading}
                                        aria-label="Import from Google Sheet"
                                        colorScheme="green"
                                        variant="solid"
                                    />
                                </Tooltip>
                                <Tooltip label="Import Locally" hasArrow>
                                    <IconButton
                                        icon={isUploading ? <Spinner size="sm" /> : <Icon as={ArrowPathIcon} className="h-5 w-5" />}
                                        onClick={() => fileInputRef.current?.click()}
                                        isDisabled={isUploading || isGoogleImporting}
                                        aria-label="Import Locally"
                                        colorScheme="blue"
                                        variant="solid"
                                    />
                                </Tooltip>
                                <input
                                    type="file"
                                    ref={fileInputRef}
                                    style={{ display: 'none' }}
                                    accept=".xlsx,.xls,.csv"
                                    multiple
                                    onChange={handleFileUpload}
                                />
                            </HStack>
                        </VStack>
                    </Flex>

                    <Flex justify="space-between" align="center" mb={4}>
                        <HStack spacing={2}>
                            <InputGroup maxW="300px">
                                <InputLeftElement pointerEvents="none">
                                    <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                                </InputLeftElement>
                                <Input
                                    placeholder="Search student or course code..."
                                    value={searchInput}
                                    onChange={e => setSearchInput(e.target.value)}
                                />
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
                        {!isLoading && (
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
                            <TableVirtuoso
                                data={data.data || []}
                                style={{ height: 'calc(100vh - 350px)' }}
                                components={{
                                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                                    TableHead: Thead,
                                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                                    EmptyPlaceholder: () => (
                                        <Box textAlign="center" py={8}>
                                            No records found
                                        </Box>
                                    ),
                                }}
                                fixedHeaderContent={() => (
                                    <Tr bg={gradientBg}>
                                        <Th color="white" borderRight="1px solid white">Student ID</Th>
                                        <Th color="white" borderRight="1px solid white">Course ID</Th>
                                        <Th color="white" borderRight="1px solid white">{renderFilterPopover('batch', 'Batch')}</Th>
                                        <Th color="white" borderRight="1px solid white">{renderFilterPopover('course_code', 'Course Code')}</Th>
                                        <Th color="white" borderRight="1px solid white">Course Name</Th>
                                        <Th color="white" borderRight="1px solid white">Credits</Th>
                                        <Th color="white" borderRight="1px solid white">{renderFilterPopover('flame_course_mapped', 'FLAME Mapped')}</Th>
                                        <Th color="white">{renderFilterPopover('category', 'Category')}</Th>
                                    </Tr>
                                )}
                                itemContent={(index, record) => (
                                    <>
                                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                            <Text fontSize="xs" fontWeight="bold">{record.student_id}</Text>
                                        </Td>
                                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                            <Text fontSize="xs">{record.course_id}</Text>
                                        </Td>
                                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                            <Text fontSize="xs">{record.batch}</Text>
                                        </Td>
                                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                            <Text fontSize="xs" fontWeight="semibold">{record.course_code}</Text>
                                        </Td>
                                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                            <Text fontSize="xs" noOfLines={1}>{record.course_name}</Text>
                                        </Td>
                                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                            <Text fontSize="xs">{record.credits}</Text>
                                        </Td>
                                        <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                                            <Text fontSize="xs">{record.flame_course_mapped}</Text>
                                        </Td>
                                        <Td borderColor={borderColor}>
                                            <Text fontSize="xs">{record.category}</Text>
                                        </Td>
                                    </>
                                )}
                            />
                        </Box>
                    ) : (
                        <Stack spacing={4} px={4} py={2}>
                            {isLoading ? (
                                [...Array(6)].map((_, i) => <Skeleton key={i} height="120px" borderRadius="md" />)
                            ) : data.data.length === 0 ? (
                                <Text color={textColor}>No records found</Text>
                            ) : (
                                data.data.map(record => (
                                    <Card key={record.id} bg={bgColor} w="100%" p={4} variant="outline">
                                        <VStack align="start" spacing={1}>
                                            <Flex w="full" justify="space-between">
                                                <Text fontSize="sm" fontWeight="bold">ID: {record.student_id}</Text>
                                                <Text fontSize="xs" color="blue.500">{record.batch}</Text>
                                            </Flex>
                                            <Text fontSize="sm" fontWeight="semibold">{record.course_code} - {record.course_name}</Text>
                                            <Text fontSize="xs">Mapped: {record.flame_course_mapped || 'N/A'}</Text>
                                            <Flex w="full" justify="space-between">
                                                <Text fontSize="xs">Credits: {record.credits}</Text>
                                                <Text fontSize="xs" fontWeight="bold">{record.category}</Text>
                                            </Flex>
                                        </VStack>
                                    </Card>
                                ))
                            )}
                        </Stack>
                    )}
                </Box>
            </Card >
        </Box >
    );
}

export default StudyAbroadData;
