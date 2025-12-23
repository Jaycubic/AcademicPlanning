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
    ModalCloseButton,
    useDisclosure,
    Container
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
    ArrowsPointingOutIcon
} from '@heroicons/react/24/outline';

const MotionBox = motion(Box);
const MotionCard = motion(Card);

const COLORS = ['#8884d8', '#82ca9d', '#ffc658', '#ff7300', '#a4de6c'];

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

    // Modal State for Drill-down
    const { isOpen, onOpen, onClose } = useDisclosure();
    const [modalConfig, setModalConfig] = useState({ title: '', data: [], tableId: '' });

    // Theme Colors
    const cardBg = useColorModeValue('white', 'gray.800');
    const pageBg = useColorModeValue('gray.50', 'gray.900');
    const borderColor = useColorModeValue('gray.200', 'gray.700');
    const bannerBg = useColorModeValue('white', 'gray.800');

    // --- Effects (Data Loading) ---

    useEffect(() => { loadBatches(); }, []);

    useEffect(() => {
        if (filters.batch) { loadYears(); } else { resetCascade(); }
    }, [filters.batch]);

    useEffect(() => {
        if (filters.batch && filters.academicYear) {
            loadPeriods();
        } else {
            setPeriods([]);
            setFilters(prev => ({ ...prev, period: '' }));
        }
    }, [filters.academicYear]);

    // --- Handlers ---
    const loadBatches = async () => {
        try {
            const data = await auditingService.getUniqueBatches();
            setBatches(data);
        } catch (e) { console.error(e); }
    };

    const loadYears = async () => {
        try {
            const data = await auditingService.getValidAcademicYears(filters.batch);
            setValidYears(data);
            if (data.length > 0 && !filters.academicYear) {
                setFilters(prev => ({ ...prev, academicYear: data[0], period: '' }));
            }
        } catch (e) { console.error(e); }
    };

    const loadPeriods = async () => {
        try {
            const data = await auditingService.getValidPeriods(filters.batch, filters.academicYear);
            setPeriods(data);
            if (data.length > 0 && !filters.period) {
                setFilters(prev => ({ ...prev, period: data[0] }));
            }
        } catch (e) { console.error(e); }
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

            setAuditData({
                uok: { summary: uokRes.stats.byCategory || {}, details: uokDetails },
                sports: { summary: { totalShortfalls: sportsRes.stats.totalShortfalls || 0 }, details: sportsRes.data || [] },
                cgpa: { summary: { totalShortfalls: cgpaRes.stats.totalShortfalls || 0 }, details: cgpaRes.data || [] }
            });
        } catch (error) {
            console.error('Audit failed', error);
        } finally {
            setLoading(false);
        }
    };

    const openModal = (title, data, tableId) => {
        setModalConfig({ title, data, tableId });
        onOpen();
    };

    // --- Sub-Components ---

    // 1. Sticky Context Banner
    const ContextBanner = () => (
        <Box
            position="sticky"
            top="0"
            zIndex="20"
            bg={bannerBg}
            borderBottom="1px solid"
            borderColor={borderColor}
            px={[4, 8]}
            py={3}
            shadow="sm"
            mb={6}
        >
            <Flex justify="space-between" align="center" wrap="wrap" gap={4}>
                <HStack spacing={4} divider={<Divider orientation="vertical" h="20px" />}>
                    <Box>
                        <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">Audit Scope</Text>
                        <Text fontWeight="bold" fontSize="sm">{filters.period || 'Full Year (Global)'}</Text>
                    </Box>
                    <Box>
                        <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">Batch</Text>
                        <Text fontWeight="bold" fontSize="sm">{filters.batch || 'Select Batch'}</Text>
                    </Box>
                    <Box>
                        <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">Academic Year</Text>
                        <Text fontWeight="bold" fontSize="sm">{filters.academicYear || '-'}</Text>
                    </Box>
                </HStack>
                {/* Controls */}
                <HStack spacing={2}>
                    <Select
                        size="sm"
                        borderRadius="md"
                        placeholder="Batch"
                        value={filters.batch}
                        onChange={e => setFilters(prev => ({ ...prev, batch: e.target.value }))}
                        w="120px"
                    >
                        {batches.map(b => <option key={b} value={b}>{b}</option>)}
                    </Select>
                    <Select
                        size="sm"
                        borderRadius="md"
                        placeholder="Year"
                        value={filters.academicYear}
                        onChange={e => setFilters(prev => ({ ...prev, academicYear: e.target.value }))}
                        w="120px"
                    >
                        {validYears.map(y => <option key={y} value={y}>{y}</option>)}
                    </Select>
                    <Button
                        size="sm"
                        colorScheme="blue"
                        leftIcon={<PlayIcon style={{ width: 14 }} />}
                        onClick={handleRunAudit}
                        isLoading={loading}
                        isDisabled={!filters.batch || !filters.academicYear}
                    >
                        Run Audit
                    </Button>
                </HStack>
            </Flex>
        </Box>
    );

    // 2. Advanced Table (with Preview support)
    const AdvancedTable = ({ data, tableId, limit, title }) => {
        const [localSearch, setLocalSearch] = useState('');
        const columnHelper = createColumnHelper();

        const columns = useMemo(() => {
            if (!data || data.length === 0) return [];
            return [
                columnHelper.accessor('student_name', {
                    header: 'Student Name',
                    cell: info => <Text fontWeight="bold" fontSize="sm">{info.getValue()}</Text>
                }),
                // Only show ID in full view or if space permits
                ...(limit ? [] : [columnHelper.accessor('student_id', {
                    header: 'ID',
                    cell: info => <Text fontSize="xs" color="gray.500">{info.getValue()}</Text>
                })]),
                columnHelper.accessor(row => {
                    if (tableId === 'sports') return row.shortfall_details || `${row.count_passed || 0} Passes`;
                    if (tableId === 'cgpa') return `GPA: ${row.cumulative_gpa}`;
                    return row.count_met ? `${row.count_met} Passed` : 'Shortfall';
                }, {
                    header: 'Issue / Details',
                    cell: info => <Badge variant="subtle" colorScheme={tableId === 'cgpa' ? 'red' : 'orange'}>{info.getValue()}</Badge>
                })
            ];
        }, [data, tableId, limit]);

        const table = useReactTable({
            data: limit ? data.slice(0, limit) : data,
            columns,
            getCoreRowModel: getCoreRowModel(),
            getFilteredRowModel: getFilteredRowModel(),
            getPaginationRowModel: limit ? undefined : getPaginationRowModel(),
            state: { globalFilter: localSearch },
            onGlobalFilterChange: setLocalSearch,
        });

        if (data.length === 0) {
            return (
                <Flex direction="column" align="center" py={6} color="gray.400">
                    <ClipboardDocumentCheckIcon style={{ width: 24 }} />
                    <Text fontSize="sm">No issues found.</Text>
                </Flex>
            );
        }

        return (
            <Box>
                {!limit && (
                    <InputGroup size="sm" mb={3}>
                        <InputLeftElement><MagnifyingGlassIcon style={{ width: 14 }} /></InputLeftElement>
                        <Input placeholder="Search records..." value={localSearch} onChange={e => setLocalSearch(e.target.value)} borderRadius="full" />
                    </InputGroup>
                )}
                <Box overflowX="auto">
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <tbody>
                            {table.getRowModel().rows.map(row => (
                                <tr key={row.id} style={{ borderBottom: `1px solid ${useColorModeValue('#f0f0f0', '#2d3748')}` }}>
                                    {row.getVisibleCells().map(cell => (
                                        <td key={cell.id} style={{ padding: '10px 8px' }}>
                                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Box>
                {limit && data.length > limit && (
                    <Button
                        size="xs"
                        w="full"
                        mt={2}
                        variant="ghost"
                        colorScheme="blue"
                        onClick={() => openModal(title, data, tableId)}
                    >
                        View All ({data.length})
                    </Button>
                )}
                {!limit && (
                    <Flex justify="space-between" align="center" mt={4}>
                        <Button size="xs" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>Prev</Button>
                        <Text fontSize="xs">Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}</Text>
                        <Button size="xs" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Next</Button>
                    </Flex>
                )}
            </Box>
        );
    };

    // 3. Signal Card
    const SignalCard = ({ title, count, total, subtitle, icon, color, onClick }) => (
        <MotionCard
            whileHover={{ y: -4, boxShadow: "xl" }}
            cursor="pointer"
            onClick={onClick}
            bg={cardBg}
            borderRadius="xl"
            borderLeft="4px solid"
            borderColor={`${color}.500`}
        >
            <CardBody py={4}>
                <Flex justify="space-between" align="start">
                    <VStack align="start" spacing={0}>
                        <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">{title}</Text>
                        <Text fontSize="2xl" fontWeight="900" color={`${color}.600`}>{count}</Text>
                        {count > 0 ? (
                            <Badge colorScheme="red" fontSize="xs" variant="subtle">Action Required</Badge>
                        ) : (
                            <Badge colorScheme="green" fontSize="xs" variant="subtle">All Good</Badge>
                        )}
                        <Text fontSize="xs" color="gray.400" mt={1}>{subtitle}</Text>
                    </VStack>
                    <Box p={2} bg={`${color}.50`} borderRadius="full" color={`${color}.500`}>
                        <Icon as={icon} boxSize={5} />
                    </Box>
                </Flex>
            </CardBody>
        </MotionCard>
    );

    // --- Main Render ---
    const totalUok = Object.values(auditData.uok.summary).reduce((a, b) => a + b, 0);

    return (
        <Box minH="100vh" bg={pageBg}>
            <ContextBanner />

            <Container maxW="container.xl">
                {/* Signals Section */}
                {Object.values(auditData.uok.summary).length > 0 && (
                    <Grid templateColumns={['1fr', 'repeat(2, 1fr)', 'repeat(3, 1fr)']} gap={6} mb={8}>
                        {/* UoK Signal */}
                        <SignalCard
                            title="UoK Audits"
                            count={totalUok}
                            subtitle={`${Object.keys(auditData.uok.summary).length} Categories`}
                            icon={AcademicCapIcon}
                            color="purple"
                            onClick={() => openModal('UoK Shortfalls Details', Object.values(auditData.uok.details).flat(), 'uok')}
                        />
                        {/* Sports Signal */}
                        <SignalCard
                            title="Sports Audit"
                            count={auditData.sports.summary.totalShortfalls}
                            subtitle="Minimum Passes Check"
                            icon={TrophyIcon}
                            color="orange"
                            onClick={() => openModal('Sports Shortfalls Details', auditData.sports.details, 'sports')}
                        />
                        {/* CGPA Signal */}
                        <SignalCard
                            title="CGPA At Risk"
                            count={auditData.cgpa.summary.totalShortfalls}
                            subtitle="Below Threshold"
                            icon={ExclamationTriangleIcon}
                            color="red"
                            onClick={() => openModal('CGPA Shortfalls Details', auditData.cgpa.details, 'cgpa')}
                        />
                    </Grid>
                )}

                {/* Evidence / Preview Section */}
                <AnimatePresence>
                    {/* Loading State */}
                    {loading && (
                        <VStack py={20}>
                            <Spinner size="xl" color="blue.500" />
                            <Text color="gray.500">Scanning records...</Text>
                        </VStack>
                    )}

                    {/* Empty State */}
                    {!loading && totalUok === 0 && auditData.sports.summary.totalShortfalls === 0 && auditData.cgpa.summary.totalShortfalls === 0 && (
                        <Flex direction="column" align="center" justify="center" py={20} color="gray.400">
                            <ChartBarIcon style={{ width: 48 }} />
                            <Text fontSize="lg" mt={4}>System Ready. Run an audit to start.</Text>
                        </Flex>
                    )}

                    {/* Preview Grids */}
                    {!loading && (totalUok > 0 || auditData.sports.summary.totalShortfalls > 0) && (
                        <Grid templateColumns={['1fr', '1fr 1fr', 'repeat(3, 1fr)']} gap={6} alignItems="start">
                            {/* UoK Previews (Dynamic Categories) */}
                            {Object.entries(auditData.uok.details).map(([catName, records]) => records.length > 0 && (
                                <Card key={catName} borderRadius="xl" shadow="sm">
                                    <CardHeader pb={0}>
                                        <HStack justify="space-between">
                                            <Heading size="xs" textTransform="uppercase" color="gray.500">{catName}</Heading>
                                            <Badge>{records.length}</Badge>
                                        </HStack>
                                    </CardHeader>
                                    <CardBody>
                                        <AdvancedTable data={records} limit={5} title={catName} tableId="uok" />
                                    </CardBody>
                                </Card>
                            ))}

                            {/* Sports Preview */}
                            {auditData.sports.details.length > 0 && (
                                <Card borderRadius="xl" shadow="sm">
                                    <CardHeader pb={0}>
                                        <Heading size="xs" textTransform="uppercase" color="gray.500">Sports & Wellness</Heading>
                                    </CardHeader>
                                    <CardBody>
                                        <AdvancedTable data={auditData.sports.details} limit={5} title="Sports Shortfalls" tableId="sports" />
                                    </CardBody>
                                </Card>
                            )}
                            {/* CGPA Preview */}
                            {auditData.cgpa.details.length > 0 && (
                                <Card borderRadius="xl" shadow="sm">
                                    <CardHeader pb={0}>
                                        <Heading size="xs" textTransform="uppercase" color="gray.500">CGPA Alerts</Heading>
                                    </CardHeader>
                                    <CardBody>
                                        <AdvancedTable data={auditData.cgpa.details} limit={5} title="CGPA Risks" tableId="cgpa" />
                                    </CardBody>
                                </Card>
                            )}
                        </Grid>
                    )}
                </AnimatePresence>
            </Container>

            {/* Drill-Down Modal */}
            <Modal isOpen={isOpen} onClose={onClose} size="xl" scrollBehavior="inside">
                <ModalOverlay backdropFilter="blur(4px)" />
                <ModalContent borderRadius="xl" maxW="900px">
                    <ModalHeader borderBottom="1px solid" borderColor={borderColor}>
                        {modalConfig.title}
                    </ModalHeader>
                    <ModalCloseButton />
                    <ModalBody py={6}>
                        <AdvancedTable data={modalConfig.data} tableId={modalConfig.tableId} />
                    </ModalBody>
                </ModalContent>
            </Modal>
        </Box>
    );
};

export default AuditingConsole;