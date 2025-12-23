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
    Heading,
    Divider,
    Spinner,
    Tooltip,
    Progress,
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
    ChartBarIcon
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
        uok: { totalShortfalls: 0, byCategory: {}, affectedCategories: 0, details: {} },
        sports: { totalFlagged: 0, requiredPasses: 4, details: [] },
        cgpa: { totalFlagged: 0, minGpa: null, details: [] }
    });

    // Modal States
    const [openUokCategory, setOpenUokCategory] = useState(null);
    const [openSports, setOpenSports] = useState(false);
    const [openCgpa, setOpenCgpa] = useState(false);

    // Search States for Full Modals
    const [uokSearch, setUokSearch] = useState('');
    const [sportsSearch, setSportsSearch] = useState('');
    const [cgpaSearch, setCgpaSearch] = useState('');

    // Theme Colors
    const cardBg = useColorModeValue('white', 'gray.800');
    const pageBg = useColorModeValue('gray.50', 'gray.900');
    const gradientText = useColorModeValue('linear(to-r, blue.600, purple.600)', 'linear(to-r, blue.200, purple.200)');
    const borderColor = useColorModeValue('gray.200', 'gray.700');

    // Computed for Banner
    const yearNumber = useMemo(() => validYears.indexOf(filters.academicYear) + 1, [validYears, filters.academicYear]);
    const isYearCompleted = useMemo(() => {
        if (!filters.academicYear) return false;
        const currentDate = new Date('2025-12-23');
        const currentMonth = currentDate.getMonth() + 1;
        const currentYear = currentDate.getFullYear();
        let currentAcadStartYear = currentYear;
        if (currentMonth < 8) currentAcadStartYear = currentYear - 1;
        const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;
        return filters.academicYear < currentAcadYearStr;
    }, [filters.academicYear]);
    const auditMode = useMemo(() => {
        if (isYearCompleted) return 'Global';
        return filters.period ? 'Period-Specific' : 'Year In-Progress';
    }, [isYearCompleted, filters.period]);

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
            uok: { totalShortfalls: 0, byCategory: {}, affectedCategories: 0, details: {} },
            sports: { totalFlagged: 0, requiredPasses: 4, details: [] },
            cgpa: { totalFlagged: 0, minGpa: null, details: [] }
        });
        setOpenUokCategory(null);
        setOpenSports(false);
        setOpenCgpa(false);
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

            const affectedUokCategories = Object.keys(uokRes.stats.byCategory).filter(k => uokRes.stats.byCategory[k] > 0).length;
            const cgpaMin = cgpaRes.data.length > 0 ? Math.min(...cgpaRes.data.map(d => parseFloat(d.cumulative_gpa || 0))) : null;

            setAuditData({
                uok: {
                    ...uokRes.stats,
                    affectedCategories,
                    details: uokDetails
                },
                sports: {
                    totalFlagged: sportsRes.stats.totalShortfalls || 0,
                    requiredPasses: 4,
                    details: sportsRes.data || []
                },
                cgpa: {
                    totalFlagged: cgpaRes.stats.totalShortfalls || 0,
                    minGpa: cgpaMin,
                    details: cgpaRes.data || []
                }
            });

        } catch (error) {
            console.error('Audit failed', error);
        } finally {
            setLoading(false);
        }
    };

    // Render Summary Cards (Signals)
    const renderSummaryCard = (title, flagged, secondary, icon, colorScheme, onClick) => (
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
            cursor="pointer"
            _hover={{ boxShadow: '2xl', transform: 'translateY(-2px)' }}
            onClick={onClick}
        >
            <CardBody py={6}>
                <Flex align="center" mb={3}>
                    <Icon as={icon} boxSize={5} color={`${colorScheme}.500`} mr={3} />
                    <Text fontSize="lg" fontWeight="bold" color={`${colorScheme}.700`}>{title}</Text>
                </Flex>
                <VStack align="start" spacing={2}>
                    <HStack>
                        <Text color="red.500" fontSize="3xl" fontWeight="extrabold">{flagged}</Text>
                        <Text fontSize="lg" color="gray.600">students flagged</Text>
                    </HStack>
                    <Text fontSize="sm" color="gray.500" fontStyle="italic">{secondary}</Text>
                </VStack>
            </CardBody>
        </MotionCard>
    );

    // Advanced Table Component
    const AdvancedTable = ({ data, tableId, previewMode = false, onViewAll = () => { }, searchState, setSearchState, emptyMsg = 'No shortfalls flagged. All requirements met!' }) => {
        const columnHelper = createColumnHelper();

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
            initialState: { pagination: { pageSize: previewMode ? 5 : 10 } }
        });

        const hasMore = previewMode && data.length > 5;

        return (
            <Card bg={cardBg} borderRadius="xl" overflow="hidden">
                <CardHeader pb={2}>
                    {previewMode ? (
                        <Heading size="sm">Preview: {data.length} Flagged Students</Heading>
                    ) : (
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
                    )}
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
                            {!previewMode ? (
                                <HStack justify="center" p={4} borderTop="1px solid" borderColor={borderColor}>
                                    <Button size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
                                        Previous
                                    </Button>
                                    <Text>Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}</Text>
                                    <Button size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
                                        Next
                                    </Button>
                                </HStack>
                            ) : hasMore ? (
                                <Flex justify="flex-end" p={4}>
                                    <Button size="sm" onClick={onViewAll} colorScheme="blue">
                                        View Full Details ({data.length})
                                    </Button>
                                </Flex>
                            ) : null}
                        </>
                    )}
                </CardBody>
            </Card>
        );
    };

    // UoK Detail Modal
    const UokDetailModal = ({ isOpen, onClose, category, data: categoryData, searchState, setSearchState }) => {
        if (!category || !categoryData) return null;
        return (
            <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside">
                <ModalOverlay />
                <ModalContent>
                    <ModalHeader>{category} - Full Details</ModalHeader>
                    <ModalCloseButton />
                    <ModalBody pb={6}>
                        <AdvancedTable
                            data={categoryData}
                            tableId="uok"
                            previewMode={false}
                            searchState={searchState}
                            setSearchState={setSearchState}
                        />
                    </ModalBody>
                </ModalContent>
            </Modal>
        );
    };

    // Sports Detail Modal
    const SportsDetailModal = ({ isOpen, onClose, data, searchState, setSearchState }) => (
        <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside">
            <ModalOverlay />
            <ModalContent>
                <ModalHeader>Sports Shortfalls - Full Details</ModalHeader>
                <ModalCloseButton />
                <ModalBody pb={6}>
                    <AdvancedTable
                        data={data}
                        tableId="sports"
                        previewMode={false}
                        searchState={searchState}
                        setSearchState={setSearchState}
                    />
                </ModalBody>
            </ModalContent>
        </Modal>
    );

    // CGPA Detail Modal
    const CgpaDetailModal = ({ isOpen, onClose, data, searchState, setSearchState }) => (
        <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside">
            <ModalOverlay />
            <ModalContent>
                <ModalHeader>CGPA Shortfalls - Full Details</ModalHeader>
                <ModalCloseButton />
                <ModalBody pb={6}>
                    <AdvancedTable
                        data={data}
                        tableId="cgpa"
                        previewMode={false}
                        searchState={searchState}
                        setSearchState={setSearchState}
                    />
                </ModalBody>
            </ModalContent>
        </Modal>
    );

    // Main Render
    const totalFlagged = (auditData.uok.totalShortfalls || 0) + (auditData.sports.totalFlagged || 0) + (auditData.cgpa.totalFlagged || 0);

    return (
        <Box minH="100vh" bg={pageBg} p={[4, 6, 8]}>
            {/* Header & Filters */}
            <MotionBox initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} mb={6}>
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

            {/* Audit Context Banner */}
            {filters.batch && filters.academicYear && (
                <MotionBox
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    position="sticky"
                    top="20px"
                    zIndex={10}
                    bg={cardBg}
                    py={3}
                    shadow="sm"
                    mb={6}
                >
                    <Flex justify="space-between" align="center" wrap="wrap" gap={4}>
                        <Text fontWeight="bold" color="gray.700" fontSize="sm">Audit Scope:</Text>
                        <HStack spacing={6} flexWrap="wrap">
                            <Text fontSize="sm" color="gray.600">Year {yearNumber} ({isYearCompleted ? 'Completed' : 'In Progress'})</Text>
                            <Text fontSize="sm" color="gray.600">Batch: {filters.batch}</Text>
                            <Text fontSize="sm" color="gray.600">Academic Year: {filters.academicYear}</Text>
                            <Text fontSize="sm" color="gray.600">Audit Mode: {auditMode}</Text>
                        </HStack>
                    </Flex>
                </MotionBox>
            )}

            {/* Summary Cards (Signals) */}
            <AnimatePresence>
                {!loading && totalFlagged > 0 && (
                    <MotionBox initial={{ opacity: 0 }} animate={{ opacity: 1 }} mb={8}>
                        <Grid templateColumns={['1fr', 'repeat(3, 1fr)']} gap={6}>
                            <GridItem>
                                {renderSummaryCard(
                                    'UoK Audit',
                                    auditData.uok.totalShortfalls || 0,
                                    `${auditData.uok.affectedCategories || 0} categories affected`,
                                    AcademicCapIcon,
                                    'purple',
                                    () => {
                                        const cats = Object.keys(auditData.uok.details);
                                        if (cats.length > 0) setOpenUokCategory(cats[0]);
                                    }
                                )}
                            </GridItem>
                            <GridItem>
                                {renderSummaryCard(
                                    'Sports Audit',
                                    auditData.sports.totalFlagged || 0,
                                    `Required: ${auditData.sports.requiredPasses || 4} Passes (Year 1)`,
                                    TrophyIcon,
                                    'orange',
                                    () => setOpenSports(true)
                                )}
                            </GridItem>
                            <GridItem>
                                {renderSummaryCard(
                                    'CGPA Audit',
                                    auditData.cgpa.totalFlagged || 0,
                                    `Lowest: ${auditData.cgpa.minGpa ? auditData.cgpa.minGpa.toFixed(2) : 'N/A'}`,
                                    ExclamationTriangleIcon,
                                    'red',
                                    () => setOpenCgpa(true)
                                )}
                            </GridItem>
                        </Grid>
                    </MotionBox>
                )}
            </AnimatePresence>

            {/* Preview Sections (Scope & Evidence Teasers) */}
            <AnimatePresence mode="wait">
                {loading ? (
                    <MotionBox key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} py={20} textAlign="center">
                        <VStack spacing={6}>
                            <Spinner size="xl" color="blue.500" />
                            <Text>Auditing in progress...</Text>
                            <Skeleton height="300px" width="100%" borderRadius="xl" />
                        </VStack>
                    </MotionBox>
                ) : totalFlagged > 0 ? (
                    <MotionBox key="data" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
                        <VStack spacing={8} align="stretch">
                            {auditData.uok.totalShortfalls > 0 && (
                                <Card bg={cardBg} borderRadius="xl" overflow="hidden">
                                    <CardHeader>
                                        <Flex justify="space-between">
                                            <Heading size="lg">UoK Shortfalls</Heading>
                                            <Badge colorScheme="purple" px={3} py={1}>Preview View</Badge>
                                        </Flex>
                                    </CardHeader>
                                    <CardBody>
                                        <VStack spacing={6} align="stretch">
                                            {Object.entries(auditData.uok.details)
                                                .filter(([, students]) => students.length > 0)
                                                .map(([uokName, students]) => (
                                                    <Box key={uokName}>
                                                        <HStack mb={4} spacing={3}>
                                                            <Box w={3} h={3} bg="purple.400" borderRadius="full" />
                                                            <Text fontSize="lg" fontWeight="bold">{uokName}</Text>
                                                            <Badge ml="auto" colorScheme="purple">{students.length} Flagged</Badge>
                                                        </HStack>
                                                        <AdvancedTable
                                                            data={students}
                                                            tableId="uok"
                                                            previewMode={true}
                                                            onViewAll={() => setOpenUokCategory(uokName)}
                                                        />
                                                    </Box>
                                                ))}
                                        </VStack>
                                    </CardBody>
                                </Card>
                            )}
                            {auditData.sports.totalFlagged > 0 && (
                                <>
                                    <Divider />
                                    <Box>
                                        <Heading size="lg" mb={4}>Sports Shortfalls</Heading>
                                        <AdvancedTable
                                            data={auditData.sports.details}
                                            tableId="sports"
                                            previewMode={true}
                                            onViewAll={() => setOpenSports(true)}
                                        />
                                    </Box>
                                </>
                            )}
                            {auditData.cgpa.totalFlagged > 0 && (
                                <>
                                    <Divider />
                                    <Box>
                                        <Heading size="lg" mb={4}>CGPA Shortfalls</Heading>
                                        <AdvancedTable
                                            data={auditData.cgpa.details}
                                            tableId="cgpa"
                                            previewMode={true}
                                            onViewAll={() => setOpenCgpa(true)}
                                        />
                                    </Box>
                                </>
                            )}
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

            {/* Modals */}
            <UokDetailModal
                isOpen={!!openUokCategory}
                onClose={() => setOpenUokCategory(null)}
                category={openUokCategory}
                data={auditData.uok.details[openUokCategory] || []}
                searchState={uokSearch}
                setSearchState={setUokSearch}
            />
            <SportsDetailModal
                isOpen={openSports}
                onClose={() => setOpenSports(false)}
                data={auditData.sports.details}
                searchState={sportsSearch}
                setSearchState={setSportsSearch}
            />
            <CgpaDetailModal
                isOpen={openCgpa}
                onClose={() => setOpenCgpa(false)}
                data={auditData.cgpa.details}
                searchState={cgpaSearch}
                setSearchState={setCgpaSearch}
            />
        </Box>
    );
};

export default AuditingConsole;