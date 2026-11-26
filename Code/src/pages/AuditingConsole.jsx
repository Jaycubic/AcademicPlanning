// src/pages/AuditingConsole.jsx - v1.0.1 - Fixed Toast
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
    ModalCloseButton,
    IconButton,
    useToast,
    Switch,
    FormControl,
    FormLabel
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
    CheckCircleIcon,
    CheckBadgeIcon,
    BoltIcon,
    GlobeAltIcon,
    BuildingLibraryIcon,
    BookOpenIcon,
    ArrowPathIcon,
    ArrowDownTrayIcon,
    DocumentArrowUpIcon
} from '@heroicons/react/24/outline';

const MotionBox = motion(Box);
const MotionCard = motion(Card);

const COLORS = ['#8884d8', '#82ca9d', '#ffc658', '#ff7300', '#a4de6c']; // For pie chart segments

const AuditingConsole = () => {
    const cmv1 = useColorModeValue('gray.50', 'gray.700'); // hoisted: Rules of Hooks
    const cmv2 = useColorModeValue('#f7fafc', '#1a202c'); // hoisted: Rules of Hooks
    const auditToast = useToast();
    console.log('[AuditingConsole] Initialized with auditToast:', !!auditToast);
    const [batches, setBatches] = useState([]);
    const [validYears, setValidYears] = useState([]);
    const [periods, setPeriods] = useState([]);

    const [filters, setFilters] = useState({
        batch: '',
        academicYear: '',
        period: '',
        cohort: ''   // 'year3' | 'year4' | '' — only relevant for mixed batches
    });
    const [auditMode, setAuditMode] = useState('across'); // 'across' | 'specific'
    const [isMixedBatch, setIsMixedBatch] = useState(false);

    const [loading, setLoading] = useState(false);
    const [auditData, setAuditData] = useState({
        uok: { summary: { totalShortfalls: 0, byCategory: {} }, details: {}, affectedCategories: 0 },
        sports: { summary: { totalShortfalls: 0 }, details: [] },
        cgpa: { summary: { totalShortfalls: 0 }, details: [], lowestGpa: null },
        specializationMajor: { summary: { totalShortfalls: 0 }, details: [] },
        specializationMinor: { summary: { totalShortfalls: 0 }, details: [] },
        experiential: { summary: { totalShortfalls: 0 }, details: [] },
        foundation: { summary: { totalShortfalls: 0 }, details: [] },
        othersShortfall: { summary: { totalShortfalls: 0 }, details: [] },
        creditsMajor: { summary: { totalShortfalls: 0 }, details: [] },
        creditsMinor: { summary: { totalShortfalls: 0 }, details: [] }
    });

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalContent, setModalContent] = useState({ type: '', data: null, title: '', subType: null });
    const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
    const [saveForm, setSaveForm] = useState({ name: '', description: '' });

    // Section Refs for Scroll
    const sections = useRef({
        uok: { current: null },
        sports: { current: null },
        cgpa: { current: null },
        specialization: { current: null },
        experiential: { current: null },
        foundation: { current: null },
        othersShortfall: { current: null },
        credits: { current: null }
    });

    // Per-Table Search States
    const [uokSearch, setUokSearch] = useState('');
    const [sportsSearch, setSportsSearch] = useState('');
    const [cgpaSearch, setCgpaSearch] = useState('');
    const [specSearch, setSpecSearch] = useState('');
    const [expSearch, setExpSearch] = useState('');
    const [foundSearch, setFoundSearch] = useState('');
    const [osSearch, setOsSearch] = useState('');
    const [creditsSearch, setCreditsSearch] = useState('');

    // Credits Audit visibility: only Sem 6 (Year-3 exit) or Sem 8 (Year-4)
    const GRADUATING_SEMS = ['Sem 6', 'Sem 8'];
    const isGraduatingSem = GRADUATING_SEMS.includes(filters.period);
    const graduatingContext = filters.period === 'Sem 8' ? 'Year 4' : filters.period === 'Sem 6' ? 'Year 3 Exit' : null;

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
        if (currentMonth < 7) {
            currentAcadStartYear = currentYear - 1;
        }
        const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;
        return filters.academicYear < currentAcadYearStr;
    }, [filters.academicYear]);
    const auditScope = isYearCompleted
        ? `${yearScope} (Completed)`
        : `${yearScope} | ${filters.period}`;
    const auditProgression = isYearCompleted ? 'Global (Year-End)' : 'Progressive (Term)';

    // Has Data Check
    const hasAuditData =
        auditData.uok.summary.totalShortfalls > 0 ||
        auditData.sports.summary.totalShortfalls > 0 ||
        auditData.cgpa.summary.totalShortfalls > 0 ||
        auditData.specializationMajor.summary.totalShortfalls > 0 ||
        auditData.specializationMinor.summary.totalShortfalls > 0 ||
        auditData.experiential.summary.totalShortfalls > 0 ||
        auditData.foundation.summary.totalShortfalls > 0 ||
        auditData.othersShortfall.summary.totalShortfalls > 0 ||
        auditData.creditsMajor.summary.totalShortfalls > 0 ||
        auditData.creditsMinor.summary.totalShortfalls > 0;

    // Load Batches on Mount
    useEffect(() => {
        loadBatches();
    }, []);

    // Cascade Filters: Reset children when parent changes
    useEffect(() => {
        if (filters.batch) {
            // Reset children immediately for smooth UI
            setValidYears([]);
            setPeriods([]);
            setFilters(prev => ({ ...prev, academicYear: '', period: '', cohort: '' }));
            setIsMixedBatch(false);
            loadYears(filters.batch);
            // Check if batch has mixed students (FourthYearStudentData)
            auditingService.checkCohort(filters.batch)
                .then(res => setIsMixedBatch(res.isMixed))
                .catch(() => setIsMixedBatch(false));
        } else {
            resetCascade();
        }
    }, [filters.batch]);

    useEffect(() => {
        if (filters.batch && filters.academicYear) {
            // Reset child immediately
            setPeriods([]);
            setFilters(prev => ({ ...prev, period: '', cohort: '' }));
            loadPeriods(filters.batch, filters.academicYear);
        } else {
            setPeriods([]);
            setFilters(prev => ({ ...prev, period: '', cohort: '' }));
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

    const loadYears = async (currentBatch) => {
        try {
            const data = await auditingService.getValidAcademicYears(currentBatch);
            setValidYears(data);
            // Default to first year of the new batch
            if (data.length > 0) {
                setFilters(prev => ({ ...prev, academicYear: data[0] }));
            }
        } catch (error) {
            console.error('Failed to load years', error);
        }
    };

    const loadPeriods = async (currentBatch, currentYear) => {
        try {
            const data = await auditingService.getValidPeriods(currentBatch, currentYear);
            setPeriods(data);
            // Default to first period of the new year
            if (data.length > 0) {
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
            uok: { summary: { totalShortfalls: 0, byCategory: {} }, details: {}, affectedCategories: 0 },
            sports: { summary: { totalShortfalls: 0 }, details: [] },
            cgpa: { summary: { totalShortfalls: 0 }, details: [], lowestGpa: null },
            specializationMajor: { summary: { totalShortfalls: 0 }, details: [] },
            specializationMinor: { summary: { totalShortfalls: 0 }, details: [] },
            experiential: { summary: { totalShortfalls: 0 }, details: [] },
            foundation: { summary: { totalShortfalls: 0 }, details: [] },
            othersShortfall: { summary: { totalShortfalls: 0 }, details: [] },
            creditsMajor: { summary: { totalShortfalls: 0 }, details: [] },
            creditsMinor: { summary: { totalShortfalls: 0 }, details: [] }
        });
    };

    const handleRunAudit = async () => {
        if (!filters.batch || !filters.academicYear) return;
        setLoading(true);

        try {
            const { batch, academicYear, period } = filters;
            // For Specialization, we need 'semester' which is 'period' here.

            // Determine if this is a graduating semester for Credits Audit
            const gradSems = ['Sem 6', 'Sem 8'];
            const isGradSem = gradSems.includes(period);

            // Pre-fetch Year-4 student IDs for cohort gating
            // 'year4' → include only those IDs (4th-Year Continuing)
            // 'year3' → exclude those IDs (3rd-Year Graduating = everyone else)
            let fourthYearIds = null;
            let cohortMode = 'include';
            if (isMixedBatch && (filters.cohort === 'year4' || filters.cohort === 'year3')) {
                try {
                    fourthYearIds = await auditingService.getFourthYearIds(batch);
                    cohortMode = filters.cohort === 'year3' ? 'exclude' : 'include';
                    console.log(`[CohortGate] mode=${cohortMode}, IDs in scope: ${fourthYearIds.length}`);
                } catch (e) {
                    console.error('[CohortGate] Failed to fetch 4th-year IDs, auditing all students:', e);
                    fourthYearIds = null;
                }
            }

            // Parallel execution: Trigger All (Robustly)
            await Promise.allSettled([
                auditingService.runUokAudit(batch, academicYear, period, fourthYearIds, cohortMode, auditMode),
                auditingService.runSportsAudit(batch, academicYear, period, fourthYearIds, cohortMode, auditMode),
                auditingService.runCgpaAudit(batch, academicYear, period, fourthYearIds, cohortMode, auditMode),
                auditingService.runSpecializationAudit(batch, academicYear, period, fourthYearIds, cohortMode, auditMode),
                auditingService.runExperientialAudit(batch, academicYear, period, fourthYearIds, cohortMode, auditMode),
                auditingService.runFoundationAudit(batch, academicYear, period, fourthYearIds, cohortMode, auditMode),
                auditingService.runOthersShortfallAudit(batch, academicYear, period, fourthYearIds, cohortMode, auditMode),
                // Credits Audit: only run for graduating semesters, hidden for 4th Year cohort
                ...(isGradSem && filters.cohort !== 'year4'
                    ? [auditingService.runCreditsAudit(batch, academicYear, period, filters.cohort || null, auditMode)]
                    : [])
            ]);

            // Fetch All Results (Robustly)
            const results = await Promise.allSettled([
                auditingService.fetchUokResults(batch, academicYear),
                auditingService.fetchSportsResults(batch, academicYear, period),
                auditingService.fetchCgpaResults(batch, academicYear, period),
                auditingService.fetchSpecializationResults(batch, academicYear, period),
                auditingService.fetchExperientialResults(batch, academicYear, period),
                auditingService.fetchFoundationResults(batch, academicYear, period),
                auditingService.fetchOthersShortfallResults(batch, academicYear, period),
                isGradSem ? auditingService.fetchCreditsResults(batch, academicYear, period) : Promise.resolve(null)
            ]);

            const [uokRes, sportsRes, cgpaRes, specRes, expRes, foundRes, osRes, creditsRes] = results.map(r =>
                r.status === 'fulfilled' ? r.value : null
            );

            // Default Structures if Fetch Fails
            // UoK
            const uokStats = uokRes?.stats?.byCategory || {};
            const uokDetails = {};
            if (uokRes?.data) {
                uokRes.data.forEach(item => {
                    if (!uokDetails[item.uok_name]) uokDetails[item.uok_name] = [];
                    uokDetails[item.uok_name].push(item);
                });
            }

            // Logic Update: Calculate Total from Frontend Details (User Request)
            // This ensures the Stats Card matches the Table Data exactly.
            const uokTotal = Object.values(uokDetails).reduce((acc, curr) => acc + curr.length, 0);

            const affectedCategories = Object.keys(uokStats).filter(k => (uokStats[k] || 0) > 0).length;

            // CGPA
            const lowestGpa = (cgpaRes?.data?.length > 0)
                ? Math.min(...cgpaRes.data.map(d => parseFloat(d.cumulative_gpa)).filter(g => !isNaN(g)))
                : null;

            // Specialization
            const specMajor = specRes?.data?.filter(s => s.type === 'Major') || [];
            const specMinor = specRes?.data?.filter(s => s.type === 'Minor') || [];

            // Credits Audit — split by shortfall_type from combined data response
            const creditsMajorData = (creditsRes?.data || []).filter(r => r.shortfall_type === 'Major Credits');
            const creditsMinorData = (creditsRes?.data || []).filter(r => r.shortfall_type === 'Minor Credits');

            setAuditData({
                uok: { summary: { totalShortfalls: uokTotal, byCategory: uokStats }, details: uokDetails, affectedCategories },
                sports: { summary: { totalShortfalls: sportsRes?.stats?.totalShortfalls || 0 }, details: sportsRes?.data || [] },
                cgpa: { summary: { totalShortfalls: cgpaRes?.stats?.totalShortfalls || 0 }, details: cgpaRes?.data || [], lowestGpa },
                specializationMajor: { summary: { totalShortfalls: specMajor.length }, details: specMajor },
                specializationMinor: { summary: { totalShortfalls: specMinor.length }, details: specMinor },
                experiential: { summary: { totalShortfalls: expRes?.stats?.totalShortfalls || 0 }, details: expRes?.data || [] },
                foundation: { summary: { totalShortfalls: foundRes?.stats?.totalShortfalls || 0 }, details: foundRes?.data || [] },
                othersShortfall: { summary: { totalShortfalls: osRes?.total || 0 }, details: osRes?.data || [] },
                creditsMajor: { summary: { totalShortfalls: creditsMajorData.length }, details: creditsMajorData },
                creditsMinor: { summary: { totalShortfalls: creditsMinorData.length }, details: creditsMinorData }
            });

            auditToast({
                title: 'Audit Complete',
                description: `Found ${uokTotal + (sportsRes?.stats?.totalShortfalls || 0) + (specRes?.stats?.totalShortfalls || 0)} total shortfalls.`,
                status: 'success',
                duration: 5000,
                isClosable: true,
            });
        } catch (error) {
            console.error('Audit critical failure', error);
            auditToast({
                title: 'Audit Failed',
                description: 'Verify your network connection and retry.',
                status: 'error',
                duration: 5000,
                isClosable: true,
            });
        } finally {
            setLoading(false);
        }
    };

    const handleExportExcel = async () => {
        if (!filters.batch || !filters.academicYear) return;
        try {
            auditToast({
                title: 'Exporting...',
                description: 'Generating audit report.',
                status: 'info',
                duration: 2000,
            });

            // Resolve cohort context for the export (mirrors handleRunAudit logic)
            let exportFourthYearIds = null;
            let exportCohortMode = 'include';
            if (isMixedBatch && (filters.cohort === 'year4' || filters.cohort === 'year3')) {
                try {
                    exportFourthYearIds = await auditingService.getFourthYearIds(filters.batch);
                    exportCohortMode = filters.cohort === 'year3' ? 'exclude' : 'include';
                } catch (e) {
                    console.error('[ExportCohort] Could not resolve cohort IDs — exporting all students:', e);
                }
            }

            await auditingService.exportAuditData(filters, exportFourthYearIds, exportCohortMode, auditMode);
        } catch (error) {
            auditToast({
                title: 'Export Failed',
                description: error.message,
                status: 'error',
            });
        }
    };

    const handleSaveAudit = async () => {
        if (!saveForm.name) {
            auditToast({
                title: 'Validation Error',
                description: 'Snapshot name is required.',
                status: 'warning',
            });
            return;
        }

        setLoading(true);
        try {
            await auditingService.saveSnapshot({
                ...saveForm,
                batch: filters.batch,
                academicYear: filters.academicYear,
                period: filters.period,
                createdBy: 'System User' // Fallback or get from context if available
            });

            auditToast({
                title: 'Snapshot Saved',
                description: 'Audit data has been permanently archived.',
                status: 'success',
            });
            setIsSaveModalOpen(false);
            setSaveForm({ name: '', description: '' });
        } catch (error) {
            auditToast({
                title: 'Save Failed',
                description: error.response?.data?.message || 'Failed to save snapshot.',
                status: 'error',
            });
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
        if (type === 'specialization') setSpecSearch('');
        if (type === 'experiential') setExpSearch('');
        if (type === 'foundation') setFoundSearch('');
        if (type === 'othersShortfall') setOsSearch('');
        if (type === 'credits') setCreditsSearch('');
    };

    const closeModal = () => setIsModalOpen(false);

    // UoK Pie Chart Data
    const uokChartData = useMemo(() => {
        return Object.entries(auditData.uok.summary.byCategory || {}).map(([name, count]) => ({ name, value: count }));
    }, [auditData.uok.summary.byCategory]);

    // Summary Signal Cards
    const SummaryCard = ({ title, flagged, subMetric, icon, color, tag, tagColor = "gray", onClick, onScroll }) => (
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
                        <HStack spacing={2} align="center">
                            <Heading size="sm" color="gray.700">{title}</Heading>
                            {tag && (
                                <Badge colorScheme={tagColor} variant="subtle" fontSize="2xs" borderRadius="full" px={2}>
                                    {tag}
                                </Badge>
                            )}
                        </HStack>
                        <HStack spacing={3} align="center">
                            {flagged > 0 ? (
                                <Icon as={ExclamationTriangleIcon} boxSize={8} color={`${color}.500`} />
                            ) : (
                                <Icon as={ClipboardDocumentCheckIcon} boxSize={8} color="green.500" />
                            )}
                            <Text fontSize="4xl" fontWeight="extrabold" color={flagged > 0 ? `${color}.600` : "green.600"}>{flagged}</Text>
                        </HStack>
                        <Text fontSize="sm" color="gray.600" fontWeight="medium">{subMetric}</Text>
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
                    <Box overflow="hidden">
                        <Text fontWeight="bold" fontSize="sm" isTruncated>{row.student_name}</Text>
                        <Text fontSize="xs" color="gray.500" isTruncated>{row.student_id}</Text>
                    </Box>
                )
            },
            {
                header: 'Detail',
                render: (row) => {
                    let detail;
                    if (colorScheme === 'orange') detail = row.shortfall_details || 'Failed Req.'; // Sports
                    else if (colorScheme === 'red') detail = `GPA: ${row.cumulative_gpa || 'N/A'}`; // CGPA
                    else if (colorScheme === 'blue') detail = row.shortfall_detail || 'Shortfall'; // Others Shortfall
                    else if (row.shortfall_type === 'Major Credits') {
                        detail = `Major: ${row.major_earned_credits || 0}`;
                    } else if (row.shortfall_type === 'Minor Credits') {
                        detail = `Minor: ${row.minor_earned_credits || 0}`;
                    } else {
                        // UoK Refinement: Use server-provided shortfall_detail if available
                        if (row.shortfall_detail) {
                            detail = row.shortfall_detail;
                        } else {
                            if (row.count_met === 1) detail = '1 Shortfall';
                            else detail = '2 Shortfall';
                        }
                    }

                    const badgeColor = 'orange'; // Force Amber/Red logic as requested by user

                    return (
                        <Badge
                            variant="subtle"
                            colorScheme={badgeColor}
                            fontSize="xs"
                            px={2}
                            py={1}
                            borderRadius="md"
                            maxW="100%"
                            whiteSpace="normal"
                            textAlign="left"
                        >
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
                    <Box overflowX="hidden">
                        <Table variant="simple" size="sm" style={{ tableLayout: 'fixed' }}>
                            <Thead bg={`${colorScheme}.50`}>
                                <Tr>
                                    <Th color={`${colorScheme}.700`} py={3} w="45%">Student</Th>
                                    <Th color={`${colorScheme}.700`} py={3} w="55%">Detail</Th>
                                </Tr>
                            </Thead>
                            <Tbody>
                                {previewData.map((row, idx) => (
                                    <Tr key={idx} _hover={{ bg: cmv1 }}>
                                        {columns.map((col, cIdx) => (
                                            <Td key={cIdx} py={2} overflow="hidden">
                                                {col.render(row)}
                                            </Td>
                                        ))}
                                    </Tr>
                                ))}
                            </Tbody>
                        </Table>
                    </Box>
                    {data.length > 0 && (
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
                            View More ({data.length})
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
                ...(tableId === 'specialization' ? [
                    data[0]?.major ? columnHelper.accessor('major', { header: 'Major' }) :
                        data[0]?.minor ? columnHelper.accessor('minor', { header: 'Minor' }) : []
                ].flat() : []),
                columnHelper.accessor(row => row.period || row.semester || row.academic_year, {
                    header: 'Period',
                    cell: info => <Badge colorScheme="purple">{info.getValue()}</Badge>
                }),

                columnHelper.display({
                    id: 'details',
                    header: 'Shortfall Details',
                    cell: info => {
                        const row = info.row.original;
                        let content = null;

                        if (tableId === 'sports') {
                            content = row.shortfall_details || 'Requirement Not Met';
                        } else if (tableId === 'cgpa') {
                            content = `GPA: ${row.cumulative_gpa || 'N/A'}`;
                        } else if (tableId === 'uok') {
                            // User Request: Use the detailed shortfall message from the server
                            content = row.shortfall_detail;
                            if (!content) {
                                if (row.count_met === 1) content = '1 course Failed';
                                else content = 'Shortfall';
                            }
                        } else if (tableId === 'specialization') {
                            const missing = row.missing_courses || [];
                            const failed = row.failed_courses || [];
                            content = (
                                <VStack align="start" spacing={1}>
                                    {missing.length > 0 && <Text fontSize="xs">Missing: {missing.join(', ')}</Text>}
                                    {failed.length > 0 && <Text fontSize="xs" color="red.500">Failed: {failed.join(', ')}</Text>}
                                </VStack>
                            );
                        } else if (tableId === 'experiential') {
                            const missing = row.missing_programs || row.missing_courses || [];
                            const failed = row.failed_programs || row.failed_courses || [];
                            content = (
                                <VStack align="start" spacing={1}>
                                    {missing.length > 0 && <Text fontSize="xs">Missing: {missing.join(', ')}</Text>}
                                    {failed.length > 0 && <Text fontSize="xs" color="red.500">Failed: {failed.join(', ')}</Text>}
                                </VStack>
                            );
                        } else if (tableId === 'foundation') {
                            const missing = row.missing_courses || [];
                            const failed = row.failed_courses || [];
                            content = (
                                <VStack align="start" spacing={1}>
                                    {missing.length > 0 && <Text fontSize="xs">Missing: {missing.join(', ')}</Text>}
                                    {failed.length > 0 && <Text fontSize="xs" color="red.500">Failed: {failed.join(', ')}</Text>}
                                </VStack>
                            );
                        } else if (tableId === 'othersShortfall') {
                            content = row.shortfall_detail;
                        } else if (tableId === 'credits') {
                            if (row.shortfall_type === 'Major Credits') {
                                content = `Major earned credits: ${row.major_earned_credits || 0}`;
                            } else {
                                content = `Minor earned credits: ${row.minor_earned_credits || 0}`;
                            }
                        }

                        if (typeof content === 'string') {
                            return <Badge variant="subtle" colorScheme="orange" fontSize="xs" px={2} py={1} borderRadius="md">{content}</Badge>;
                        }
                        return content;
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
                                <tr key={headerGroup.id} style={{ backgroundColor: cmv2 }}>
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
        if (type === 'sports') return <Box><AdvancedTable data={data} searchState={sportsSearch} setSearchState={setSportsSearch} tableId="sports" colorScheme="orange" /></Box>;
        if (type === 'cgpa') return <Box><AdvancedTable data={data} searchState={cgpaSearch} setSearchState={setCgpaSearch} tableId="cgpa" colorScheme="red" /></Box>;

        if (type === 'specialization-single') {
            return <Box><AdvancedTable data={data} searchState={specSearch} setSearchState={setSpecSearch} tableId="specialization" colorScheme={subType || 'purple'} /></Box>;
        }

        if (type === 'specialization') {
            const { major, minor } = data;
            return (
                <VStack spacing={6} align="stretch">
                    {major && major.length > 0 && (
                        <Box p={4} border="1px solid" borderColor="purple.100" borderRadius="lg" bg="purple.50">
                            <Heading size="md" mb={4} color="purple.700">Major Shortfalls <Badge colorScheme="purple">{major.length}</Badge></Heading>
                            <AdvancedTable data={major} searchState={specSearch} setSearchState={setSpecSearch} tableId="specialization" colorScheme="purple" />
                        </Box>
                    )}
                    {minor && minor.length > 0 && (
                        <Box p={4} border="1px solid" borderColor="pink.100" borderRadius="lg" bg="pink.50">
                            <Heading size="md" mb={4} color="pink.700">Minor Shortfalls <Badge colorScheme="pink">{minor.length}</Badge></Heading>
                            <AdvancedTable data={minor} searchState={specSearch} setSearchState={setSpecSearch} tableId="specialization" colorScheme="pink" />
                        </Box>
                    )}
                </VStack>
            );
        }
        if (type === 'experiential') return <Box><AdvancedTable data={data} searchState={expSearch} setSearchState={setExpSearch} tableId="experiential" colorScheme="teal" /></Box>;
        if (type === 'foundation') return <Box><AdvancedTable data={data} searchState={foundSearch} setSearchState={setFoundSearch} tableId="foundation" colorScheme="orange" /></Box>;
        if (type === 'othersShortfall') return <Box><AdvancedTable data={data} searchState={osSearch} setSearchState={setOsSearch} tableId="othersShortfall" colorScheme="blue" /></Box>;

        if (type === 'credits') {
            const { major, minor } = data;
            const showMajor = subType === 'major' || (!subType && major && major.length > 0);
            const showMinor = subType === 'minor' || (!subType && minor && minor.length > 0);

            return (
                <VStack spacing={6} align="stretch">
                    {showMajor && major && major.length > 0 && (
                        <Box p={4} border="1px solid" borderColor="cyan.100" borderRadius="lg" bg="cyan.50">
                            <Heading size="md" mb={4} color="cyan.700">
                                Major Credit Shortfalls
                                <Badge colorScheme="cyan" ml={2}>{major.length}</Badge>
                            </Heading>
                            <AdvancedTable data={major} searchState={creditsSearch} setSearchState={setCreditsSearch} tableId="credits" colorScheme="cyan" />
                        </Box>
                    )}
                    {showMinor && minor && minor.length > 0 && (
                        <Box p={4} border="1px solid" borderColor="teal.100" borderRadius="lg" bg="teal.50">
                            <Heading size="md" mb={4} color="teal.700">
                                Minor Credit Shortfalls
                                <Badge colorScheme="teal" ml={2}>{minor.length}</Badge>
                            </Heading>
                            <AdvancedTable data={minor} searchState={creditsSearch} setSearchState={setCreditsSearch} tableId="credits" colorScheme="teal" />
                        </Box>
                    )}
                </VStack>
            );
        }

        return null;
    };

    // Main Render
    const totalStudents = 100; // Placeholder

    return (
        <Box minH="100vh" p={[2, 4, 6]} pt={[1, 2, 3]}>
            <Card variant="outline" bg={cardBg} overflow="hidden">
                <Box px={[3, 4, 6]} py={4}>
                    {/* Header & Filters */}
                    <MotionBox initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} mb={8}>
                        <Flex justify="space-between" align="center" direction={['column', 'row']} gap={4}>
                            <VStack align="start" spacing={1}>
                                <Text fontSize="3xl" fontWeight="900" bgGradient={gradientText} bgClip="text" title="Undergraduate Audit">
                                    Undergraduate Audit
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
                                            onChange={e => setFilters(prev => ({ ...prev, period: e.target.value, cohort: '' }))}
                                            isDisabled={!filters.academicYear}
                                            size="md"
                                        >
                                            {periods.map(p => <option key={p} value={p}>{p}</option>)}
                                        </Select>
                                        {/* Cohort Selector — only for mixed batches in Year 3 */}
                                        {isMixedBatch && isGraduatingSem && (
                                            <Select
                                                placeholder="Graduating Cohort"
                                                value={filters.cohort}
                                                onChange={e => setFilters(prev => ({ ...prev, cohort: e.target.value }))}
                                                size="md"
                                                borderColor="orange.300"
                                                _focus={{ borderColor: 'orange.500', boxShadow: '0 0 0 1px var(--chakra-colors-orange-500)' }}
                                            >
                                                <option value="year3">🎓 3rd Year Graduating</option>
                                                <option value="year4">🏫 4th Year (Continuing)</option>
                                            </Select>
                                        )}
                                        {/* Audit Mode Toggle — Across vs Specific */}
                                        <HStack spacing={2} align="center" px={2} py={1} bg={auditMode === 'specific' ? 'orange.50' : 'transparent'} borderRadius="lg" border="1px solid" borderColor={auditMode === 'specific' ? 'orange.200' : 'transparent'} transition="all 0.2s">
                                            <FormControl display="flex" alignItems="center" w="auto">
                                                <FormLabel htmlFor="audit-mode-switch" mb="0" fontSize="xs" fontWeight="bold" color={auditMode === 'specific' ? 'orange.600' : 'gray.500'} whiteSpace="nowrap">
                                                    {auditMode === 'specific' ? 'Specific' : 'Across'}
                                                </FormLabel>
                                                <Switch
                                                    id="audit-mode-switch"
                                                    size="sm"
                                                    colorScheme="orange"
                                                    isChecked={auditMode === 'specific'}
                                                    onChange={(e) => setAuditMode(e.target.checked ? 'specific' : 'across')}
                                                />
                                            </FormControl>
                                            <Tooltip label={auditMode === 'specific' ? 'Only audits the selected semester/term' : 'Audits cumulatively across all semesters up to selected'} hasArrow>
                                                <Badge colorScheme={auditMode === 'specific' ? 'orange' : 'gray'} variant="subtle" fontSize="2xs" borderRadius="full" px={2}>
                                                    {auditMode === 'specific' ? '🎯 This Sem Only' : '📊 Cumulative'}
                                                </Badge>
                                            </Tooltip>
                                        </HStack>
                                        <Grid templateColumns={['1fr', '1fr 60px']} gap={2} alignItems="end">
                                            <Button
                                                onClick={handleRunAudit}
                                                colorScheme="blue"
                                                bgGradient="linear(to-r, blue.500, purple.500)"
                                                _hover={{ bgGradient: 'linear(to-r, blue.600, purple.600)', transform: 'translateY(-1px)' }}
                                                isLoading={loading}
                                                leftIcon={<PlayIcon style={{ width: '18px' }} />}
                                                px={8}
                                                isDisabled={!filters.batch || !filters.academicYear}
                                                w="full"
                                            >
                                                Audit
                                            </Button>
                                            <HStack spacing={2}>
                                                <Tooltip label="Save Audit Snapshot">
                                                    <IconButton
                                                        icon={<DocumentArrowUpIcon style={{ width: '20px' }} />}
                                                        colorScheme="green"
                                                        variant="outline"
                                                        onClick={() => setIsSaveModalOpen(true)}
                                                        isDisabled={!hasAuditData || loading}
                                                        aria-label="Save Snapshot"
                                                    />
                                                </Tooltip>
                                                <Tooltip label="Export to Excel">
                                                    <IconButton
                                                        icon={<ArrowDownTrayIcon style={{ width: '20px' }} />}
                                                        colorScheme="blue"
                                                        variant="outline"
                                                        onClick={handleExportExcel}
                                                        isDisabled={!hasAuditData || loading}
                                                        aria-label="Export Excel"
                                                    />
                                                </Tooltip>
                                            </HStack>
                                        </Grid>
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
                                    <HStack spacing={2}>
                                        <Text fontWeight="semibold" color="gray.700">
                                            Audit Mode:
                                        </Text>
                                        <Badge colorScheme={auditMode === 'specific' ? 'orange' : 'blue'} variant="subtle" px={2} py={0.5} borderRadius="md" fontSize="xs">
                                            {auditMode === 'specific' ? `🎯 Specific (${filters.period})` : '📊 Cumulative (Across)'}
                                        </Badge>
                                        <Text fontSize="xs" color="gray.400">
                                            ({auditProgression})
                                        </Text>
                                    </HStack>
                                </Flex>
                            </MotionBox>
                        )}
                    </AnimatePresence>

                    {/* Summary Signal Cards */}
                    <AnimatePresence>
                        {hasAuditData && (
                            <MotionBox initial={{ opacity: 0 }} animate={{ opacity: 1 }} mb={8}>
                                {/* 3x2 Grid for 6 Audit Types */}
                                <Grid templateColumns={['1fr', 'repeat(2, 1fr)', 'repeat(3, 1fr)']} gap={6}>
                                    <GridItem>
                                        <SummaryCard
                                            title="UoK Audit"
                                            flagged={auditData.uok.summary.totalShortfalls}
                                            subMetric={`${auditData.uok.affectedCategories} categories`}
                                            icon={AcademicCapIcon}
                                            color="purple"
                                            tag={auditMode === 'specific' ? '🎯 Specific' : null}
                                            tagColor="orange"
                                            onScroll={() => sections.uok.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                        />
                                    </GridItem>
                                    <GridItem>
                                        <SummaryCard
                                            title="Sports Audit"
                                            flagged={auditData.sports.summary.totalShortfalls}
                                            subMetric="Req: 4 Passes"
                                            icon={TrophyIcon}
                                            color="orange"
                                            tag={auditMode === 'specific' ? (yearIndex === 0 ? '🎯 Specific' : '⏭️ N/A this Sem') : null}
                                            tagColor={yearIndex === 0 ? 'orange' : 'gray'}
                                            onScroll={() => sections.sports.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                        />
                                    </GridItem>
                                    <GridItem>
                                        <SummaryCard
                                            title="CGPA Audit"
                                            flagged={auditData.cgpa.summary.totalShortfalls}
                                            subMetric={`Lowest: ${auditData.cgpa.lowestGpa || 'N/A'}`}
                                            icon={ChartBarIcon}
                                            color="red"
                                            tag={auditMode === 'specific' ? '🎯 Specific' : null}
                                            tagColor="orange"
                                            onScroll={() => sections.cgpa.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                        />
                                    </GridItem>

                                    {/* New Pieces */}
                                    <GridItem>
                                        <SummaryCard
                                            title="Specialization"
                                            flagged={auditData.specializationMajor.summary.totalShortfalls + auditData.specializationMinor.summary.totalShortfalls}
                                            subMetric={`Maj: ${auditData.specializationMajor.summary.totalShortfalls} | Min: ${auditData.specializationMinor.summary.totalShortfalls}`}
                                            icon={CheckBadgeIcon}
                                            color="purple"
                                            tag={auditMode === 'specific' ? '🎯 Specific' : null}
                                            tagColor="orange"
                                            onScroll={() => sections.specialization.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                        />
                                    </GridItem>
                                    <GridItem>
                                        <SummaryCard
                                            title="Experiential Learning"
                                            flagged={auditData.experiential.summary.totalShortfalls}
                                            subMetric="Program Completion"
                                            icon={BoltIcon}
                                            color="teal"
                                            tag={auditMode === 'specific' ? '🎯 Specific' : null}
                                            tagColor="orange"
                                            onScroll={() => sections.experiential.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                        />
                                    </GridItem>
                                    <GridItem>
                                        <SummaryCard
                                            title="Foundation Core"
                                            flagged={auditData.foundation.summary.totalShortfalls}
                                            subMetric="Core Courses"
                                            icon={BuildingLibraryIcon}
                                            color="orange"
                                            tag={auditMode === 'specific' ? '🎯 Specific' : null}
                                            tagColor="orange"
                                            onScroll={() => sections.foundation.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                        />
                                    </GridItem>
                                    {/* Credits Shortfall — only for graduating students, hidden for Year-4 continuing */}
                                    {isGraduatingSem && filters.cohort !== 'year4' && (
                                        <GridItem>
                                            <MotionCard
                                                initial={{ opacity: 0, y: 20 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ delay: 0.15 }}
                                                bg={cardBg}
                                                boxShadow="lg"
                                                borderRadius="xl"
                                                borderLeft="4px solid"
                                                borderColor={
                                                    (auditData.creditsMajor.summary.totalShortfalls + auditData.creditsMinor.summary.totalShortfalls) > 0
                                                        ? 'cyan.500' : 'green.500'
                                                }
                                                overflow="hidden"
                                                cursor="pointer"
                                                _hover={{ boxShadow: 'xl', transform: 'translateY(-2px)' }}
                                                onClick={() => openModal('credits', {
                                                    major: auditData.creditsMajor.details,
                                                    minor: auditData.creditsMinor.details
                                                }, `Credits Shortfall — ${graduatingContext}`)}
                                            >
                                                <CardBody py={6}>
                                                    <Flex justify="space-between" align="center">
                                                        <VStack align="start" spacing={2}>
                                                            <HStack spacing={2}>
                                                                <Heading size="sm" color="gray.700">Credits Shortfall</Heading>
                                                                <Badge
                                                                    colorScheme={graduatingContext === 'Year 4' ? 'blue' : 'orange'}
                                                                    variant="solid"
                                                                    borderRadius="full"
                                                                    px={2}
                                                                    fontSize="xs"
                                                                >
                                                                    {graduatingContext}
                                                                </Badge>
                                                                {auditMode === 'specific' && (
                                                                    <Badge colorScheme="gray" variant="subtle" borderRadius="full" px={2} fontSize="2xs">
                                                                        📊 Cumulative
                                                                    </Badge>
                                                                )}
                                                            </HStack>
                                                            <HStack spacing={4} mt={1}>
                                                                <VStack align="start" spacing={0}>
                                                                    <Text fontSize="xs" color="gray.500">Major</Text>
                                                                    <Text fontSize="3xl" fontWeight="extrabold" color={auditData.creditsMajor.summary.totalShortfalls > 0 ? 'cyan.600' : 'green.600'}>
                                                                        {auditData.creditsMajor.summary.totalShortfalls}
                                                                    </Text>
                                                                </VStack>
                                                                <Divider orientation="vertical" h={10} />
                                                                <VStack align="start" spacing={0}>
                                                                    <Text fontSize="xs" color="gray.500">Minor</Text>
                                                                    <Text fontSize="3xl" fontWeight="extrabold" color={auditData.creditsMinor.summary.totalShortfalls > 0 ? 'teal.600' : 'green.600'}>
                                                                        {auditData.creditsMinor.summary.totalShortfalls}
                                                                    </Text>
                                                                </VStack>
                                                            </HStack>
                                                            <Text fontSize="xs" color="gray.500">
                                                                {graduatingContext === 'Year 4'
                                                                    ? 'Maj ≥ 66 | Min ≥ 31 credits'
                                                                    : 'Maj ≥ 49 | Min ≥ 25 credits'}
                                                            </Text>
                                                        </VStack>
                                                        <Box
                                                            p={4}
                                                            bg={(auditData.creditsMajor.summary.totalShortfalls + auditData.creditsMinor.summary.totalShortfalls) > 0 ? 'cyan.50' : 'green.50'}
                                                            borderRadius="full"
                                                            color={(auditData.creditsMajor.summary.totalShortfalls + auditData.creditsMinor.summary.totalShortfalls) > 0 ? 'cyan.500' : 'green.500'}
                                                        >
                                                            <Icon as={BookOpenIcon} boxSize={8} />
                                                        </Box>
                                                    </Flex>
                                                </CardBody>
                                            </MotionCard>
                                        </GridItem>
                                    )}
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
                                    {/* UoK Section */}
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
                                                title="CGPA Shortfall"
                                                colorScheme="red"
                                                onViewMore={() => openModal('cgpa', auditData.cgpa.details, 'CGPA Audit Details')}
                                            />
                                        </Box>
                                    )}

                                    {/* Major Specialization Section */}
                                    {auditData.specializationMajor.details.length > 0 && (
                                        <Box ref={sections.specialization}>
                                            <CompactTable
                                                data={auditData.specializationMajor.details}
                                                tableId="specialization"
                                                title="Major Specialization"
                                                colorScheme="purple"
                                                onViewMore={() => openModal('specialization-single', auditData.specializationMajor.details, 'Major Specialization Shortfalls', 'purple')}
                                            />
                                        </Box>
                                    )}

                                    {/* Minor Specialization Section */}
                                    {auditData.specializationMinor.details.length > 0 && (
                                        <Box>
                                            <CompactTable
                                                data={auditData.specializationMinor.details}
                                                tableId="specialization"
                                                title="Minor Specialization"
                                                colorScheme="pink"
                                                onViewMore={() => openModal('specialization-single', auditData.specializationMinor.details, 'Minor Specialization Shortfalls', 'pink')}
                                            />
                                        </Box>
                                    )}

                                    {/* Experiential Section */}
                                    {auditData.experiential.details.length > 0 && (
                                        <Box ref={sections.experiential}>
                                            <CompactTable
                                                data={auditData.experiential.details}
                                                tableId="experiential"
                                                title="Experiential Learning"
                                                colorScheme="teal"
                                                onViewMore={() => openModal('experiential', auditData.experiential.details, 'Experiential Learning Shortfalls')}
                                            />
                                        </Box>
                                    )}

                                    {/* Foundation Section */}
                                    {auditData.foundation.details.length > 0 && (
                                        <Box ref={sections.foundation}>
                                            <CompactTable
                                                data={auditData.foundation.details}
                                                tableId="foundation"
                                                title="Foundation Core"
                                                colorScheme="orange" // Deep Orange
                                                onViewMore={() => openModal('foundation', auditData.foundation.details, 'Foundation Core Shortfalls')}
                                            />
                                        </Box>
                                    )}

                                    {/* Others Shortfall Section */}
                                    {auditData.othersShortfall.details.length > 0 && (
                                        <Box ref={sections.othersShortfall}>
                                            <CompactTable
                                                data={auditData.othersShortfall.details}
                                                tableId="othersShortfall"
                                                title="Others Shortfall (Pre-requisites)"
                                                colorScheme="blue"
                                                onViewMore={() => openModal('othersShortfall', auditData.othersShortfall.details, 'Others Shortfall Details')}
                                            />
                                        </Box>
                                    )}

                                    {/* Credits Shortfall sections — hidden for Year-4 continuing */}
                                    {isGraduatingSem && filters.cohort !== 'year4' && auditData.creditsMajor.details.length > 0 && (
                                        <Box ref={sections.credits}>
                                            <CompactTable
                                                data={auditData.creditsMajor.details}
                                                tableId="credits"
                                                title={`Major Credit Shortfall (${graduatingContext})`}
                                                colorScheme="cyan"
                                                onViewMore={() => openModal('credits', { major: auditData.creditsMajor.details, minor: auditData.creditsMinor.details }, `Major Credits — ${graduatingContext}`, 'major')}
                                            />
                                        </Box>
                                    )}
                                    {isGraduatingSem && filters.cohort !== 'year4' && auditData.creditsMinor.details.length > 0 && (
                                        <Box>
                                            <CompactTable
                                                data={auditData.creditsMinor.details}
                                                tableId="credits"
                                                title={`Minor Credit Shortfall (${graduatingContext})`}
                                                colorScheme="teal"
                                                onViewMore={() => openModal('credits', { major: auditData.creditsMajor.details, minor: auditData.creditsMinor.details }, `Minor Credits — ${graduatingContext}`, 'minor')}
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
                </Box>
            </Card>

            {/* Full Details Modal */}
            <Modal isOpen={isModalOpen} onClose={closeModal} size="4xl" scrollBehavior="inside" isCentered>
                <ModalOverlay />
                <ModalContent maxH="90vh">
                    <ModalHeader>{modalContent.title}</ModalHeader>
                    <ModalCloseButton />
                    <ModalBody p={6} pb={8}>{renderModalContent()}</ModalBody>
                </ModalContent>
            </Modal>

            {/* Save Snapshot Modal */}
            <Modal isOpen={isSaveModalOpen} onClose={() => setIsSaveModalOpen(false)} size="md">
                <ModalOverlay backdropFilter="blur(4px)" />
                <ModalContent borderRadius="2xl" shadow="2xl">
                    <ModalHeader borderBottom="1px solid" borderColor="gray.100" py={6}>
                        <VStack align="start" spacing={1}>
                            <Text fontSize="xl" fontWeight="900" bgGradient="linear(to-r, green.600, blue.600)" bgClip="text">
                                Save Audit Snapshot
                            </Text>
                            <Text fontSize="sm" color="gray.500" fontWeight="normal">
                                Archiving: {filters.batch} | {filters.academicYear} | {filters.period}
                            </Text>
                        </VStack>
                    </ModalHeader>
                    <ModalCloseButton mt={4} />
                    <ModalBody py={8}>
                        <VStack spacing={6}>
                            <Box w="full">
                                <Text mb={2} fontSize="sm" fontWeight="bold" color="gray.600">Snapshot Name *</Text>
                                <Input
                                    placeholder="e.g., Final Audit - Jan 2026"
                                    value={saveForm.name}
                                    onChange={(e) => setSaveForm({ ...saveForm, name: e.target.value })}
                                />
                            </Box>
                            <Box w="full">
                                <Text mb={2} fontSize="sm" fontWeight="bold" color="gray.600">Description (Optional)</Text>
                                <Input
                                    as="textarea"
                                    placeholder="Add context about this audit..."
                                    value={saveForm.description}
                                    onChange={(e) => setSaveForm({ ...saveForm, description: e.target.value })}
                                    h="100px"
                                    py={2}
                                />
                            </Box>
                            <Button
                                w="full"
                                colorScheme="green"
                                size="lg"
                                onClick={handleSaveAudit}
                                isLoading={loading}
                                loadingText="Saving..."
                                leftIcon={<DocumentArrowUpIcon style={{ width: '20px' }} />}
                            >
                                Confirm Save
                            </Button>
                        </VStack>
                    </ModalBody>
                </ModalContent>
            </Modal>
        </Box>
    );
};

export default AuditingConsole;
