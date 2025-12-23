// src/components/AuditingConsole.jsx
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
    Box,
    Flex,
    Text,
    Grid,
    GridItem,
    Select,
    Button,
    Card,
    CardBody,
    CardHeader,
    Stat,
    StatLabel,
    StatNumber,
    StatHelpText,
    useColorModeValue,
    Skeleton,
    Icon,
    VStack,
    HStack,
    Input,
    InputGroup,
    InputLeftElement,
    Badge,
    Collapse,
    Heading,
    Divider,
    Spinner,
    Tooltip,
    Progress,
    Table,
    Thead,
    Tbody,
    Tr,
    Th,
    Td,
    Modal,
    ModalOverlay,
    ModalContent,
    ModalHeader,
    ModalBody,
    ModalCloseButton
} from '@chakra-ui/react';
import {
    PieChart,
    Pie,
    Cell,
    ResponsiveContainer,
    Tooltip as RechartsTooltip,
    Legend
} from 'recharts';
import {
    useReactTable,
    getCoreRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    getFilteredRowModel,
    flexRender,
    createColumnHelper
} from '@tanstack/react-table';
import { motion, AnimatePresence } from 'framer-motion';
import { auditingService } from '../services/auditingService';
import {
    MagnifyingGlassIcon,
    ClipboardDocumentCheckIcon,
    AcademicCapIcon,
    TrophyIcon,
    ExclamationTriangleIcon,
    PlayIcon,
    ChartBarIcon,
    ChevronDownIcon
} from '@heroicons/react/24/outline';

const MotionBox = motion(Box);
const MotionCard = motion(Card);

const COLORS = ['#8884d8', '#82ca9d', '#ffc658', '#ff7300', '#a4de6c']; // For pie chart segments

const AuditingConsole = () => {
    // Core State
    const [batches, setBatches] = useState([]);
    const [validYears, setValidYears] = useState([]);
    const [periods, setPeriods] = useState([]);

    const [filters, setFilters] = useState({
        batch: '',
        academicYear: '',
        period: ''
    });

    const [loading, setLoading] = useState(false);
    const [auditData, setAuditData] = useState({
        uok: { summary: {}, details: {}, affectedCategories: 0 },
        sports: { summary: { totalShortfalls: 0 }, details: [] },
        cgpa: { summary: { totalShortfalls: 0 }, details: [], lowestGpa: null }
    });

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalContent, setModalContent] = useState({ type: '', data: null, title: '', subType: null });

    // Section Refs for Scroll
    const sections = useRef({
        uok: { current: null },
        sports: { current: null },
        cgpa: { current: null }
    });

    // Per-Table Search States (for full modals)
    const [uokSearch, setUokSearch] = useState('');
    const [sportsSearch, setSportsSearch] = useState('');
    const [cgpaSearch, setCgpaSearch] = useState('');

    // Theme Colors
    const cardBg = useColorModeValue('white', 'gray.800');
    const pageBg = useColorModeValue('gray.50', 'gray.900');
    const gradientText = useColorModeValue('linear(to-r, blue.600, purple.600)', 'linear(to-r, blue.200, purple.200)');
    const borderColor = useColorModeValue('gray.200', 'gray.700');

    // Computed Audit Context
    const yearIndex = useMemo(() => validYears.indexOf(filters.academicYear), [validYears, filters.academicYear]);
    const yearScope = `Year ${yearIndex + 1}`;
    const isYearCompleted = useMemo(() => {
        if (!filters.academicYear) return false;
        const currentDate = new Date();
        const currentMonth = currentDate.getMonth() + 1;
        const currentYear = currentDate.getFullYear();
        let currentAcadStartYear = currentYear;
        if (currentMonth < 8) {
            currentAcadStartYear = currentYear - 1;
        }
        const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;
        return filters.academicYear < currentAcadYearStr;
    }, [filters.academicYear]);
    const auditScope = isYearCompleted
        ? `${yearScope} (Completed)`
        : `${yearScope} | ${filters.period}`;
    const auditMode = isYearCompleted ? 'Global (Year-End)' : 'Progressive (Term)';

    // Has Data Check
    const hasAuditData = Object.keys(auditData.uok.summary).length > 0 || auditData.sports.summary.totalShortfalls > 0 || auditData.cgpa.summary.totalShortfalls > 0;

    // Load Batches on Mount
    useEffect(() => {
        loadBatches();
    }, []);

    // Cascade Filters
    useEffect(() => {
        if (filters.batch) {
            loadYears();
        } else {
            resetCascade();
        }
    }, [filters.batch]);

    useEffect(() => {
        if (filters.batch && filters.academicYear) {
            loadPeriods();
        } else {
            setPeriods([]);
            setFilters(prev => ({ ...prev, period: '' }));
        }
    }, [filters.academicYear]);

    // Handlers
    const loadBatches = async () => {
        try {
            const data = await auditingService.getUniqueBatches();
            setBatches(data);
        } catch (error) {
            console.error('Failed to load batches', error);
        }
    };

    const loadYears = async () => {
        try {
            const data = await auditingService.getValidAcademicYears(filters.batch);
            setValidYears(data);
            if (data.length > 0 && !filters.academicYear) {
                setFilters(prev => ({ ...prev, academicYear: data[0], period: '' }));
            }
        } catch (error) {
            console.error('Failed to load years', error);
        }
    };

    const loadPeriods = async () => {
        try {
            const data = await auditingService.getValidPeriods(filters.batch, filters.academicYear);
            setPeriods(data);
            if (data.length > 0 && !filters.period) {
                setFilters(prev => ({ ...prev, period: data[0] }));
            }
        } catch (error) {
            console.error('Failed to load periods', error);
        }
    };

    const resetCascade = () => {
        setValidYears([]);
        setPeriods([]);
        setFilters(prev => ({ ...prev, academicYear: '', period: '' }));
        setAuditData({
            uok: { summary: {}, details: {}, affectedCategories: 0 },
            sports: { summary: { totalShortfalls: 0 }, details: [] },
            cgpa: { summary: { totalShortfalls: 0 }, details: [], lowestGpa: null }
        });
    };

    const handleRunAudit = async () => {
        if (!filters.batch || !filters.academicYear) return;
        setLoading(true);

        try {
            const { batch, academicYear, period } = filters;

            await Promise.all([
                auditingService.runUokAudit(batch, academicYear, period),
                auditingService.runSportsAudit(batch, academicYear, period),
                auditingService.runCgpaAudit(batch, academicYear, period)
            ]);

            const [uokRes, sportsRes, cgpaRes] = await Promise.all([
                auditingService.fetchUokResults(batch, academicYear),
                auditingService.fetchSportsResults(batch, academicYear, period),
                auditingService.fetchCgpaResults(batch, academicYear, period)
            ]);

            const uokDetails = {};
            uokRes.data.forEach(item => {
                if (!uokDetails[item.uok_name]) uokDetails[item.uok_name] = [];
                uokDetails[item.uok_name].push(item);
            });

            const affectedCategories = Object.keys(uokRes.stats.byCategory || {}).filter(k => (uokRes.stats.byCategory[k] || 0) > 0).length;

            const lowestGpa = cgpaRes.data.length > 0
                ? Math.min(...cgpaRes.data.map(d => parseFloat(d.cumulative_gpa)).filter(g => !isNaN(g)))
                : null;

            setAuditData({
                uok: { summary: uokRes.stats.byCategory || {}, details: uokDetails, affectedCategories },
                sports: { summary: { totalShortfalls: sportsRes.stats.totalShortfalls || 0 }, details: sportsRes.data || [] },
                cgpa: { summary: { totalShortfalls: cgpaRes.stats.totalShortfalls || 0 }, details: cgpaRes.data || [], lowestGpa }
            });

        } catch (error) {
            console.error('Audit failed', error);
        } finally {
            setLoading(false);
        }
    };

    const openModal = (type, data, title, subType = null) => {
        setModalContent({ type, data, title, subType });
        setIsModalOpen(true);
        // Reset search for this type
        if (type === 'uok' || subType === 'uok') setUokSearch('');
        if (type === 'sports') setSportsSearch('');
        if (type === 'cgpa') setCgpaSearch('');
    };

    const closeModal = () => setIsModalOpen(false);

    // UoK Pie Chart Data
    const uokChartData = useMemo(() => {
        return Object.entries(auditData.uok.summary).map(([name, count]) => ({ name, value: count }));
    }, [auditData.uok.summary]);

    // Summary Signal Cards
    const SummaryCard = ({ title, flagged, subMetric, icon, color, onClick, onScroll }) => (
        <MotionCard
            onClick={onClick || onScroll}
            cursor="pointer"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            bg={cardBg}
            boxShadow="lg"
            borderRadius="xl"
            borderLeft="4px solid"
            borderColor={`${color}.500`}
            overflow="hidden"
            _hover={{ boxShadow: 'xl', transform: 'translateY(-2px)' }}
        >
            <CardBody py={6}>
                <Flex justify="space-between" align="center">
                    <VStack align="start" spacing={2}>
                        <Heading size="sm" color="gray.700">{title}</Heading>
                        <Text fontSize="4xl" fontWeight="extrabold" color={`${color}.600`}>❌ {flagged}</Text>
                        <Text fontSize="sm" color="gray.600" fontWeight="medium">{subMetric}</Text>
                    </VStack>
                    <Box p={4} bg={`${color}.50`} borderRadius="full" color={`${color}.500`}>
                        <Icon as={icon} boxSize={8} />
                    </Box>
                </Flex>
            </CardBody>
        </MotionCard>
    );

    // Compact Preview Table
    const CompactTable = ({ data, tableId, title, onViewMore, emptyMsg = 'No shortfalls flagged.' }) => {
        const previewData = data.slice(0, 5);
        const columns = [
            { header: 'Student Name', key: 'student_name', render: (row) => <Text fontWeight="bold">{row.student_name}</Text> },
            { header: 'ID', key: 'student_id', render: (row) => <Badge variant="subtle" colorScheme="gray">{row.student_id}</Badge> },
            { header: 'Batch', key: 'batch', render: (row) => row.batch },
            { header: 'Period', key: 'period', render: (row) => <Badge colorScheme="purple">{row.period || row.academic_year}</Badge> },
            {
                header: 'Details', key: 'details', render: (row) => {
                    let detail;
                    if (tableId === 'sports') detail = row.shortfall_details || `${row.count_passed || 0} Passes`;
                    if (tableId === 'cgpa') detail = `GPA: ${row.cumulative_gpa || 'N/A'}`;
                    if (tableId === 'uok') detail = row.count_met ? `${row.count_met} Courses Passed` : 'Shortfall Detected';
                    return <Tooltip label={detail}><Text fontSize="sm" color="gray.600" noOfLines={1}>{detail}</Text></Tooltip>;
                }
            }
        ];

        return (
            <Card bg={cardBg} borderRadius="xl" overflow="hidden">
                <CardHeader pb={2}>
                    <Heading size="sm">{title}</Heading>
                </CardHeader>
                <CardBody p={4}>
                    {previewData.length === 0 ? (
                        <Flex align="center" justify="center" p={8} direction="column" gap={3} color="green.500">
                            <ClipboardDocumentCheckIcon style={{ width: 32 }} />
                            <Text fontSize="sm">{emptyMsg}</Text>
                        </Flex>
                    ) : (
                        <>
                            <Box overflowX="auto">
                                <Table variant="simple" size="sm">
                                    <Thead bg={useColorModeValue('gray.50', 'gray.700')}>
                                        <Tr>
                                            {columns.map((col, idx) => (
                                                <Th key={idx} fontSize="xs" color="gray.500">{col.header}</Th>
                                            ))}
                                        </Tr>
                                    </Thead>
                                    <Tbody>
                                        {previewData.map((row, idx) => (
                                            <Tr key={idx} _hover={{ bg: useColorModeValue('gray.50', 'gray.700') }}>
                                                {columns.map((col, cIdx) => (
                                                    <Td key={cIdx} fontSize="xs" p={2}>
                                                        {col.render(row)}
                                                    </Td>
                                                ))}
                                            </Tr>
                                        ))}
                                    </Tbody>
                                </Table>
                            </Box>
                            {data.length > 5 && (
                                <HStack justify="end" mt={4}>
                                    <Button size="sm" variant="outline" onClick={onViewMore} leftIcon={<ChevronDownIcon style={{ width: '16px' }} />}>
                                        View All {data.length} Students
                                    </Button>
                                </HStack>
                            )}
                        </>
                    )}
                </CardBody>
            </Card>
        );
    };

    // Full Advanced Table (for modals)
    const AdvancedTable = ({ data, searchState, setSearchState, tableId, emptyMsg = 'No shortfalls flagged. All requirements met!' }) => {
        const columnHelper = createColumnHelper();

        const finalColumns = useMemo(() => {
            if (data.length === 0) return [];
            return [
                columnHelper.accessor('student_name', {
                    header: 'Student Name',
                    cell: info => <Text fontWeight="bold">{info.getValue()}</Text>
                }),
                columnHelper.accessor('student_id', {
                    header: 'Student ID',
                    cell: info => <Badge variant="subtle" colorScheme="gray">{info.getValue()}</Badge>
                }),
                columnHelper.accessor('batch', { header: 'Batch' }),
                columnHelper.accessor(row => row.period || row.academic_year, {
                    header: 'Period',
                    cell: info => <Badge colorScheme="purple">{info.getValue()}</Badge>
                }),
                ...(tableId === 'uok' ? [columnHelper.accessor('uok_name', {
                    header: 'UoK Category',
                    cell: info => <Badge colorScheme="teal" variant="outline">{info.getValue()}</Badge>
                })] : []),
                columnHelper.accessor(row => {
                    if (tableId === 'sports') return row.shortfall_details || `${row.count_passed || 0} Passes`;
                    if (tableId === 'cgpa') return `GPA: ${row.cumulative_gpa || 'N/A'}`;
                    return row.count_met ? `${row.count_met} Courses Passed` : 'Shortfall Detected';
                }, {
                    header: 'Details',
                    cell: info => (
                        <Tooltip label={info.getValue()} placement="top">
                            <Text fontSize="sm" color="gray.600">{info.getValue()}</Text>
                        </Tooltip>
                    )
                }),
                columnHelper.display({
                    id: 'actions',
                    header: 'Actions',
                    cell: () => <Button size="xs" variant="ghost" colorScheme="red">Resolve</Button>
                })
            ];
        }, [data, tableId]);

        const table = useReactTable({
            data,
            columns: finalColumns,
            state: { globalFilter: searchState },
            onGlobalFilterChange: setSearchState,
            getCoreRowModel: getCoreRowModel(),
            getPaginationRowModel: getPaginationRowModel(),
            getSortedRowModel: getSortedRowModel(),
            getFilteredRowModel: getFilteredRowModel(),
            globalFilterFn: 'includesString',
            initialState: { pagination: { pageSize: 10 } }
        });

        return (
            <Box>
                <Flex justify="space-between" align="center" mb={4}>
                    <Heading size="md">Flagged Students</Heading>
                    <InputGroup size="sm" maxW="300px">
                        <InputLeftElement pointerEvents="none">
                            <MagnifyingGlassIcon style={{ width: '16px' }} color="gray.400" />
                        </InputLeftElement>
                        <Input
                            placeholder="Search students..."
                            value={searchState ?? ''}
                            onChange={e => setSearchState(e.target.value)}
                            borderRadius="full"
                        />
                    </InputGroup>
                </Flex>
                {data.length === 0 ? (
                    <Flex align="center" justify="center" p={12} direction="column" gap={3} color="green.500">
                        <ClipboardDocumentCheckIcon style={{ width: 48 }} />
                        <Text>{emptyMsg}</Text>
                    </Flex>
                ) : (
                    <>
                        <Box overflowX="auto" mb={4}>
                            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                <thead>
                                    {table.getHeaderGroups().map(headerGroup => (
                                        <tr key={headerGroup.id}>
                                            {headerGroup.headers.map(header => (
                                                <th
                                                    key={header.id}
                                                    style={{
                                                        padding: '12px',
                                                        textAlign: 'left',
                                                        fontWeight: 'bold',
                                                        color: 'gray.500',
                                                        borderBottom: `1px solid ${borderColor}`
                                                    }}
                                                    onClick={header.column.getToggleSortingHandler()}
                                                >
                                                    {flexRender(header.column.columnDef.header, header.getContext())}
                                                    {header.column.getCanSort() && (
                                                        <span style={{ marginLeft: '4px', fontSize: '12px' }}>
                                                            {header.column.getIsSorted() === 'asc' ? '↑' : '↓'}
                                                        </span>
                                                    )}
                                                </th>
                                            ))}
                                        </tr>
                                    ))}
                                </thead>
                                <tbody>
                                    {table.getRowModel().rows.map(row => (
                                        <motion.tr
                                            key={row.id}
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ delay: row.index * 0.05 }}
                                        >
                                            {row.getVisibleCells().map(cell => (
                                                <td key={cell.id} style={{ padding: '12px', borderBottom: `1px solid ${borderColor}` }}>
                                                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                                </td>
                                            ))}
                                        </motion.tr>
                                    ))}
                                </tbody>
                            </table>
                        </Box>
                        <HStack justify="center" p={4} borderTop="1px solid" borderColor={borderColor}>
                            <Button
                                size="sm"
                                onClick={() => table.previousPage()}
                                disabled={!table.getCanPreviousPage()}
                            >
                                Previous
                            </Button>
                            <Text>Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}</Text>
                            <Button
                                size="sm"
                                onClick={() => table.nextPage()}
                                disabled={!table.getCanNextPage()}
                            >
                                Next
                            </Button>
                        </HStack>
                    </>
                )}
            </Box>
        );
    };

    // Modal Content Render
    const renderModalContent = () => {
        const { type, data, title, subType } = modalContent;
        if (type === 'uok-sub') {
            return <AdvancedTable data={data} searchState={uokSearch} setSearchState={setUokSearch} tableId="uok" />;
        }
        if (type === 'uok') {
            return (
                <VStack spacing={6} align="stretch">
                    <MotionBox initial={{ opacity: 0 }} animate={{ opacity: 1 }} mb={4}>
                        <Card bg={cardBg} p={4} borderRadius="xl">
                            <CardBody p={4}>
                                <ResponsiveContainer width="100%" height={250}>
                                    <PieChart>
                                        <Pie data={uokChartData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} fill="#8884d8">
                                            {uokChartData.map((entry, index) => (
                                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                            ))}
                                        </Pie>
                                        <RechartsTooltip />
                                        <Legend />
                                    </PieChart>
                                </ResponsiveContainer>
                            </CardBody>
                        </Card>
                    </MotionBox>
                    {Object.entries(data).map(([uokName, students]) => (
                        <Box key={uokName} p={4} border="1px solid" borderColor={borderColor} borderRadius="lg">
                            <Heading size="md" mb={4} display="flex" alignItems="center">
                                <Box w={3} h={3} bg="purple.400" borderRadius="full" mr={2} />
                                {uokName} ({students.length} flagged)
                            </Heading>
                            <AdvancedTable data={students} searchState={uokSearch} setSearchState={setUokSearch} tableId="uok" />
                        </Box>
                    ))}
                </VStack>
            );
        }
        if (type === 'sports') {
            return <AdvancedTable data={data} searchState={sportsSearch} setSearchState={setSportsSearch} tableId="sports" />;
        }
        if (type === 'cgpa') {
            return <AdvancedTable data={data} searchState={cgpaSearch} setSearchState={setCgpaSearch} tableId="cgpa" />;
        }
        return null;
    };

    // Main Render
    const totalStudents = 100; // Placeholder

    return (
        <Box minH="100vh" bg={pageBg} p={[4, 6, 8]}>
            {/* Header & Filters */}
            <MotionBox initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} mb={8}>
                <Flex justify="space-between" align="center" direction={['column', 'row']} gap={4}>
                    <VStack align="start" spacing={1}>
                        <Text fontSize="3xl" fontWeight="900" bgGradient={gradientText} bgClip="text">
                            Auditing Console
                        </Text>
                        <Text color="gray.500" fontSize="sm">
                            Self-driven shortfall detection: Focus on flagged students only.
                        </Text>
                    </VStack>
                    <Card borderRadius="xl" shadow="sm" w={['100%', 'auto']}>
                        <CardBody py={4} px={6}>
                            <Grid templateColumns={['repeat(4, 1fr)', 'repeat(4, auto) 1fr']} gap={3} align="center">
                                <Select
                                    placeholder="Batch"
                                    value={filters.batch}
                                    onChange={e => setFilters(prev => ({ ...prev, batch: e.target.value }))}
                                    size="md"
                                >
                                    {batches.map(b => <option key={b} value={b}>{b}</option>)}
                                </Select>
                                <Select
                                    placeholder="Academic Year"
                                    value={filters.academicYear}
                                    onChange={e => setFilters(prev => ({ ...prev, academicYear: e.target.value }))}
                                    isDisabled={!filters.batch}
                                    size="md"
                                >
                                    {validYears.map(y => <option key={y} value={y}>{y}</option>)}
                                </Select>
                                <Select
                                    placeholder="Period"
                                    value={filters.period}
                                    onChange={e => setFilters(prev => ({ ...prev, period: e.target.value }))}
                                    isDisabled={!filters.academicYear}
                                    size="md"
                                >
                                    {periods.map(p => <option key={p} value={p}>{p}</option>)}
                                </Select>
                                <Button
                                    leftIcon={<PlayIcon style={{ width: '20px' }} />}
                                    colorScheme="blue"
                                    onClick={handleRunAudit}
                                    isLoading={loading}
                                    isDisabled={!filters.batch || !filters.academicYear}
                                    w="full"
                                >
                                    Run Audit
                                </Button>
                            </Grid>
                        </CardBody>
                    </Card>
                </Flex>
            </MotionBox>

            {/* Audit Context Banner (Sticky) */}
            <AnimatePresence>
                {hasAuditData && (
                    <MotionBox
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        position="sticky"
                        top={4}
                        zIndex={10}
                        mb={6}
                        bg={cardBg}
                        p={4}
                        borderRadius="xl"
                        boxShadow="md"
                        border="1px solid"
                        borderColor={borderColor}
                    >
                        <Flex wrap="wrap" gap={4} align="center" justify="space-between">
                            <HStack spacing={6}>
                                <Text fontWeight="bold" color="purple.600">Audit Scope:</Text>
                                <Text fontWeight="semibold">{auditScope}</Text>
                                <Divider orientation="vertical" h={6} />
                                <Text fontWeight="bold" color="blue.600">Batch:</Text>
                                <Badge colorScheme="blue" variant="solid">{filters.batch}</Badge>
                                <Divider orientation="vertical" h={6} />
                                <Text fontWeight="bold" color="green.600">Academic Year:</Text>
                                <Badge colorScheme="green" variant="solid">{filters.academicYear}</Badge>
                            </HStack>
                            <Text fontWeight="semibold" color="gray.700">Audit Mode: {auditMode}</Text>
                        </Flex>
                    </MotionBox>
                )}
            </AnimatePresence>

            {/* Summary Signal Cards */}
            <AnimatePresence>
                {hasAuditData && (
                    <MotionBox initial={{ opacity: 0 }} animate={{ opacity: 1 }} mb={8}>
                        <Grid templateColumns={['1fr', 'repeat(3, 1fr)']} gap={6}>
                            <GridItem>
                                <SummaryCard
                                    title="UoK Audit"
                                    flagged={Object.values(auditData.uok.summary).reduce((a, b) => a + b, 0)}
                                    subMetric={`${auditData.uok.affectedCategories} categories affected`}
                                    icon={AcademicCapIcon}
                                    color="purple"
                                    onScroll={() => sections.uok.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                />
                            </GridItem>
                            <GridItem>
                                <SummaryCard
                                    title="Sports Audit"
                                    flagged={auditData.sports.summary.totalShortfalls}
                                    subMetric="Required: 4 Passes (Year 1)"
                                    icon={TrophyIcon}
                                    color="orange"
                                    onScroll={() => sections.sports.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                />
                            </GridItem>
                            <GridItem>
                                <SummaryCard
                                    title="CGPA Audit"
                                    flagged={auditData.cgpa.summary.totalShortfalls}
                                    subMetric={`Lowest: ${auditData.cgpa.lowestGpa ? auditData.cgpa.lowestGpa.toFixed(2) : 'N/A'}`}
                                    icon={ExclamationTriangleIcon}
                                    color="red"
                                    onScroll={() => sections.cgpa.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                />
                            </GridItem>
                        </Grid>
                    </MotionBox>
                )}
            </AnimatePresence>

            {/* Preview Sections */}
            <AnimatePresence mode="wait">
                {loading ? (
                    <MotionBox key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} py={20} textAlign="center">
                        <VStack spacing={6}>
                            <Spinner size="xl" color="blue.500" />
                            <Text>Auditing in progress...</Text>
                            <Skeleton height="300px" width="100%" borderRadius="xl" />
                        </VStack>
                    </MotionBox>
                ) : hasAuditData ? (
                    <MotionBox key="data" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
                        <VStack spacing={8} align="stretch">
                            {/* UoK Section */}
                            <Box ref={sections.uok}>
                                <Heading size="lg" mb={4}>UoK Shortfalls Preview</Heading>
                                <VStack spacing={4} align="stretch">
                                    {Object.entries(auditData.uok.details).map(([uokName, students]) => (
                                        <CompactTable
                                            key={uokName}
                                            data={students}
                                            tableId="uok"
                                            title={`${uokName} (${students.length} flagged)`}
                                            onViewMore={() => openModal('uok-sub', students, `${uokName} Details`, 'uok')}
                                        />
                                    ))}
                                </VStack>
                            </Box>

                            {/* Sports Section */}
                            <Divider />
                            <Box ref={sections.sports}>
                                <Heading size="lg" mb={4}>Sports Shortfalls Preview</Heading>
                                <CompactTable
                                    data={auditData.sports.details}
                                    tableId="sports"
                                    title="Top Flagged Students"
                                    onViewMore={() => openModal('sports', auditData.sports.details, 'Sports Audit Details')}
                                />
                            </Box>

                            {/* CGPA Section */}
                            <Divider />
                            <Box ref={sections.cgpa}>
                                <Heading size="lg" mb={4}>CGPA Shortfalls Preview</Heading>
                                <CompactTable
                                    data={auditData.cgpa.details}
                                    tableId="cgpa"
                                    title="Top At-Risk Students"
                                    onViewMore={() => openModal('cgpa', auditData.cgpa.details, 'CGPA Audit Details')}
                                />
                            </Box>
                        </VStack>
                    </MotionBox>
                ) : (
                    <MotionBox key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} py={20} textAlign="center" color="gray.400">
                        <VStack spacing={4}>
                            <ChartBarIcon style={{ width: 48 }} />
                            <Text fontSize="xl" fontWeight="medium">No shortfalls detected yet.</Text>
                            <Text fontSize="sm">Run an audit to scan for flagged students.</Text>
                        </VStack>
                    </MotionBox>
                )}
            </AnimatePresence>

            {/* Full Details Modal */}
            <Modal isOpen={isModalOpen} onClose={closeModal} size="6xl" scrollBehavior="inside">
                <ModalOverlay />
                <ModalContent maxH="90vh">
                    <ModalHeader>{modalContent.title}</ModalHeader>
                    <ModalCloseButton />
                    <ModalBody p={0}>{renderModalContent()}</ModalBody>
                </ModalContent>
            </Modal>
        </Box>
    );
};

export default AuditingConsole;