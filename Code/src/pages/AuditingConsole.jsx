import React, { useState, useEffect } from 'react';
import {
    Box,
    Flex,
    Text,
    Grid,
    GridItem,
    Select,
    Button,
    Tabs,
    TabList,
    TabPanels,
    Tab,
    TabPanel,
    Table,
    Thead,
    Tbody,
    Tr,
    Th,
    Td,
    Badge,
    Card,
    CardBody,
    Stat,
    StatLabel,
    StatNumber,
    StatHelpText,
    useColorModeValue,
    Skeleton,
    Icon,
    Collapse,
    VStack
} from '@chakra-ui/react';
import { motion, AnimatePresence } from 'framer-motion';
import { auditingService } from '../services/auditingService';
import {
    ClipboardDocumentCheckIcon,
    AcademicCapIcon,
    TrophyIcon,
    ExclamationTriangleIcon,
    PlayIcon
} from '@heroicons/react/24/outline'; // Using same icon set as Sidebar

const MotionBox = motion(Box);
const MotionTr = motion(Tr);

const AuditingConsole = () => {
    // --- State ---
    const [batches, setBatches] = useState([]);
    const [validYears, setValidYears] = useState([]);
    const [periods, setPeriods] = useState([]);

    const [filters, setFilters] = useState({
        batch: '',
        academicYear: '',
        period: ''
    });

    const [loading, setLoading] = useState(false);
    const [results, setResults] = useState(null);

    // --- Theme Colors ---
    const cardBg = useColorModeValue('white', 'gray.800');
    const pageBg = useColorModeValue('gray.50', 'gray.900');
    const gradientText = useColorModeValue('linear(to-r, blue.600, purple.600)', 'linear(to-r, blue.200, purple.200)');
    const borderColor = useColorModeValue('gray.200', 'gray.700');

    // --- Effects ---

    // Load Batches on Mount
    useEffect(() => {
        loadBatches();
    }, []);

    // Load Years on Batch Change
    useEffect(() => {
        if (filters.batch) {
            loadYears();
        } else {
            setValidYears([]);
            setPeriods([]);
        }
    }, [filters.batch]);

    // --- Socket Listener ---
    // Socket listener removed in favor of manual static fetch to prevent flickering

    // Load Periods on Year Change
    useEffect(() => {
        if (filters.batch && filters.academicYear) {
            loadPeriods();
        } else {
            setPeriods([]);
        }
    }, [filters.academicYear]);

    // --- Handlers ---
    const loadBatches = async () => {
        try {
            const data = await auditingService.getUniqueBatches();
            setBatches(data);
        } catch (error) {
            console.error("Failed to load batches", error);
        }
    };

    const loadYears = async () => {
        try {
            const data = await auditingService.getValidAcademicYears(filters.batch);
            setValidYears(data);
            // Reset dependent filters if year is now invalid? No, just keep selection or reset if not in list.
            // Simpler to just reset:
            setFilters(prev => ({ ...prev, academicYear: '', period: '' }));
        } catch (error) {
            console.error("Failed to load years", error);
        }
    };

    const loadPeriods = async () => {
        try {
            const data = await auditingService.getValidPeriods(filters.batch, filters.academicYear);
            setPeriods(data);
            setFilters(prev => ({ ...prev, period: '' }));
        } catch (error) {
            console.error("Failed to load periods", error);
        }
    };

    const handleRunAudit = async () => {
        if (!filters.batch || !filters.academicYear) return;
        setLoading(true);
        // Do NOT clear results immediately to avoid flicker, just show loading state if desired, or overlay.
        // Actually user complained about flicker, so maybe keep old data until new data arrives?
        // But "Run Audit" implies a fresh check. A spinner is fine.
        setResults(null);

        try {
            const { batch, academicYear, period } = filters;

            // 1. Trigger Audits (Fire and forget? No, wait for completion to ensure DB is updated)
            await Promise.all([
                auditingService.runUokAudit(batch, academicYear, period),
                auditingService.runSportsAudit(batch, academicYear, period),
                auditingService.runCgpaAudit(batch, academicYear, period)
            ]);

            // 2. Fetch Latest Data
            const [uokRes, sportsRes, cgpaRes] = await Promise.all([
                auditingService.fetchUokResults(batch, academicYear),
                auditingService.fetchSportsResults(batch, academicYear, period),
                auditingService.fetchCgpaResults(batch, academicYear, period)
            ]);

            // 3. Adapt to UI State Format
            // UoK data needs grouping by uok_name for the detailed view
            const uokDetails = {};
            uokRes.data.forEach(item => {
                if (!uokDetails[item.uok_name]) uokDetails[item.uok_name] = [];
                uokDetails[item.uok_name].push(item);
            });

            const formattedResults = {
                summary: {
                    uok: uokRes.stats.byCategory, // Map of counts
                    sports: sportsRes.stats.totalShortfalls,
                    cgpa: cgpaRes.stats.totalShortfalls
                },
                details: {
                    uok: uokDetails,
                    sports: sportsRes.data,
                    cgpa: cgpaRes.data
                }
            };

            setResults(formattedResults);

        } catch (error) {
            console.error("Audit run failed", error);
            // Add toast or error state here
        } finally {
            setLoading(false);
        }
    };

    // --- Render Helpers ---

    const renderStatCard = (title, count, icon, colorScheme) => (
        <Card
            bg={cardBg}
            boxShadow="lg"
            borderRadius="xl"
            borderLeft="4px solid"
            borderColor={`${colorScheme}.500`}
            overflow="hidden"
            position="relative"
        >
            <CardBody>
                <Flex justifyContent="space-between" alignItems="center">
                    <Stat>
                        <StatLabel fontSize="sm" color="gray.500" fontWeight="bold" textTransform="uppercase" letterSpacing="wide">
                            {title}
                        </StatLabel>
                        <Flex alignItems="baseline" mt={2}>
                            <StatNumber fontSize="3xl" fontWeight="800" color={`${colorScheme}.600`}>
                                {count}
                            </StatNumber>
                            <StatHelpText ml={2} mb={0} fontSize="xs" color="gray.400">
                                Shortfalls
                            </StatHelpText>
                        </Flex>
                    </Stat>
                    <Box p={3} bg={`${colorScheme}.50`} borderRadius="full" color={`${colorScheme}.500`}>
                        <Icon as={icon} boxSize={6} />
                    </Box>
                </Flex>
                {/* Decorative background blob */}
                <Box
                    position="absolute"
                    top="-20%"
                    right="-10%"
                    width="100px"
                    height="100px"
                    bg={`${colorScheme}.100`}
                    borderRadius="full"
                    filter="blur(40px)"
                    opacity={0.5}
                    zIndex={0}
                />
            </CardBody>
        </Card>
    );

    const renderTable = (data, columns, emptyMsg = "No shortfalls detected.") => (
        <Box overflowX="auto" borderRadius="xl" border="1px solid" borderColor={borderColor}>
            <Table variant="simple" bg={cardBg}>
                <Thead bg={useColorModeValue('gray.50', 'gray.700')}>
                    <Tr>
                        {columns.map((col, idx) => (
                            <Th key={idx} textTransform="uppercase" fontSize="xs" letterSpacing="wider" color="gray.500">
                                {col}
                            </Th>
                        ))}
                    </Tr>
                </Thead>
                <Tbody>
                    <AnimatePresence>
                        {(!data || data.length === 0) ? (
                            <Tr>
                                <Td colSpan={columns.length} textAlign="center" py={8} color="gray.400">
                                    <Flex direction="column" align="center" gap={2}>
                                        <Icon as={ClipboardDocumentCheckIcon} boxSize={8} />
                                        <Text>{emptyMsg}</Text>
                                    </Flex>
                                </Td>
                            </Tr>
                        ) : (
                            data.map((row, idx) => (
                                <MotionTr
                                    key={idx}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: idx * 0.05 }}
                                    _hover={{ bg: useColorModeValue('gray.50', 'gray.700') }}
                                >
                                    {columns.map((col, cIdx) => (
                                        <Td key={cIdx} fontSize="sm" fontWeight={cIdx === 0 ? "medium" : "normal"}>
                                            {row[col.toLowerCase().replace(/ /g, '_')] || // Basic mapping attempt
                                                // Custom Rendering logic based on column name often needed
                                                (col === 'Student Name' ? <Text fontWeight="bold">{row.student_name}</Text> :
                                                    col === 'Student ID' ? <Badge variant="subtle" colorScheme="gray">{row.student_id}</Badge> :
                                                        col === 'Batch' ? row.batch :
                                                            col === 'Term/Period' ? <Badge colorScheme="purple">{row.period || row.academic_year}</Badge> :
                                                                col === 'UoK Category' ? <Badge colorScheme="teal" variant="outline">{row.uok_name}</Badge> : // Special for UoK list
                                                                    col === 'Status' ? <Badge colorScheme="red">Shortfall</Badge> :
                                                                        col === 'Details' ? (row.shortfall_details || (row.count_passed !== undefined ? `${row.count_passed} Passes` : row.cumulative_gpa)) :
                                                                            '-')
                                            }
                                        </Td>
                                    ))}
                                </MotionTr>
                            ))
                        )}
                    </AnimatePresence>
                </Tbody>
            </Table>
        </Box>
    );

    return (
        <Box minH="100vh" bg={pageBg} p={[4, 6, 8]}>
            {/* Header */}
            <MotionBox
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                mb={8}
            >
                <Flex justify="space-between" align="center" direction={['column', 'column', 'row']} gap={4}>
                    <Box>
                        <Text
                            fontSize="3xl"
                            fontWeight="900"
                            bgGradient={gradientText}
                            bgClip="text"
                            letterSpacing="tight"
                        >
                            Auditing Console
                        </Text>
                        <Text color="gray.500" fontSize="sm" mt={1}>
                            Real-time degree progress verification and shortfall detection system.
                        </Text>
                    </Box>

                    {/* Filters Bar */}
                    <Card borderRadius="xl" shadow="sm" width={['100%', '100%', 'auto']}>
                        <CardBody py={3} px={4}>
                            <Flex gap={3} direction={['column', 'row']} align="center">
                                <Select
                                    placeholder="Select Batch"
                                    size="md"
                                    variant="filled"
                                    borderRadius="lg"
                                    value={filters.batch}
                                    onChange={(e) => setFilters(prev => ({ ...prev, batch: e.target.value }))}
                                    width={['100%', '180px']}
                                >
                                    {batches.map(b => (
                                        <option key={b} value={b}>{b}</option>
                                    ))}
                                </Select>

                                <Select
                                    placeholder="Academic Year"
                                    size="md"
                                    variant="filled"
                                    borderRadius="lg"
                                    value={filters.academicYear}
                                    onChange={(e) => setFilters(prev => ({ ...prev, academicYear: e.target.value }))}
                                    isDisabled={!filters.batch}
                                    width={['100%', '180px']}
                                >
                                    {validYears.map(y => (
                                        <option key={y} value={y}>{y}</option>
                                    ))}
                                </Select>

                                <Select
                                    placeholder="Term / Period"
                                    size="md"
                                    variant="filled"
                                    borderRadius="lg"
                                    value={filters.period}
                                    onChange={(e) => setFilters(prev => ({ ...prev, period: e.target.value }))}
                                    isDisabled={!filters.academicYear}
                                    width={['100%', '180px']}
                                >
                                    {periods.map(p => (
                                        <option key={p} value={p}>{p}</option>
                                    ))}
                                </Select>

                                <Button
                                    leftIcon={<PlayIcon style={{ width: '20px' }} />}
                                    colorScheme="blue"
                                    onClick={handleRunAudit}
                                    isLoading={loading}
                                    loadingText="Auditing..."
                                    isDisabled={!filters.batch || !filters.academicYear}
                                    borderRadius="lg"
                                    px={6}
                                >
                                    Run Audit
                                </Button>
                            </Flex>
                        </CardBody>
                    </Card>
                </Flex>
            </MotionBox>

            {/* Main Content */}
            <AnimatePresence node="wait">
                {results ? (
                    <MotionBox
                        key="results"
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.3 }}
                    >
                        {/* Stats Overview */}
                        <Grid templateColumns={['1fr', 'repeat(3, 1fr)']} gap={6} mb={8}>
                            <GridItem>
                                {renderStatCard("UoK Shortfalls", Object.values(results.summary.uok).reduce((a, b) => a + b, 0), AcademicCapIcon, "purple")}
                            </GridItem>
                            <GridItem>
                                {renderStatCard("Sports Shortfalls", results.summary.sports, TrophyIcon, "orange")}
                            </GridItem>
                            <GridItem>
                                {renderStatCard("CGPA Risk", results.summary.cgpa, ExclamationTriangleIcon, "red")}
                            </GridItem>
                        </Grid>

                        {/* Detailed Tables */}
                        <Card borderRadius="xl" boxShadow="lg" bg={cardBg} overflow="hidden">
                            <Tabs isFitted variant="enclosed-colored" colorScheme="blue" size="lg">
                                <TabList borderBottom="1px solid" borderColor={borderColor}>
                                    <Tab _selected={{ color: 'blue.600', bg: 'blue.50', borderBottomColor: 'blue.600' }} fontWeight="bold">UoK Details</Tab>
                                    <Tab _selected={{ color: 'orange.600', bg: 'orange.50', borderBottomColor: 'orange.600' }} fontWeight="bold">Sports Details</Tab>
                                    <Tab _selected={{ color: 'red.600', bg: 'red.50', borderBottomColor: 'red.600' }} fontWeight="bold">CGPA Details</Tab>
                                </TabList>
                                <TabPanels p={0}>
                                    {/* UoK Panel */}
                                    <TabPanel p={0}>
                                        {/* Check if no UoK issues */}
                                        {Object.keys(results.details.uok).length === 0 ? (
                                            <Flex align="center" justify="center" p={12} direction="column" gap={3} color="green.500">
                                                <ClipboardDocumentCheckIcon style={{ width: 48 }} />
                                                <Text fontSize="lg" fontWeight="semibold">All UoK requirements met!</Text>
                                            </Flex>
                                        ) : (
                                            <VStack align="stretch" spacing={4} p={6}>
                                                {/* We separate tables per UoK category if needed, or grouped */}
                                                {Object.entries(results.details.uok).map(([uokName, students]) => (
                                                    <Box key={uokName}>
                                                        <Text fontSize="md" fontWeight="bold" mb={3} color="purple.700" display="flex" alignItems="center">
                                                            <Box w={2} h={2} bg="purple.400" borderRadius="full" mr={2} />
                                                            {uokName}
                                                        </Text>
                                                        {renderTable(
                                                            students.map(s => ({ ...s, uok_name: uokName })),
                                                            ['Student Name', 'Student ID', 'Batch', 'Term/Period', 'Details']
                                                        )}
                                                    </Box>
                                                ))}
                                            </VStack>
                                        )}
                                    </TabPanel>

                                    {/* Sports Panel */}
                                    <TabPanel p={6}>
                                        {renderTable(
                                            results.details.sports,
                                            ['Student Name', 'Student ID', 'Batch', 'Term/Period', 'Details']
                                        )}
                                    </TabPanel>

                                    {/* CGPA Panel */}
                                    <TabPanel p={6}>
                                        {renderTable(
                                            results.details.cgpa,
                                            ['Student Name', 'Student ID', 'Batch', 'Term/Period', 'Details']
                                        )}
                                    </TabPanel>
                                </TabPanels>
                            </Tabs>
                        </Card>

                    </MotionBox>
                ) : (
                    <MotionBox
                        key="empty"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        py={20}
                        textAlign="center"
                        color="gray.400"
                    >
                        {loading ? (
                            <VStack spacing={4}>
                                <Skeleton height="20px" width="300px" borderRadius="full" />
                                <Skeleton height="200px" width="100%" borderRadius="xl" />
                            </VStack>
                        ) : (
                            <Flex direction="column" align="center" gap={4}>
                                <Box p={6} bg="blue.50" borderRadius="full" color="blue.400">
                                    <PlayIcon style={{ width: 48 }} />
                                </Box>
                                <Text fontSize="xl" fontWeight="medium" color="gray.500">
                                    Ready to audit. Select filters above and click Run.
                                </Text>
                            </Flex>
                        )}
                    </MotionBox>
                )}
            </AnimatePresence>
        </Box>
    );
};

export default AuditingConsole;
