// First, install these advanced React libraries for enhanced UI and functionality:
// npm install recharts @tanstack/react-table
// Recharts: For dynamic charts (e.g., pie for UoK distribution, bar for shortfalls).
// @tanstack/react-table: For supercharged tables with built-in search, filtering, pagination, sorting.
// These will make the console feel more "self-driven" – tables auto-filter/search, charts update dynamically,
// inspired by the clean, card-grid layouts in Sneat (Vue/Nuxt dashboard with stats + charts + tables)
// and Materio (Bootstrap admin with vertical flow, responsive grids, and interactive elements).

// src/components/AuditingConsole.jsx
import React, { useState, useEffect, useMemo } from 'react';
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
    useDisclosure,
    Heading,
    Divider,
    Spinner,
    Tooltip,
    Progress
} from '@chakra-ui/react';
import {
    PieChart,
    Pie,
    Cell,
    BarChart,
    Bar,
    XAxis,
    YAxis,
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
    FunnelIcon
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
        uok: { summary: {}, details: {} },
        sports: { summary: {}, details: [] },
        cgpa: { summary: {}, details: [] }
    });

    // Per-Table Search States (for TanStack Table global filter)
    const [uokSearch, setUokSearch] = useState('');
    const [sportsSearch, setSportsSearch] = useState('');
    const [cgpaSearch, setCgpaSearch] = useState('');

    // Theme Colors
    const cardBg = useColorModeValue('white', 'gray.800');
    const pageBg = useColorModeValue('gray.50', 'gray.900');
    const gradientText = useColorModeValue('linear(to-r, blue.600, purple.600)', 'linear(to-r, blue.200, purple.200)');
    const borderColor = useColorModeValue('gray.200', 'gray.700');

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
            // Auto-select first year if available (self-driven feel)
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
            // Auto-select first period (self-driven)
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
        setAuditData({ uok: { summary: {}, details: {} }, sports: { summary: {}, details: [] }, cgpa: { summary: {}, details: [] } });
    };

    const handleRunAudit = async () => {
        if (!filters.batch || !filters.academicYear) return;
        setLoading(true);

        try {
            const { batch, academicYear, period } = filters;

            // Trigger all audits concurrently
            await Promise.all([
                auditingService.runUokAudit(batch, academicYear, period),
                auditingService.runSportsAudit(batch, academicYear, period),
                auditingService.runCgpaAudit(batch, academicYear, period)
            ]);

            // Fetch fresh data
            const [uokRes, sportsRes, cgpaRes] = await Promise.all([
                auditingService.fetchUokResults(batch, academicYear),
                auditingService.fetchSportsResults(batch, academicYear, period),
                auditingService.fetchCgpaResults(batch, academicYear, period)
            ]);

            // Format UoK: Group details by category
            const uokDetails = {};
            uokRes.data.forEach(item => {
                if (!uokDetails[item.uok_name]) uokDetails[item.uok_name] = [];
                uokDetails[item.uok_name].push(item);
            });

            setAuditData({
                uok: { summary: uokRes.stats.byCategory || {}, details: uokDetails },
                sports: { summary: { totalShortfalls: sportsRes.stats.totalShortfalls || 0 }, details: sportsRes.data || [] },
                cgpa: { summary: { totalShortfalls: cgpaRes.stats.totalShortfalls || 0 }, details: cgpaRes.data || [] }
            });

        } catch (error) {
            console.error('Audit failed', error);
            // TODO: Add toast notification
        } finally {
            setLoading(false);
        }
    };

    // UoK Pie Chart Data (dynamic from summary)
    const uokChartData = useMemo(() => {
        return Object.entries(auditData.uok.summary).map(([name, count]) => ({ name, value: count }));
    }, [auditData.uok.summary]);

    // Render Stat Cards (enhanced with progress-like visuals)
    const renderStatCard = (title, count, totalStudents, icon, colorScheme, isUok = false) => {
        const percentage = totalStudents > 0 ? Math.round((count / totalStudents) * 100) : 0;
        return (
            <MotionCard
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                bg={cardBg}
                boxShadow="lg"
                borderRadius="xl"
                borderLeft="4px solid"
                borderColor={`${colorScheme}.500`}
                overflow="hidden"
            >
                <CardBody py={6}>
                    <Flex justify="space-between" align="center">
                        <VStack align="start" spacing={2}>
                            <StatLabel fontSize="sm" color="gray.500" fontWeight="bold">{title}</StatLabel>
                            <StatNumber fontSize="3xl" fontWeight="800" color={`${colorScheme}.600`}>{count}</StatNumber>
                            {totalStudents > 0 && (
                                <HStack spacing={1}>
                                    <Progress size="xs" width="16" value={percentage} colorScheme={colorScheme} borderRadius="full" />
                                    <StatHelpText mb={0} fontSize="xs" color="gray.400">{percentage}% of cohort</StatHelpText>
                                </HStack>
                            )}
                        </VStack>
                        <Box p={3} bg={`${colorScheme}.50`} borderRadius="full" color={`${colorScheme}.500`}>
                            <Icon as={icon} boxSize={6} />
                        </Box>
                    </Flex>
                </CardBody>
            </MotionCard>
        );
    };

    // Advanced Table Component using TanStack Table
    const AdvancedTable = ({ data, columns, searchState, setSearchState, tableId, emptyMsg = 'No shortfalls flagged. All requirements met!' }) => {
        const columnHelper = createColumnHelper();

        // Dynamic columns based on data (self-driven: auto-adapt)
        const finalColumns = useMemo(() => {
            if (data.length === 0) return [];
            const sampleRow = data[0];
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
                    cell: () => <Button size="xs" variant="ghost" colorScheme="red">Resolve</Button> // Placeholder for future
                })
            ].filter(col => {
                // Ensure column has data in sample
                if (col.accessor) {
                    const key = typeof col.accessor === 'function' ? col.accessor(sampleRow, { row: { original: sampleRow } }) : col.accessor;
                    return data.some(row => row[key] || (typeof key === 'string' && row[key]));
                }
                return true;
            });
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
            globalFilterFn: 'includesString', // Built-in search
            initialState: { pagination: { pageSize: 10 } }
        });

        return (
            <Card bg={cardBg} borderRadius="xl" overflow="hidden">
                <CardHeader pb={0}>
                    <Flex justify="space-between" align="center" w="full">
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
                </CardHeader>
                <CardBody p={0}>
                    {data.length === 0 ? (
                        <Flex align="center" justify="center" p={12} direction="column" gap={3} color="green.500">
                            <ClipboardDocumentCheckIcon style={{ width: 48 }} />
                            <Text>{emptyMsg}</Text>
                        </Flex>
                    ) : (
                        <>
                            <Box overflowX="auto">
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
                                                style={{ '&:hover': { bg: useColorModeValue('gray.50', 'gray.700') } }}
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
                            {/* Pagination */}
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
                </CardBody>
            </Card>
        );
    };

    // Main Render
    const totalStudents = 100; // Placeholder; fetch real cohort size if needed via API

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

            {/* Stats & Charts Grid (Inspired by Sneat/Materio: Compact stats + viz) */}
            <AnimatePresence>
                {!loading && Object.values(auditData.uok.summary).some(v => v > 0) && (
                    <MotionBox initial={{ opacity: 0 }} animate={{ opacity: 1 }} mb={8}>
                        <Grid templateColumns={['1fr', 'repeat(3, 1fr)', '1fr 2fr 1fr']} gap={6}>
                            <GridItem>
                                {renderStatCard(
                                    'UoK Shortfalls',
                                    Object.values(auditData.uok.summary).reduce((a, b) => a + b, 0),
                                    totalStudents,
                                    AcademicCapIcon,
                                    'purple'
                                )}
                            </GridItem>
                            <GridItem rowSpan={2}>
                                <Card bg={cardBg} borderRadius="xl" boxShadow="lg">
                                    <CardHeader pb={2}>
                                        <Heading size="sm">UoK Shortfall Distribution</Heading>
                                    </CardHeader>
                                    <CardBody p={4}>
                                        <ResponsiveContainer width="100%" height={200}>
                                            <PieChart>
                                                <Pie data={uokChartData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={60} fill="#8884d8">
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
                            </GridItem>
                            <GridItem>
                                {renderStatCard(
                                    'Sports Shortfalls',
                                    auditData.sports.summary.totalShortfalls,
                                    totalStudents,
                                    TrophyIcon,
                                    'orange'
                                )}
                            </GridItem>
                            <GridItem>
                                {renderStatCard(
                                    'CGPA Risks',
                                    auditData.cgpa.summary.totalShortfalls,
                                    totalStudents,
                                    ExclamationTriangleIcon,
                                    'red'
                                )}
                            </GridItem>
                        </Grid>
                    </MotionBox>
                )}
            </AnimatePresence>

            {/* Dynamic Tables Section (Vertical flow like Materio, with sub-sections for UoK) */}
            <AnimatePresence mode="wait">
                {loading ? (
                    <MotionBox key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} py={20} textAlign="center">
                        <VStack spacing={6}>
                            <Spinner size="xl" color="blue.500" />
                            <Text>Auditing in progress...</Text>
                            <Skeleton height="300px" width="100%" borderRadius="xl" />
                        </VStack>
                    </MotionBox>
                ) : Object.values(auditData.uok.summary).some(v => v > 0) || auditData.sports.summary.totalShortfalls > 0 || auditData.cgpa.summary.totalShortfalls > 0 ? (
                    <MotionBox key="data" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
                        <VStack spacing={8} align="stretch">
                            {/* UoK Section: Sub-tables per category */}
                            <Box>
                                <CardHeader borderBottom="1px solid" borderColor={borderColor}>
                                    <Flex justify="space-between">
                                        <Heading size="lg">UoK Shortfalls</Heading>
                                        <Badge colorScheme="purple" px={3} py={1}>Dynamic View</Badge>
                                    </Flex>
                                </CardHeader>
                                <VStack spacing={4} p={6} align="stretch">
                                    {Object.entries(auditData.uok.details).map(([uokName, students]) => (
                                        <Collapse key={uokName} in={true} animateOpacity>
                                            <Box>
                                                <HStack mb={4} spacing={3}>
                                                    <Box w={3} h={3} bg="purple.400" borderRadius="full" />
                                                    <Text fontSize="lg" fontWeight="bold">{uokName}</Text>
                                                    <Badge ml="auto" colorScheme="purple">{students.length} Flagged</Badge>
                                                </HStack>
                                                <AdvancedTable
                                                    data={students}
                                                    searchState={uokSearch}
                                                    setSearchState={setUokSearch}
                                                    tableId="uok"
                                                />
                                            </Box>
                                        </Collapse>
                                    ))}
                                </VStack>
                            </Box>

                            {/* Sports Section */}
                            <Divider />
                            <Box>
                                <Heading size="lg" mb={4}>Sports Shortfalls</Heading>
                                <AdvancedTable
                                    data={auditData.sports.details}
                                    searchState={sportsSearch}
                                    setSearchState={setSportsSearch}
                                    tableId="sports"
                                />
                            </Box>

                            {/* CGPA Section */}
                            <Divider />
                            <Box>
                                <Heading size="lg" mb={4}>CGPA Shortfalls</Heading>
                                <AdvancedTable
                                    data={auditData.cgpa.details}
                                    searchState={cgpaSearch}
                                    setSearchState={setCgpaSearch}
                                    tableId="cgpa"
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
        </Box>
    );
};

export default AuditingConsole;