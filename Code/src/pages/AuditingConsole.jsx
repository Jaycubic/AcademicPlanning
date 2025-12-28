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
    ChevronDownIcon,
    CheckCircleIcon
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
        cgpa: { summary: { totalShortfalls: 0 }, details: [], lowestGpa: null },
        specialization: { summary: { major: 0, minor: 0 }, details: { major: [], minor: [] } },
        experiential: { summary: { totalShortfalls: 0 }, details: [] },
        foundation: { summary: { totalShortfalls: 0 }, details: [] }
    });

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalContent, setModalContent] = useState({ type: '', data: null, title: '', subType: null });

    // Section Refs for Scroll
    const sections = useRef({
        uok: { current: null },
        sports: { current: null },
        cgpa: { current: null },
        specialization: { current: null },
        experiential: { current: null },
        foundation: { current: null }
    });

    // Per-Table Search States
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
    const hasAuditData =
        Object.keys(auditData.uok.summary).length > 0 ||
        auditData.sports.summary.totalShortfalls > 0 ||
        auditData.cgpa.summary.totalShortfalls > 0 ||
        (auditData.specialization.summary.major + auditData.specialization.summary.minor) > 0 ||
        auditData.experiential.summary.totalShortfalls > 0 ||
        auditData.foundation.summary.totalShortfalls > 0;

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
            cgpa: { summary: { totalShortfalls: 0 }, details: [], lowestGpa: null },
            specialization: { summary: { major: 0, minor: 0 }, details: { major: [], minor: [] } },
            experiential: { summary: { totalShortfalls: 0 }, details: [] },
            foundation: { summary: { totalShortfalls: 0 }, details: [] }
        });
    };

    const handleRunAudit = async () => {
        if (!filters.batch || !filters.academicYear) return;
        setLoading(true);

        try {
            const { batch, academicYear, period } = filters;

            // Trigger ALL audits concurrently
            // Note: Specialization requires 'semester' which depends on period logic.
            // If period is 'Year-X', we might need to handle it.
            // But usually Audit is run for a specific context.
            // For Piece 4 (Spec), it uses 'semester'. 
            // Our 'period' filter (e.g. 'Sem 3') maps to semester.
            // If period is 'Term-1' (Year 1), Specialization logic handles it (returns 0/no-op).

            // Trigger
            await Promise.all([
                auditingService.runUokAudit(batch, academicYear, period),
                auditingService.runSportsAudit(batch, academicYear, period),
                auditingService.runCgpaAudit(batch, academicYear, period),
                auditingService.triggerSpecializationAudit(batch, academicYear, period), // Period acts as semester
                auditingService.triggerExperientialAudit(batch, academicYear), // Year-based
                auditingService.triggerFoundationAudit(batch, academicYear, period)
            ]);

            // Fetch Results
            const [uokRes, sportsRes, cgpaRes, specMajorRes, specMinorRes, expRes, fndRes] = await Promise.all([
                auditingService.fetchUokResults(batch, academicYear),
                auditingService.fetchSportsResults(batch, academicYear, period),
                auditingService.fetchCgpaResults(batch, academicYear, period),
                // Specialization has generic getAuditData but expects type
                // We'll fetch full lists (limit=1000 or logic to get stats?)
                // Actually the 'stats' endpoint in getAuditData returns counts.
                // We might just fetch first page + stats?
                auditingService.getSpecializationAuditData('major', batch, academicYear, period),
                auditingService.getSpecializationAuditData('minor', batch, academicYear, period),
                auditingService.getExperientialAuditData(batch, academicYear),
                auditingService.getFoundationAuditData(batch, academicYear, period)
            ]);

            // Process UoK
            const uokDetails = {};
            uokRes.data.forEach(item => {
                if (!uokDetails[item.uok_name]) uokDetails[item.uok_name] = [];
                uokDetails[item.uok_name].push(item);
            });
            const affectedCategories = Object.keys(uokRes.stats.byCategory || {}).filter(k => (uokRes.stats.byCategory[k] || 0) > 0).length;

            // Lowest GPA
            const lowestGpa = cgpaRes.data.length > 0
                ? Math.min(...cgpaRes.data.map(d => parseFloat(d.cumulative_gpa)).filter(g => !isNaN(g)))
                : null;

            setAuditData({
                uok: { summary: uokRes.stats.byCategory || {}, details: uokDetails, affectedCategories },
                sports: { summary: { totalShortfalls: sportsRes.stats.totalShortfalls || 0 }, details: sportsRes.data || [] },
                cgpa: { summary: { totalShortfalls: cgpaRes.stats.totalShortfalls || 0 }, details: cgpaRes.data || [], lowestGpa },
                specialization: {
                    summary: { major: specMajorRes.stats.majorCount || 0, minor: specMinorRes.stats.minorCount || 0 },
                    details: { major: specMajorRes.data || [], minor: specMinorRes.data || [] }
                },
                experiential: { summary: { totalShortfalls: expRes.stats.totalShortfalls || 0 }, details: expRes.data || [] },
                foundation: { summary: { totalShortfalls: fndRes.stats.totalShortfalls || 0 }, details: fndRes.data || [] }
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
        // Reset others...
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
            borderColor={flagged > 0 ? `${color}.500` : "green.500"}
            overflow="hidden"
            _hover={{ boxShadow: 'xl', transform: 'translateY(-2px)' }}
        >
            <CardBody py={6}>
                <Flex justify="space-between" align="center">
                    <VStack align="start" spacing={2}>
                        <Heading size="sm" color="gray.700">{title}</Heading>
                        <HStack spacing={3} align="center">
                            {flagged > 0 ? (
                                <Icon as={ExclamationTriangleIcon} boxSize={8} color={`${color}.500`} />
                            ) : (
                                <Icon as={ClipboardDocumentCheckIcon} boxSize={8} color="green.500" />
                            )}
                            <Text fontSize="4xl" fontWeight="extrabold" color={flagged > 0 ? `${color}.600` : "green.600"}>{flagged}</Text>
                        </HStack>
                        <Text fontSize="sm" color="gray.600" fontWeight="medium" whiteSpace="pre-line">{subMetric}</Text>
                    </VStack>
                    <Box p={4} bg={flagged > 0 ? `${color}.50` : "green.50"} borderRadius="full" color={flagged > 0 ? `${color}.500` : "green.500"}>
                        <Icon as={icon} boxSize={8} />
                    </Box>
                </Flex>
            </CardBody>
        </MotionCard>
    );

    // Compact Preview Table (Name & Reason Only, Colored Headers)
    const CompactTable = ({ data, colorScheme, title, onViewMore }) => {
        const previewData = data.slice(0, 5);

        // Define columns based on strict "Name & Reason" request
        // We combine Name/ID slightly for context without extra columns
        const columns = [
            {
                header: 'Student',
                render: (row) => (
                    <Box>
                        <Text fontWeight="bold" fontSize="sm">{row.student_name}</Text>
                        <Text fontSize="xs" color="gray.500">{row.student_id}</Text>
                    </Box>
                )
            },
            {
                header: 'Detail',
                render: (row) => {
                    let detail;
                    if (colorScheme === 'orange') detail = row.shortfall_details || `${row.count_passed || 0} Passes`; // Sports
                    else if (colorScheme === 'red') detail = `GPA: ${row.cumulative_gpa || 'N/A'}`; // CGPA
                    else detail = row.count_met ? `${row.count_met} Courses Passed` : 'Shortfall Detected'; // UoK

                    const badgeColor = 'orange'; // Force Amber/Red logic as requested by user

                    return (
                        <Badge variant="subtle" colorScheme={badgeColor} fontSize="xs" px={2} py={1} borderRadius="md">
                            {detail}
                        </Badge>
                    );
                }
            }
        ];

        if (data.length === 0) return null; // Do not show at all if 0 data

        return (
            <Card bg={cardBg} borderRadius="xl" overflow="hidden" borderTop="4px solid" borderColor={`${colorScheme}.500`} shadow="sm">
                <CardHeader pb={2} pt={3}>
                    <Flex justify="space-between" align="center">
                        <Heading size="xs" textTransform="uppercase" color="gray.500">{title}</Heading>
                        <Badge colorScheme={colorScheme} variant="solid" borderRadius="full" px={2}>{data.length}</Badge>
                    </Flex>
                </CardHeader>
                <CardBody p={0}>
                    <Box overflowX="auto">
                        <Table variant="simple" size="sm">
                            <Thead bg={`${colorScheme}.50`}>
                                <Tr>
                                    {columns.map((col, idx) => (
                                        <Th key={idx} color={`${colorScheme}.700`} py={3}>{col.header}</Th>
                                    ))}
                                </Tr>
                            </Thead>
                            <Tbody>
                                {previewData.map((row, idx) => (
                                    <Tr key={idx} _hover={{ bg: useColorModeValue('gray.50', 'gray.700') }}>
                                        {columns.map((col, cIdx) => (
                                            <Td key={cIdx} py={2}>
                                                {col.render(row)}
                                            </Td>
                                        ))}
                                    </Tr>
                                ))}
                            </Tbody>
                        </Table>
                    </Box>
                    {data.length > 5 && (
                        <Button
                            w="full"
                            size="xs"
                            variant="ghost"
                            colorScheme={colorScheme}
                            borderRadius="0"
                            onClick={onViewMore}
                            rightIcon={<ChevronDownIcon style={{ width: '12px' }} />}
                            py={2}
                        >
                            View All ({data.length})
                        </Button>
                    )}
                </CardBody>
            </Card>
        );
    };

    // Full Advanced Table (for modals)
    const AdvancedTable = ({ data, searchState, setSearchState, tableId, colorScheme = 'gray' }) => {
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
                    cell: info => <Badge variant="outline" colorScheme="gray">{info.getValue()}</Badge>
                }),
                columnHelper.accessor('batch', { header: 'Batch' }),
                columnHelper.accessor(row => row.period || row.academic_year, {
                    header: 'Period',
                    cell: info => <Badge colorScheme="purple">{info.getValue()}</Badge>
                }),

                columnHelper.display({
                    id: 'details',
                    header: 'Details',
                    cell: info => {
                        // Logic to get the detail value based on row content
                        const row = info.row.original;
                        let detailValue = '';
                        if (tableId === 'sports') detailValue = row.shortfall_details || `${row.count_passed || 0} Passes`;
                        else if (tableId === 'cgpa') detailValue = `GPA: ${row.cumulative_gpa || 'N/A'}`;
                        else if (tableId === 'specialization') detailValue = `Missing: ${(row.missing_courses || []).length}, Failed: ${(row.failed_courses || []).length}`;
                        else if (tableId === 'experiential') detailValue = `Missing Pgms: ${(row.missing_programs || []).length}`;
                        else if (tableId === 'foundation') detailValue = `Missing: ${(row.missing_courses || []).length}`;
                        else detailValue = row.count_met ? `${row.count_met} Courses Passed` : 'Shortfall Detected';

                        const badgeColor = 'orange'; // Keep consistent Amber/Red badges inside table too
                        return (
                            <Badge variant="subtle" colorScheme={badgeColor} fontSize="xs" px={2} py={1} borderRadius="md">
                                {detailValue}
                            </Badge>
                        );
                    }
                }),
                columnHelper.display({
                    id: 'actions',
                    header: 'Actions',
                    cell: () => (
                        <Box as="button" title="Resolve" display="flex" justifyContent="center" width="100%">
                            <Icon as={CheckCircleIcon} boxSize={5} color="green.500" cursor="pointer" _hover={{ color: 'green.600' }} />
                        </Box>
                    )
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
            initialState: { pagination: { pageSize: 6 } }
        });

        return (
            <Box>
                <Flex justify="space-between" align="center" mb={4}>
                    <InputGroup size="sm" maxW="300px">
                        <InputLeftElement pointerEvents="none">
                            <MagnifyingGlassIcon style={{ width: '16px' }} color="gray.400" />
                        </InputLeftElement>
                        <Input
                            placeholder="Search in results..."
                            value={searchState ?? ''}
                            onChange={e => setSearchState(e.target.value)}
                            borderRadius="full"
                            borderColor={`${colorScheme}.200`}
                            _focus={{ borderColor: `${colorScheme}.500`, boxShadow: 'none' }}
                        />
                    </InputGroup>
                </Flex>

                <Box overflowX="auto" mb={4} borderRadius="lg" border="1px solid" borderColor={`${colorScheme}.100`} maxH="60vh" overflowY="auto">
                    <table style={{ width: '100%', borderCollapse: 'collapse', position: 'relative' }}>
                        <thead>
                            {table.getHeaderGroups().map(headerGroup => (
                                <tr key={headerGroup.id} style={{ backgroundColor: useColorModeValue('#f7fafc', '#1a202c') }}>
                                    {headerGroup.headers.map(header => (
                                        <th
                                            key={header.id}
                                            style={{
                                                padding: '12px',
                                                textAlign: header.id === 'actions' ? 'center' : 'left',
                                                fontWeight: 'bold',
                                                color: 'var(--chakra-colors-gray-600)',
                                                borderBottom: '2px solid var(--chakra-colors-gray-200)',
                                                backgroundColor: `var(--chakra-colors-${colorScheme}-50)`,
                                                position: 'sticky',
                                                top: 0,
                                                zIndex: 10
                                            }}
                                            onClick={header.column.getToggleSortingHandler()}
                                        >
                                            {flexRender(header.column.columnDef.header, header.getContext())}
                                        </th>
                                    ))}
                                </tr>
                            ))}
                        </thead>
                        <tbody>
                            {table.getRowModel().rows.map(row => (
                                <motion.tr
                                    key={row.id}
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    style={{ borderBottom: '1px solid var(--chakra-colors-gray-100)' }}
                                >
                                    {row.getVisibleCells().map(cell => (
                                        <td key={cell.id} style={{ padding: '12px' }}>
                                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                        </td>
                                    ))}
                                </motion.tr>
                            ))}
                        </tbody>
                    </table>
                </Box>
                <HStack justify="space-between" p={2}>
                    <Button
                        size="sm"
                        onClick={() => table.previousPage()}
                        disabled={!table.getCanPreviousPage()}
                        variant="outline"
                    >
                        Previous
                    </Button>
                    <Text fontSize="sm">Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}</Text>
                    <Button
                        size="sm"
                        onClick={() => table.nextPage()}
                        disabled={!table.getCanNextPage()}
                        variant="outline"
                    >
                        Next
                    </Button>
                </HStack>
            </Box>
        );
    };

    // Modal Content Render
    const renderModalContent = () => {
        const { type, data, title, subType } = modalContent;
        if (type === 'uok-sub') {
            return <AdvancedTable data={data} searchState={uokSearch} setSearchState={setUokSearch} tableId="uok" colorScheme="purple" />;
        }
        if (type === 'uok') {
            return (
                <VStack spacing={6} align="stretch" py={2}>
                    {/* ... Chart code can remain ... */}
                    {Object.entries(data).map(([uokName, students]) => (
                        <Box key={uokName} p={4} border="1px solid" borderColor="purple.100" borderRadius="lg" bg="purple.50">
                            <Heading size="md" mb={4} color="purple.700">
                                {uokName} <Badge colorScheme="purple" ml={2}>{students.length}</Badge>
                            </Heading>
                            <AdvancedTable data={students} searchState={uokSearch} setSearchState={setUokSearch} tableId="uok" colorScheme="purple" />
                        </Box>
                    ))}
                </VStack>
            );
        }
        if (type === 'sports') {
            return <Box><AdvancedTable data={data} searchState={sportsSearch} setSearchState={setSportsSearch} tableId="sports" colorScheme="orange" /></Box>;
        }
        if (type === 'cgpa') {
            return <Box><AdvancedTable data={data} searchState={cgpaSearch} setSearchState={setCgpaSearch} tableId="cgpa" colorScheme="red" /></Box>;
        }
        if (type === 'specialization') {
            // We can show tabs or just a table. For logic simplicity, generic table with specific detail renderer
            return <Box><AdvancedTable data={data} searchState="" setSearchState={() => { }} tableId="specialization" colorScheme="purple" /></Box>;
        }
        if (type === 'experiential') {
            return <Box><AdvancedTable data={data} searchState="" setSearchState={() => { }} tableId="experiential" colorScheme="teal" /></Box>;
        }
        if (type === 'foundation') {
            return <Box><AdvancedTable data={data} searchState="" setSearchState={() => { }} tableId="foundation" colorScheme="orange" /></Box>;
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
                        <Grid templateColumns={['1fr', 'repeat(2, 1fr)', 'repeat(3, 1fr)']} gap={6}>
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
                                    subMetric="Lowest: 5.0"
                                    icon={AcademicCapIcon}
                                    color="red"
                                    onScroll={() => sections.cgpa.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                />
                            </GridItem>
                            {/* New Cards */}
                            <GridItem>
                                <SummaryCard
                                    title="Specialization"
                                    flagged={auditData.specialization.summary.major + auditData.specialization.summary.minor}
                                    subMetric={`Major: ${auditData.specialization.summary.major}\nMinor: ${auditData.specialization.summary.minor}`}
                                    icon={AcademicCapIcon} // BadgeCheckIcon not imported, reusing Academic
                                    color="purple" // Reusing purple but maybe darker? Or generic 'purple' is fine
                                    onScroll={() => sections.specialization.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                />
                            </GridItem>
                            <GridItem>
                                <SummaryCard
                                    title="Experiential"
                                    flagged={auditData.experiential.summary.totalShortfalls}
                                    subMetric="Program Completion"
                                    icon={ChartBarIcon} // LightningBolt not imported
                                    color="teal"
                                    onScroll={() => sections.experiential.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                />
                            </GridItem>
                            <GridItem>
                                <SummaryCard
                                    title="Foundation Core"
                                    flagged={auditData.foundation.summary.totalShortfalls}
                                    subMetric="Core Courses"
                                    icon={ClipboardDocumentCheckIcon} // LibraryIcon not imported
                                    color="orange" // Amber/Deep Orange
                                    onScroll={() => sections.foundation.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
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
                        <Grid templateColumns={['1fr', '1fr 1fr', 'repeat(3, 1fr)']} gap={6} alignItems="start">
                            {/* UoK Section (Map each detailed category as its own card) */}
                            {Object.entries(auditData.uok.details).map(([uokName, students]) => students.length > 0 && (
                                <Box key={uokName} ref={sections.uok}>
                                    <CompactTable
                                        data={students}
                                        tableId="uok"
                                        title={uokName}
                                        colorScheme="purple"
                                        onViewMore={() => openModal('uok-sub', students, `${uokName} Details`, 'uok')}
                                    />
                                </Box>
                            ))}

                            {/* Sports Section */}
                            {auditData.sports.details.length > 0 && (
                                <Box ref={sections.sports}>
                                    <CompactTable
                                        data={auditData.sports.details}
                                        tableId="sports"
                                        title="Sports Shortfalls"
                                        colorScheme="orange"
                                        onViewMore={() => openModal('sports', auditData.sports.details, 'Sports Audit Details')}
                                    />
                                </Box>
                            )}

                            {/* CGPA Section */}
                            {auditData.cgpa.details.length > 0 && (
                                <Box ref={sections.cgpa}>
                                    <CompactTable
                                        data={auditData.cgpa.details}
                                        tableId="cgpa"
                                        title="CGPA At-Risk"
                                        colorScheme="red"
                                        onViewMore={() => openModal('cgpa', auditData.cgpa.details, 'CGPA Audit Details')}
                                    />
                                </Box>
                            )}
                        </Grid>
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
            <Modal isOpen={isModalOpen} onClose={closeModal} size="4xl" scrollBehavior="inside" isCentered>
                <ModalOverlay />
                <ModalContent maxH="90vh">
                    <ModalHeader>{modalContent.title}</ModalHeader>
                    <ModalCloseButton />
                    <ModalBody p={6} pb={8}>{renderModalContent()}</ModalBody>
                </ModalContent>
            </Modal>
        </Box>
    );
};

export default AuditingConsole;