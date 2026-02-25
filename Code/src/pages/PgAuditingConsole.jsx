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
    ArrowDownTrayIcon,
    DocumentArrowUpIcon,
    GlobeAltIcon,
    BeakerIcon,
    PencilSquareIcon,
    SparklesIcon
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
    const [hasAuditData, setHasAuditData] = useState(false);

    const [auditData, setAuditData] = useState({
        cgpa: { summary: { totalShortfalls: 0 }, details: [] },
        sports: { summary: { totalShortfalls: 0 }, details: [] },
        liberalEd: { summary: { totalShortfalls: 0 }, details: [] },
        capstone: { summary: { totalShortfalls: 0 }, details: [] },
        core: { summary: { totalShortfalls: 0 }, details: [] },
        experiential: { summary: { totalShortfalls: 0 }, details: [] },
        specialization: { summary: { totalShortfalls: 0 }, details: [] },
        graduationProject: { summary: { totalShortfalls: 0 }, details: [] },
        elective: { summary: { totalShortfalls: 0 }, details: [] }
    });

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalContent, setModalContent] = useState({ type: '', data: null, title: '', color: 'gray' });

    // Search states for modals
    const [searchTerm, setSearchTerm] = useState('');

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
                { id: 'capstone', name: 'Capstone Courses', icon: AcademicCapIcon, color: 'blue' },
                { id: 'core', name: 'Core Courses', icon: BuildingLibraryIcon, color: 'teal' },
                { id: 'experiential', name: 'Experiential Learning', icon: BeakerIcon, color: 'orange' },
                { id: 'specialization', name: 'Specialization', icon: SparklesIcon, color: 'pink' },
                { id: 'sports', name: 'Sports', icon: TrophyIcon, color: 'orange' },
                { id: 'cgpa', name: 'CGPA', icon: ChartBarIcon, color: 'red' }
            ],
            'PGC': [
                { id: 'liberalEd', name: 'Liberal Education', icon: GlobeAltIcon, color: 'purple' },
                { id: 'capstone', name: 'Capstone Courses', icon: AcademicCapIcon, color: 'blue' },
                { id: 'core', name: 'Core Courses', icon: BuildingLibraryIcon, color: 'teal' },
                { id: 'experiential', name: 'Experiential Learning', icon: BeakerIcon, color: 'orange' },
                { id: 'specialization', name: 'Specialization', icon: SparklesIcon, color: 'pink' },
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
                { id: 'experiential', name: 'Experiential Learning', icon: BeakerIcon, color: 'orange' },
                { id: 'specialization', name: 'Specialization', icon: SparklesIcon, color: 'pink' },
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

            // Trigger CGPA and Sports (which are implemented)
            await Promise.allSettled([
                pgauditingService.runCgpaAudit(batch, academicYear, period),
                pgauditingService.runSportsAudit(batch, academicYear, period)
            ]);

            // Fetch Results
            const [cgpaRes, sportsRes] = await Promise.allSettled([
                pgauditingService.fetchCgpaResults(batch, academicYear, period),
                pgauditingService.fetchSportsResults(batch, academicYear, period)
            ]);

            setAuditData(prev => ({
                ...prev,
                cgpa: {
                    summary: { totalShortfalls: cgpaRes.status === 'fulfilled' ? cgpaRes.value.stats.totalShortfalls : 0 },
                    details: cgpaRes.status === 'fulfilled' ? cgpaRes.value.data : []
                },
                sports: {
                    summary: { totalShortfalls: sportsRes.status === 'fulfilled' ? sportsRes.value.stats.totalShortfalls : 0 },
                    details: sportsRes.status === 'fulfilled' ? sportsRes.value.data : []
                }
            }));
            setHasAuditData(true);
            toast({ title: 'Audit Complete', status: 'success' });
        } catch (error) {
            toast({ title: 'Audit Failed', status: 'error' });
        } finally { setLoading(false); }
    };

    const openDetails = (tab) => {
        setModalContent({
            type: tab.id,
            data: auditData[tab.id].details,
            title: `${tab.name} Shortfalls`,
            color: tab.color
        });
        setSearchTerm('');
        setIsModalOpen(true);
    };

    // UI Components
    const TabCard = ({ tab, index }) => (
        <MotionCard
            onClick={() => openDetails(tab)}
            cursor="pointer"
            bg={cardBg}
            shadow="md"
            borderRadius="xl"
            borderLeft="4px solid"
            borderColor={auditData[tab.id].summary.totalShortfalls > 0 ? `${tab.color}.500` : 'green.500'}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            _hover={{ transform: 'translateY(-4px)', shadow: 'xl' }}
            h="120px"
        >
            <CardBody py={4}>
                <Flex justify="space-between" align="center">
                    <VStack align="start" spacing={1}>
                        <Text fontSize="xs" fontWeight="bold" color="gray.500" textTransform="uppercase">{tab.name}</Text>
                        <HStack spacing={2}>
                            <Icon as={auditData[tab.id].summary.totalShortfalls > 0 ? ExclamationTriangleIcon : CheckCircleIcon}
                                color={auditData[tab.id].summary.totalShortfalls > 0 ? `${tab.color}.500` : 'green.500'} boxSize={6} />
                            <Text fontSize="3xl" fontWeight="bold">{auditData[tab.id].summary.totalShortfalls}</Text>
                        </HStack>
                    </VStack>
                    <Box p={3} bg={`${tab.color}.50`} borderRadius="full" color={`${tab.color}.500`}>
                        <Icon as={tab.icon} boxSize={6} />
                    </Box>
                </Flex>
            </CardBody>
        </MotionCard>
    );

    return (
        <Box p={[4, 6, 8]} bg={pageBg} minH="100vh">
            <VStack spacing={8} align="stretch">
                {/* Header & Filters */}
                <MotionBox initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }}>
                    <Flex direction={{ base: 'column', md: 'row' }} justify="space-between" align="center" gap={6}>
                        <VStack align="start" spacing={1}>
                            <Text fontSize="3xl" fontWeight="900" bgGradient={gradientText} bgClip="text">
                                PG Auditing Console
                            </Text>
                            <Text color="gray.500" fontSize="sm">
                                Postgraduate Degree Progress Surveillance: Focus on flagged students only.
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
                                    <Text fontWeight="semibold">Postgraduate</Text>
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
                        <VStack spacing={6} align="stretch">
                            {/* Row 1: Ceil of length / 2 */}
                            <Grid templateColumns={{ base: "1fr", md: `repeat(${Math.ceil(dynamicTabs.length / 2)}, 1fr)` }} gap={6}>
                                {dynamicTabs.slice(0, Math.ceil(dynamicTabs.length / 2)).map((tab, idx) => (
                                    <TabCard key={tab.id} tab={tab} index={idx} />
                                ))}
                            </Grid>
                            {/* Row 2: Remainder, centered and sized to match Row 1 width */}
                            {dynamicTabs.length > Math.ceil(dynamicTabs.length / 2) && (
                                <Flex gap={6} justify="center" wrap="nowrap">
                                    {dynamicTabs.slice(Math.ceil(dynamicTabs.length / 2)).map((tab, idx) => (
                                        <Box key={tab.id} flex={1} maxW={`${100 / Math.ceil(dynamicTabs.length / 2)}%`}>
                                            <TabCard tab={tab} index={idx + Math.ceil(dynamicTabs.length / 2)} />
                                        </Box>
                                    ))}
                                    {/* Invisible spacers to keep Row 2 items aligned with Row 1 grid if there are fewer items */}
                                    {Array.from({ length: Math.ceil(dynamicTabs.length / 2) - dynamicTabs.slice(Math.ceil(dynamicTabs.length / 2)).length }).map((_, i) => (
                                        <Box key={`spacer-${i}`} flex={1} visibility="hidden" />
                                    ))}
                                </Flex>
                            )}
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

            {/* Details Modal */}
            <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} size="5xl">
                <ModalOverlay backdropFilter="blur(4px)" />
                <ModalContent borderRadius="2xl">
                    <ModalHeader borderBottomWidth="1px" borderColor={`${modalContent.color}.100`} bg={`${modalContent.color}.50`}>
                        <Flex align="center">
                            <Icon as={ExclamationTriangleIcon} color={`${modalContent.color}.500`} mr={3} />
                            {modalContent.title}
                        </Flex>
                    </ModalHeader>
                    <ModalCloseButton />
                    <ModalBody p={6}>
                        <VStack spacing={6} align="stretch">
                            <InputGroup>
                                <InputLeftElement><MagnifyingGlassIcon style={{ width: '20px' }} color="gray.400" /></InputLeftElement>
                                <Input placeholder="Filter students by name or ID..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} borderRadius="full" />
                            </InputGroup>

                            <Box overflowX="auto" borderRadius="xl" border="1px solid" borderColor="gray.100">
                                <Table variant="simple" size="sm">
                                    <Thead bg="gray.50">
                                        <Tr>
                                            <Th>Student Name</Th>
                                            <Th>Student ID</Th>
                                            <Th>Academic Year</Th>
                                            <Th>Period</Th>
                                            {modalContent.type === 'cgpa' ? <Th>GPA</Th> : <Th>Details</Th>}
                                            <Th>Audit Date</Th>
                                        </Tr>
                                    </Thead>
                                    <Tbody>
                                        {modalContent.data?.filter(d =>
                                            d.student_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                            d.student_id.toLowerCase().includes(searchTerm.toLowerCase())
                                        ).map((row, idx) => (
                                            <Tr key={idx}>
                                                <Td fontWeight="bold">{row.student_name}</Td>
                                                <Td><Badge variant="outline">{row.student_id}</Badge></Td>
                                                <Td>{row.academic_year}</Td>
                                                <Td><Badge colorScheme="purple">{row.period}</Badge></Td>
                                                <Td>
                                                    {modalContent.type === 'cgpa' ? (
                                                        <Badge colorScheme="red" fontSize="md">{row.cumulative_gpa}</Badge>
                                                    ) : (
                                                        <Text fontSize="xs">{row.shortfall_details}</Text>
                                                    )}
                                                </Td>
                                                <Td fontSize="xs" color="gray.500">{new Date(row.audit_date).toLocaleDateString()}</Td>
                                            </Tr>
                                        ))}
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
