// src/pages/PgAuditingConsole.jsx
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
    Heading,
    Divider,
    Spinner,
    Tooltip,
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
    useToast
} from '@chakra-ui/react';
import { motion, AnimatePresence } from 'framer-motion';
import { pgauditingService } from '../services/pgauditingService';
import {
    MagnifyingGlassIcon,
    ClipboardDocumentCheckIcon,
    AcademicCapIcon,
    TrophyIcon,
    ExclamationTriangleIcon,
    PlayIcon,
    ChartBarIcon,
    CheckCircleIcon,
    BuildingLibraryIcon,
    BookOpenIcon,
    DocumentArrowUpIcon,
    DocumentPlusIcon,
    GlobeAltIcon,
    BeakerIcon,
    ChevronDownIcon,
    ArrowUpIcon,
    ArrowDownIcon,
    SparklesIcon,
    PencilSquareIcon,
    CheckBadgeIcon,
    BoltIcon
} from '@heroicons/react/24/outline';

const MotionBox = motion(Box);
const MotionCard = motion(Card);

const PgAuditingConsole = () => {
    const toast = useToast();
    const [batches, setBatches] = useState([]);
    const [validYears, setValidYears] = useState([]);
    const [periods, setPeriods] = useState([]);
    const [filters, setFilters] = useState({ batch: '', academicYear: '', period: '' });
    const [loading, setLoading] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [hasAuditData, setHasAuditData] = useState(false);

    const [auditData, setAuditData] = useState({
        cgpa: { summary: { totalShortfalls: 0 }, details: [] },
        sports: { summary: { totalShortfalls: 0 }, details: [] },
        liberalEd: { summary: { totalShortfalls: 0 }, details: [] },
        capstone: { summary: { totalShortfalls: 0 }, details: [] },
        core: { summary: { totalShortfalls: 0 }, details: [] },
        experiential: { summary: { totalShortfalls: 0 }, details: [] },
        specialization: { summary: { totalMajorShortfalls: 0, totalMinorShortfalls: 0 }, majorDetails: [], minorDetails: [] },
        valueAdded: { summary: { totalShortfalls: 0 }, details: [] },
        graduationProject: { summary: { totalShortfalls: 0 }, details: [] },
        elective: { summary: { totalShortfalls: 0 }, details: [] }
    });

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalContent, setModalContent] = useState({ type: '', data: null, title: '', color: 'gray' });

    const [searchTerm, setSearchTerm] = useState('');
    const [modalLoading, setModalLoading] = useState(false);

    const cardBg = useColorModeValue('white', 'gray.800');
    const pageBg = useColorModeValue('gray.50', 'gray.900');
    const borderColor = useColorModeValue('gray.200', 'gray.700');
    const gradientText = "linear(to-r, blue.600, purple.600)";

    useEffect(() => {
        loadBatches();
    }, []);

    useEffect(() => {
        if (filters.batch) {
            loadYears(filters.batch);
        } else {
            setValidYears([]);
            setPeriods([]);
            setFilters(prev => ({ ...prev, academicYear: '', period: '' }));
            setHasAuditData(false);
        }
    }, [filters.batch]);

    useEffect(() => {
        if (filters.batch && filters.academicYear) {
            loadPeriods(filters.batch, filters.academicYear);
        } else {
            setPeriods([]);
            setFilters(prev => ({ ...prev, period: '' }));
            setHasAuditData(false);
        }
    }, [filters.academicYear]);

    const loadBatches = async () => {
        try {
            const data = await pgauditingService.getUniqueBatches();
            setBatches(data);
        } catch (error) { toast({ title: 'Error', description: 'Failed to load batches', status: 'error' }); }
    };

    const loadYears = async (batch) => {
        try {
            const data = await pgauditingService.getValidAcademicYears(batch);
            setValidYears(data);
            if (data.length > 0) setFilters(prev => ({ ...prev, academicYear: data[0] }));
        } catch (error) { console.error(error); }
    };

    const loadPeriods = async (batch, year) => {
        try {
            const data = await pgauditingService.getValidPeriods(batch, year);
            setPeriods(data);
            if (data.length > 0) setFilters(prev => ({ ...prev, period: data[0] }));
        } catch (error) { console.error(error); }
    };

    const batchType = useMemo(() => {
        if (!filters.batch) return null;
        if (filters.batch.startsWith('PGB')) return 'PGB';
        if (filters.batch.startsWith('PGC')) return 'PGC';
        if (filters.batch.startsWith('PGPEI')) return 'PGPEI';
        if (filters.batch.startsWith('MSC')) return 'MSC';
        return 'PGB'; // Default
    }, [filters.batch]);

    const dynamicTabs = useMemo(() => {
        if (!batchType) return [];
        const config = {
            'PGB': [
                { id: 'liberalEd', name: 'Liberal Education', icon: GlobeAltIcon, color: 'purple' },
                { id: 'valueAdded', name: 'Value Added Courses', icon: DocumentPlusIcon, color: 'green' },
                { id: 'capstone', name: 'Capstone Courses', icon: AcademicCapIcon, color: 'blue' },
                { id: 'core', name: 'Core Courses', icon: BuildingLibraryIcon, color: 'teal' },
                { id: 'experiential', name: 'Experiential Learning', icon: BoltIcon, color: 'orange' },
                { id: 'specialization', name: 'Specialization', icon: CheckBadgeIcon, color: 'cyan' },
                { id: 'sports', name: 'Sports', icon: TrophyIcon, color: 'orange' },
                { id: 'cgpa', name: 'CGPA', icon: ChartBarIcon, color: 'red' }
            ],
            'PGC': [
                { id: 'liberalEd', name: 'Liberal Education', icon: GlobeAltIcon, color: 'purple' },
                { id: 'valueAdded', name: 'Value Added Courses', icon: DocumentPlusIcon, color: 'green' },
                { id: 'capstone', name: 'Capstone Courses', icon: AcademicCapIcon, color: 'blue' },
                { id: 'core', name: 'Core Courses', icon: BuildingLibraryIcon, color: 'teal' },
                { id: 'experiential', name: 'Experiential Learning', icon: BoltIcon, color: 'orange' },
                { id: 'specialization', name: 'Specialization', icon: CheckBadgeIcon, color: 'cyan' },
                { id: 'sports', name: 'Sports', icon: TrophyIcon, color: 'orange' },
                { id: 'cgpa', name: 'CGPA', icon: ChartBarIcon, color: 'red' },
                { id: 'graduationProject', name: 'Graduation Project', icon: PencilSquareIcon, color: 'indigo' }
            ],
            'PGPEI': [
                { id: 'elective', name: 'Elective Courses', icon: BookOpenIcon, color: 'green' },
                { id: 'capstone', name: 'Capstone Courses', icon: AcademicCapIcon, color: 'blue' },
                { id: 'core', name: 'Core Courses', icon: BuildingLibraryIcon, color: 'teal' },
                { id: 'sports', name: 'Sports', icon: TrophyIcon, color: 'orange' },
                { id: 'cgpa', name: 'CGPA', icon: ChartBarIcon, color: 'red' }
            ],
            'MSC': [
                { id: 'core', name: 'Core Courses', icon: BuildingLibraryIcon, color: 'teal' },
                { id: 'experiential', name: 'Experiential Learning', icon: BoltIcon, color: 'orange' },
                { id: 'specialization', name: 'Specialization', icon: CheckBadgeIcon, color: 'cyan' },
                { id: 'sports', name: 'Sports', icon: TrophyIcon, color: 'orange' },
                { id: 'cgpa', name: 'CGPA', icon: ChartBarIcon, color: 'red' }
            ]
        };
        return config[batchType] || [];
    }, [batchType]);

    const handleRunAudit = async () => {
        if (!filters.batch || !filters.academicYear) return;
        setLoading(true);
        try {
            const { batch, academicYear, period } = filters;

            const isLiberalEdEligible = ['PGB', 'PGC'].includes(batchType);
            const isValueAddedEligible = ['PGB', 'PGC'].includes(batchType);
            const isCapstoneEligible = ['PGB', 'PGC', 'PGPEI'].includes(batchType);
            const isExperientialEligible = ['PGB', 'PGC', 'MSC'].includes(batchType);
            const isElectiveEligible = ['PGPEI'].includes(batchType);
            const isGraduationProjectEligible = ['PGC'].includes(batchType);

            // Trigger Implemented Audits
            const auditPromises = [
                pgauditingService.runCgpaAudit(batch, academicYear, period),
                pgauditingService.runSportsAudit(batch, academicYear, period),
                pgauditingService.runCoreAudit(batch, academicYear, period)
            ];

            if (isLiberalEdEligible) {
                auditPromises.push(pgauditingService.runLiberalEducationAudit(batch, academicYear, period));
            }

            if (isValueAddedEligible) {
                auditPromises.push(pgauditingService.runValueAddedAudit(batch, academicYear, period));
            }

            if (isCapstoneEligible) {
                auditPromises.push(pgauditingService.runCapstoneAudit(batch, academicYear, period));
            }

            if (isExperientialEligible) {
                auditPromises.push(pgauditingService.runExperientialAudit(batch, academicYear, period));
            }

            if (isElectiveEligible) {
                auditPromises.push(pgauditingService.runElectiveAudit(batch, academicYear, period));
            }

            if (isGraduationProjectEligible) {
                auditPromises.push(pgauditingService.runGraduationProjectAudit(batch, academicYear, period));
            }

            auditPromises.push(pgauditingService.runSpecializationAudit(batch, academicYear, period));

            await Promise.allSettled(auditPromises);

            // Fetch Results
            const fetchPromises = [
                pgauditingService.fetchCgpaResults(batch, academicYear, period),
                pgauditingService.fetchSportsResults(batch, academicYear, period),
                pgauditingService.fetchCoreResults(batch, academicYear, period)
            ];

            if (isLiberalEdEligible) {
                fetchPromises.push(pgauditingService.fetchLiberalEducationResults(batch, academicYear, period));
            }
            if (isValueAddedEligible) {
                fetchPromises.push(pgauditingService.fetchValueAddedResults(batch, academicYear, period));
            }
            if (isCapstoneEligible) {
                fetchPromises.push(pgauditingService.fetchCapstoneResults(batch, academicYear, period));
            }
            if (isExperientialEligible) {
                fetchPromises.push(pgauditingService.fetchExperientialLearningResults(batch, academicYear, period));
            }
            if (isElectiveEligible) {
                fetchPromises.push(pgauditingService.fetchElectiveCourseResults(batch, academicYear, period));
            }
            if (isGraduationProjectEligible) {
                fetchPromises.push(pgauditingService.fetchGraduationProjectResults(batch, academicYear, period));
            }

            fetchPromises.push(pgauditingService.fetchSpecializationMajorResults(batch, academicYear, period));
            fetchPromises.push(pgauditingService.fetchSpecializationMinorResults(batch, academicYear, period));
            
            const results = await Promise.allSettled(fetchPromises);
            
            const cgpaRes = results[0];
            const sportsRes = results[1];
            const coreRes = results[2];
            let liberalEdRes = { status: 'rejected' };
            let valueAddedRes = { status: 'rejected' };
            let capstoneRes = { status: 'rejected' };
            let experientialRes = { status: 'rejected' };
            let electiveRes = { status: 'rejected' };
            let graduationProjectRes = { status: 'rejected' };

            let currentIndex = 3;
            if (isLiberalEdEligible) {
                liberalEdRes = results[currentIndex++];
            }
            if (isValueAddedEligible) {
                valueAddedRes = results[currentIndex++];
            }
            if (isCapstoneEligible) {
                capstoneRes = results[currentIndex++];
            }
            if (isExperientialEligible) {
                experientialRes = results[currentIndex++];
            }
            if (isElectiveEligible) {
                electiveRes = results[currentIndex++];
            }
            if (isGraduationProjectEligible) {
                graduationProjectRes = results[currentIndex++];
            }

            const specMajorRes = results[currentIndex++];
            const specMinorRes = results[currentIndex++];

            setAuditData(prev => ({
                ...prev,
                cgpa: {
                    summary: { totalShortfalls: cgpaRes.status === 'fulfilled' ? (cgpaRes.value.stats?.totalShortfalls || 0) : 0 },
                    details: cgpaRes.status === 'fulfilled' ? cgpaRes.value.data : []
                },
                sports: {
                    summary: { totalShortfalls: sportsRes.status === 'fulfilled' ? (sportsRes.value.stats?.totalShortfalls || 0) : 0 },
                    details: sportsRes.status === 'fulfilled' ? sportsRes.value.data : []
                },
                core: {
                    summary: { totalShortfalls: coreRes.status === 'fulfilled' ? (coreRes.value.total || 0) : 0 },
                    details: coreRes.status === 'fulfilled' ? coreRes.value.data : []
                },
                liberalEd: {
                    summary: { totalShortfalls: liberalEdRes.status === 'fulfilled' ? (liberalEdRes.value.total || 0) : 0 },
                    details: liberalEdRes.status === 'fulfilled' ? liberalEdRes.value.data : []
                },

                capstone: {
                    summary: { totalShortfalls: capstoneRes.status === 'fulfilled' ? (capstoneRes.value.total || 0) : 0 },
                    details: capstoneRes.status === 'fulfilled' ? capstoneRes.value.data : []
                },
                experiential: {
                    summary: { totalShortfalls: experientialRes.status === 'fulfilled' ? (experientialRes.value.total || 0) : 0 },
                    details: experientialRes.status === 'fulfilled' ? experientialRes.value.data : []
                },
                elective: {
                    summary: { totalShortfalls: electiveRes.status === 'fulfilled' ? (electiveRes.value.total || 0) : 0 },
                    details: electiveRes.status === 'fulfilled' ? electiveRes.value.data : []
                },
                graduationProject: {
                    summary: { totalShortfalls: graduationProjectRes.status === 'fulfilled' ? (graduationProjectRes.value.total || 0) : 0 },
                    details: graduationProjectRes.status === 'fulfilled' ? graduationProjectRes.value.data : []
                },
                specialization: {
                    summary: { 
                      totalMajorShortfalls: specMajorRes.status === 'fulfilled' ? (specMajorRes.value.total || 0) : 0,
                      totalMinorShortfalls: specMinorRes.status === 'fulfilled' ? (specMinorRes.value.total || 0) : 0
                    },
                    majorDetails: specMajorRes.status === 'fulfilled' ? specMajorRes.value.data : [],
                    minorDetails: specMinorRes.status === 'fulfilled' ? specMinorRes.value.data : []
                },
                valueAdded: {
                    summary: { totalShortfalls: valueAddedRes.status === 'fulfilled' ? (valueAddedRes.value.total || 0) : 0 },
                    details: valueAddedRes.status === 'fulfilled' ? valueAddedRes.value.data : []
                }
            }));
            setHasAuditData(true);
            toast({ title: 'Audit Complete', status: 'success' });
        } catch (error) {
            toast({ title: 'Audit Failed', status: 'error' });
        } finally { setLoading(false); }
    };

    const handleExportExcel = async () => {
        if (!filters.batch || !filters.academicYear) return;
        setIsExporting(true);
        try {
            await pgauditingService.exportAuditToExcel(filters.batch, filters.academicYear, filters.period);
            toast({ title: 'Export Successful', description: 'PG Audit Excel downloaded.', status: 'success', duration: 3000 });
        } catch (error) {
            console.error('[PG Export]', error);
            toast({ title: 'Export Failed', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
        } finally {
            setIsExporting(false);
        }
    };

    const fetchDetailedData = async (type, search = '') => {
        setModalLoading(true);
        try {
            const { batch, academicYear, period } = filters;
            let res;
            if (type === 'cgpa') {
                res = await pgauditingService.fetchCgpaResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'sports') {
                res = await pgauditingService.fetchSportsResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'core') {
                res = await pgauditingService.fetchCoreResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'liberalEd') {
                res = await pgauditingService.fetchLiberalEducationResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'capstone') {
                res = await pgauditingService.fetchCapstoneResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'experiential') {
                res = await pgauditingService.fetchExperientialLearningResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'elective') {
                res = await pgauditingService.fetchElectiveCourseResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'graduationProject') {
                res = await pgauditingService.fetchGraduationProjectResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'specializationMajor') {
                res = await pgauditingService.fetchSpecializationMajorResults(batch, academicYear, period, 1, 1000, search);
            } else if (type === 'specializationMinor') {
                res = await pgauditingService.fetchSpecializationMinorResults(batch, academicYear, period, 1, 1000, search);
            } else {
                setModalLoading(false);
                return;
            }

            setModalContent(prev => ({ ...prev, data: res.data }));
        } catch (error) {
            console.error('Failed to fetch detailed audit data', error);
        } finally {
            setModalLoading(false);
        }
    };

    useEffect(() => {
        if (isModalOpen && modalContent.type) {
            const delayDebounceFn = setTimeout(() => {
                fetchDetailedData(modalContent.type, searchTerm);
            }, 500);
            return () => clearTimeout(delayDebounceFn);
        }
    }, [searchTerm, isModalOpen]);

    const openDetails = (tab) => {
        let detailsData;
        if (tab.id === 'specialization') {
            detailsData = [...(auditData.specialization.majorDetails || []), ...(auditData.specialization.minorDetails || [])];
        }
        else if (tab.id === 'specializationMajor') detailsData = auditData.specialization.majorDetails;
        else if (tab.id === 'specializationMinor') detailsData = auditData.specialization.minorDetails;
        else detailsData = auditData[tab.id]?.details || [];

        setModalContent({
            type: tab.id,
            data: detailsData,
            title: `${tab.name} Shortfalls`,
            color: tab.color
        });
        setSearchTerm('');
        setIsModalOpen(true);
    };

    const formatShortfallDetails = (row, type) => {
        if (type === 'cgpa') return row.cumulative_gpa;
        if (['core', 'liberalEd', 'valueAdded', 'capstone', 'experiential', 'elective', 'graduationProject', 'specializationMajor', 'specializationMinor'].includes(type)) {
            const missing = row.missing_courses?.length > 0 ? `Missing: ${row.missing_courses.join(', ')}` : '';
            const failed = row.failed_courses?.length > 0 ? `Fail: ${row.failed_courses.join(', ')}` : '';
            return [missing, failed].filter(Boolean).join(' | ');
        }
        return row.shortfall_details;
    };

    // UI Components
    const TabCard = ({ tab, index }) => {
        let flagged = 0;
        if (tab.id === 'specialization') flagged = auditData.specialization.summary.totalMajorShortfalls + auditData.specialization.summary.totalMinorShortfalls;
        else flagged = auditData[tab.id]?.summary?.totalShortfalls || 0;
        return (
            <MotionCard
                onClick={() => openDetails(tab)}
                cursor="pointer"
                bg={cardBg}
                shadow="lg"
                borderRadius="xl"
                borderLeft="4px solid"
                borderColor={flagged > 0 ? `${tab.color}.500` : 'green.500'}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.1 }}
                overflow="hidden"
                _hover={{ transform: 'translateY(-2px)', shadow: 'xl' }}
            >
                <CardBody py={6}>
                    <Flex justify="space-between" align="center">
                        <VStack align="start" spacing={2}>
                            <Heading size="sm" color="gray.700" fontWeight="bold">{tab.name}</Heading>
                            <HStack spacing={3} align="center">
                                {flagged > 0 ? (
                                    <Icon as={ExclamationTriangleIcon} boxSize={8} color={`${tab.color}.500`} />
                                ) : (
                                    <Icon as={ClipboardDocumentCheckIcon} boxSize={8} color="green.500" />
                                )}
                                <Text fontSize="4xl" fontWeight="extrabold" color={flagged > 0 ? `${tab.color}.600` : "green.600"}>
                                    {flagged}
                                </Text>
                            </HStack>
                            <Text fontSize="sm" color="gray.600" fontWeight="medium">
                                {flagged > 0 ? 'Shortfall Detected' : 'All Met'}
                            </Text>
                        </VStack>
                        <Box p={4} bg={flagged > 0 ? `${tab.color}.50` : "green.50"} borderRadius="full" color={flagged > 0 ? `${tab.color}.500` : "green.500"}>
                            <Icon as={tab.icon} boxSize={8} />
                        </Box>
                    </Flex>
                </CardBody>
            </MotionCard>
        );
    };

    const CompactTable = ({ data, tab, onViewMore }) => {
        if (!data || data.length === 0) return null;
        const previewData = data.slice(0, 5);

        return (
            <MotionBox
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.3 }}
                overflow="hidden"
            >
                <Card bg={cardBg} borderRadius="xl" overflow="hidden" borderTop="4px solid" borderColor={`${tab.color}.500`} shadow="sm">
                    <CardHeader pb={2} pt={3}>
                        <Flex justify="space-between" align="center">
                            <Heading size="xs" textTransform="uppercase" color="gray.500">{tab.name}</Heading>
                            <Badge colorScheme={tab.color} variant="solid" borderRadius="full" px={2}>{data.length}</Badge>
                        </Flex>
                    </CardHeader>
                    <CardBody p={0}>
                        <Box overflowX="hidden">
                            <Table variant="simple" size="sm" style={{ tableLayout: 'fixed' }}>
                                <Thead bg={`${tab.color}.50`}>
                                    <Tr>
                                        <Th color={`${tab.color}.700`} py={3} w="45%">Student</Th>
                                        <Th color={`${tab.color}.700`} py={3} w="55%">{tab.id === 'cgpa' ? 'GPA' : 'Detail'}</Th>
                                    </Tr>
                                </Thead>
                                <Tbody>
                                    {previewData.map((row, idx) => (
                                        <Tr key={idx} _hover={{ bg: 'gray.50' }}>
                                            <Td py={2} overflow="hidden">
                                                <Box>
                                                    <Text fontWeight="bold" fontSize="xs" isTruncated>{row.student_name}</Text>
                                                    <Text fontSize="10px" color="gray.500" isTruncated>{row.student_id}</Text>
                                                </Box>
                                            </Td>
                                            <Td py={2} overflow="hidden">
                                                <Badge
                                                    colorScheme={tab.id === 'cgpa' ? 'red' : 'orange'}
                                                    variant="subtle"
                                                    fontSize="10px"
                                                    maxW="100%"
                                                    whiteSpace="normal"
                                                    textAlign="left"
                                                >
                                                    {formatShortfallDetails(row, tab.id)}
                                                </Badge>
                                            </Td>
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
                                colorScheme={tab.color}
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
            </MotionBox>
        );
    };

    return (
        <Box p={[2, 4, 6]} pt={[1, 2, 3]} minH="100vh">
            <Card variant="outline" bg={cardBg} overflow="hidden">
                <Box px={[3, 4, 6]} py={4}>
                    <VStack spacing={8} align="stretch">
                        {/* Header & Filters */}
                        <MotionBox initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }}>
                            <Flex direction={{ base: 'column', md: 'row' }} justify="space-between" align="center" gap={6}>
                                <VStack align="start" spacing={1}>
                                    <Text fontSize="3xl" fontWeight="900" bgGradient={gradientText} bgClip="text">
                                        {batchType === 'MSC' ? 'Masters' : 'Postgraduate'} Audit
                                    </Text>
                                    <Text color="gray.500" fontSize="sm">
                                        {batchType === 'MSC' ? 'Masters' : 'Postgraduate'} Degree Progress Surveillance: Focus on flagged students only.
                                    </Text>
                                </VStack>

                                <Card borderRadius="xl" shadow="sm" w={{ base: 'full', md: 'auto' }}>
                                    <CardBody py={4} px={6}>
                                        <Grid templateColumns={{ base: 'repeat(4, 1fr)', md: 'repeat(3, 160px) auto' }} gap={3} align="center">
                                            <Select placeholder="Batch" value={filters.batch} onChange={e => setFilters({ ...filters, batch: e.target.value })} size="md" borderRadius="lg">
                                                {batches.map(b => <option key={b} value={b}>{b}</option>)}
                                            </Select>
                                            <Select placeholder="Academic Year" value={filters.academicYear} onChange={e => setFilters({ ...filters, academicYear: e.target.value })} size="md" borderRadius="lg" isDisabled={!filters.batch}>
                                                {validYears.map(y => <option key={y} value={y}>{y}</option>)}
                                            </Select>
                                            <Select placeholder="Period" value={filters.period} onChange={e => setFilters({ ...filters, period: e.target.value })} size="md" borderRadius="lg" isDisabled={!filters.academicYear}>
                                                {periods.map(p => <option key={p} value={p}>{p}</option>)}
                                            </Select>
                                            <Grid templateColumns={['1fr', '1fr 60px']} gap={2} alignItems="end">
                                                <Button
                                                    onClick={handleRunAudit}
                                                    colorScheme="blue"
                                                    bgGradient="linear(to-r, blue.500, purple.500)"
                                                    _hover={{ bgGradient: 'linear(to-r, blue.600, purple.600)', transform: 'translateY(-1px)' }}
                                                    isLoading={loading}
                                                    leftIcon={<PlayIcon style={{ width: '18px' }} />}
                                                    px={8}
                                                    borderRadius="lg"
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
                                                            onClick={() => toast({ title: 'Coming Soon', status: 'info' })}
                                                            isDisabled={!hasAuditData || loading}
                                                            aria-label="Save Snapshot"
                                                        />
                                                    </Tooltip>
                                                    <Tooltip label="Export to Excel">
                                                        <IconButton
                                                            icon={isExporting ? <Spinner size="xs" /> : <ArrowDownIcon style={{ width: '20px' }} />}
                                                            colorScheme="blue"
                                                            variant="outline"
                                                            onClick={handleExportExcel}
                                                            isDisabled={!hasAuditData || loading || isExporting}
                                                            isLoading={isExporting}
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
                                            <Text fontWeight="semibold">{batchType === 'MSC' ? 'Masters' : 'Postgraduate'}</Text>
                                            <Divider orientation="vertical" h={6} />
                                            <Text fontWeight="bold" color="blue.600">Batch:</Text>
                                            <Badge colorScheme="blue" variant="solid">{filters.batch}</Badge>
                                            <Divider orientation="vertical" h={6} />
                                            <Text fontWeight="bold" color="green.600">Academic Year:</Text>
                                            <Badge colorScheme="green" variant="solid">{filters.academicYear}</Badge>
                                        </HStack>
                                        <Text fontWeight="semibold" color="gray.700">Audit Mode: Surveillance</Text>
                                    </Flex>
                                </MotionBox>
                            )}
                        </AnimatePresence>

                        {/* Dashboard Stats / Tabs Grid */}
                        <Box>
                            {hasAuditData ? (
                                <VStack spacing={10} align="stretch">
                                    {/* Section 1: Summary Cards Grid */}
                                    <Box>
                                        <Grid templateColumns={{ base: "1fr", md: "repeat(2, 1fr)", lg: "repeat(4, 1fr)" }} gap={4}>
                                            {dynamicTabs.map((tab, idx) => (
                                                <TabCard key={tab.id} tab={tab} index={idx} />
                                            ))}
                                        </Grid>
                                    </Box>

                                    <Divider />

                                    {/* Section 2: Detailed Previews Grid */}
                                    <Box>
                                        <Grid templateColumns={{ base: "1fr", md: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" }} gap={6} alignItems="start">
                                            {dynamicTabs.map((tab) => {
                                                if (tab.id === 'specialization') {
                                                    const majorArray = auditData.specialization.majorDetails;
                                                    const minorArray = auditData.specialization.minorDetails;
                                                    return (
                                                        <React.Fragment key={`table-${tab.id}`}>
                                                            {majorArray && majorArray.length > 0 && (
                                                                <Box>
                                                                    <CompactTable
                                                                        data={majorArray}
                                                                        tab={{...tab, id: 'specializationMajor', name: 'Specialization Major', color: 'cyan'}}
                                                                        onViewMore={() => openDetails({id: 'specializationMajor', name: 'Specialization Major', color: 'cyan'})}
                                                                    />
                                                                </Box>
                                                            )}
                                                            {minorArray && minorArray.length > 0 && (
                                                                <Box>
                                                                    <CompactTable
                                                                        data={minorArray}
                                                                        tab={{...tab, id: 'specializationMinor', name: 'Specialization Minor', color: 'blue'}}
                                                                        onViewMore={() => openDetails({id: 'specializationMinor', name: 'Specialization Minor', color: 'blue'})}
                                                                    />
                                                                </Box>
                                                            )}
                                                        </React.Fragment>
                                                    );
                                                }

                                                const dataArray = auditData[tab.id].details;
                                                return dataArray && dataArray.length > 0 ? (
                                                    <Box key={`table-${tab.id}`}>
                                                        <CompactTable
                                                            data={dataArray}
                                                            tab={tab}
                                                            onViewMore={() => openDetails(tab)}
                                                        />
                                                    </Box>
                                                ) : null;
                                            })}
                                        </Grid>
                                    </Box>
                                </VStack>
                            ) : (
                                <MotionBox initial={{ opacity: 0 }} animate={{ opacity: 1 }} py={20} textAlign="center" color="gray.400">
                                    <VStack spacing={4}>
                                        <ChartBarIcon style={{ width: 48 }} />
                                        <Text fontSize="xl" fontWeight="medium">No shortfalls detected yet.</Text>
                                        <Text fontSize="sm">Run an audit to scan for flagged students.</Text>
                                    </VStack>
                                </MotionBox>
                            )}
                        </Box>
                    </VStack>
                </Box>
            </Card>

            {/* Details Modal */}
            <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} size="5xl" isCentered scrollBehavior="inside">
                <ModalOverlay />
                <ModalContent borderRadius="2xl" maxH="85vh" shadow="2xl">
                    <ModalHeader borderBottomWidth="1px" borderColor={`${modalContent.color}.100`} bg={`${modalContent.color}.50`}>
                        <Flex align="center">
                            <Icon as={ExclamationTriangleIcon} color={`${modalContent.color}.500`} mr={3} />
                            {modalContent.title}
                            {modalLoading && <Spinner size="sm" ml={4} color={`${modalContent.color}.500`} />}
                        </Flex>
                    </ModalHeader>
                    <ModalCloseButton />
                    <ModalBody p={6} overflowY="auto">
                        <VStack spacing={6} align="stretch">
                            <InputGroup>
                                <InputLeftElement><MagnifyingGlassIcon style={{ width: '20px' }} color="gray.400" /></InputLeftElement>
                                <Input
                                    placeholder="Search by student name or ID..."
                                    value={searchTerm}
                                    onChange={e => setSearchTerm(e.target.value)}
                                    borderRadius="full"
                                    bg="white"
                                    border="1px solid"
                                    borderColor="gray.200"
                                    _focus={{ borderColor: `${modalContent.color}.400`, boxShadow: `0 0 0 1px ${modalContent.color}.400` }}
                                />
                            </InputGroup>

                            <Box overflowX="auto" borderRadius="xl" border="1px solid" borderColor="gray.100" shadow="sm">
                                <Table variant="simple" size="sm">
                                    <Thead bg="gray.50">
                                        <Tr>
                                            <Th>Student Name</Th>
                                            <Th>Student ID</Th>
                                            <Th>Academic Year</Th>
                                            <Th>Period</Th>
                                            <Th>{modalContent.type === 'cgpa' ? 'GPA' : 'Details'}</Th>
                                            <Th>Audit Date</Th>
                                        </Tr>
                                    </Thead>
                                    <Tbody>
                                        {modalContent.data?.length > 0 ? (
                                            modalContent.data.map((row, idx) => (
                                                <Tr key={row.student_id + idx} _hover={{ bg: 'gray.50' }}>
                                                    <Td fontWeight="bold" color="gray.700">{row.student_name}</Td>
                                                    <Td><Badge variant="outline" colorScheme="gray">{row.student_id}</Badge></Td>
                                                    <Td>{row.academic_year}</Td>
                                                    <Td><Badge colorScheme="purple" variant="subtle">{row.period}</Badge></Td>
                                                    <Td>
                                                        <Badge
                                                            colorScheme={modalContent.type === 'cgpa' ? (parseFloat(row.cumulative_gpa) < 5 ? "red" : "green") : "orange"}
                                                            variant={modalContent.type === 'cgpa' ? "solid" : "subtle"}
                                                            fontSize="xs"
                                                            maxW="300px"
                                                            whiteSpace="normal"
                                                            borderRadius="md"
                                                            px={2}
                                                        >
                                                            {formatShortfallDetails(row, modalContent.type)}
                                                        </Badge>
                                                    </Td>
                                                    <Td fontSize="xs" color="gray.500">
                                                        {row.audit_date ? new Date(row.audit_date).toLocaleDateString() : 'N/A'}
                                                    </Td>
                                                </Tr>
                                            ))
                                        ) : (
                                            <Tr>
                                                <Td colSpan={6} textAlign="center" py={10} color="gray.400">
                                                    {modalLoading ? <Spinner size="md" /> : "No records matching your search."}
                                                </Td>
                                            </Tr>
                                        )}
                                    </Tbody>
                                </Table>
                            </Box>
                        </VStack>
                    </ModalBody>
                </ModalContent>
            </Modal>
        </Box>
    );
};

export default PgAuditingConsole;
