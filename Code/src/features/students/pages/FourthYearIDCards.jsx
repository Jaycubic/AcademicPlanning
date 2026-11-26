// src/pages/FourthYearIDCards.jsx
import { useState, useEffect, useRef } from 'react';
import {
    Box,
    Table,
    Thead,
    Tbody,
    Tr,
    Th,
    Td,
    IconButton,
    VStack,
    Flex,
    Text,
    Card,
    useToast,
    useColorModeValue,
    Input,
    InputGroup,
    InputLeftElement,
    Stack,
    Select,
    Spinner,
    Tooltip,
    HStack,
    Modal,
    ModalOverlay,
    ModalContent,
    ModalHeader,
    ModalCloseButton,
    ModalBody,
    ModalFooter,
    Button,
    Image,
    Icon,
    Checkbox,
    Badge,
    Tabs,
    TabList,
    Tab,
    TabPanels,
    TabPanel,
    FormControl,
    FormLabel,
} from '@chakra-ui/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    MagnifyingGlassIcon,
    UserIcon,
    CameraIcon,
    ArrowDownTrayIcon,
    CloudArrowUpIcon,
    CalendarDaysIcon,
} from '@heroicons/react/24/outline';
import fourthYearIdCardService from '../services/fourthYearIdCardService';
import idCardService from '../../../services/idCardService';
import studentInfoService from '../../../services/studentInfoService';
import { format } from 'date-fns';

function FourthYearIDCards() {
    const user = JSON.parse(localStorage.getItem('user'));
    const [students, setStudents] = useState([]);
    const [totalCount, setTotalCount] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [filters, setFilters] = useState({ search: '', gender: '' });
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalStudent, setModalStudent] = useState(null);
    const [photoError, setPhotoError] = useState(false);
    const [photoUrl, setPhotoUrl] = useState(null);
    const [selectedStudents, setSelectedStudents] = useState([]);
    const [completedStudents, setCompletedStudents] = useState([]);
    const [isGenerating, setIsGenerating] = useState(false);
    const [isImporting, setIsImporting] = useState(false);
    const [pdfPath, setPdfPath] = useState(null);

    // Validity modal state
    const [isValidityModalOpen, setIsValidityModalOpen] = useState(false);
    const [validityBatch, setValidityBatch] = useState('');
    const [validityDate, setValidityDate] = useState('');
    const [validityStudentId, setValidityStudentId] = useState('');
    const [isUpdatingValidity, setIsUpdatingValidity] = useState(false);

    const toast = useToast();
    const fileInputRef = useRef(null);

    const bgColor = useColorModeValue('white', 'gray.800');
    const textColor = useColorModeValue('gray.600', 'gray.300');
    const borderColor = useColorModeValue('gray.200', 'gray.600');
    const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

    // Load completed students from local storage (separate key from regular IDs)
    useEffect(() => {
        const completed = JSON.parse(localStorage.getItem('completedStudents_4thYear')) || [];
        setCompletedStudents(completed);
    }, []);

    // Fetch data
    useEffect(() => {
        const fetchData = async () => {
            setIsLoading(true);
            try {
                const [studentsData, total] = await Promise.all([
                    fourthYearIdCardService.getStudents(currentPage, filters),
                    fourthYearIdCardService.getTotalCount(filters),
                ]);
                setStudents(studentsData || []);
                setTotalCount(total || 0);
                setTotalPages(Math.max(1, Math.ceil((total || 0) / 100)));
            } catch (error) {
                toast({
                    title: 'Error loading data',
                    description: error.message,
                    status: 'error',
                    duration: 3000,
                });
            } finally {
                setIsLoading(false);
            }
        };
        fetchData();
    }, [currentPage, filters.search, filters.gender]);

    // ── Import from Google Sheet ─────────────────────────────────────────────
    const handleImport = async () => {
        setIsImporting(true);
        try {
            const result = await fourthYearIdCardService.importFromSheet();
            toast({
                title: 'Import Successful',
                description: result.message || `${result.count} records imported`,
                status: 'success',
                duration: 4000,
            });
            // Refresh table after import
            setCurrentPage(1);
            const [studentsData, total] = await Promise.all([
                fourthYearIdCardService.getStudents(1, filters),
                fourthYearIdCardService.getTotalCount(filters),
            ]);
            setStudents(studentsData || []);
            setTotalCount(total || 0);
            setTotalPages(Math.max(1, Math.ceil((total || 0) / 100)));
            setSelectedStudents([]);
            setPdfPath(null);
        } catch (error) {
            toast({
                title: 'Import Failed',
                description: error.message,
                status: 'error',
                duration: 5000,
            });
        } finally {
            setIsImporting(false);
        }
    };

    // ── Selection ────────────────────────────────────────────────────────────
    const handleSelectStudent = (studentCvueNo) => {
        setSelectedStudents(prev =>
            prev.includes(studentCvueNo)
                ? prev.filter(id => id !== studentCvueNo)
                : [...prev, studentCvueNo]
        );
    };

    const handleSelectAll = () => {
        if (selectedStudents.length === students.length) {
            setSelectedStudents([]);
        } else {
            setSelectedStudents(students.map(s => s.StudentCvueNo).filter(id => id != null));
        }
    };

    const handleSelectFirstFive = () => {
        const firstFiveIds = students.slice(0, 5).map(s => s.StudentCvueNo).filter(id => id != null);
        if (
            selectedStudents.length === firstFiveIds.length &&
            firstFiveIds.every(id => selectedStudents.includes(id))
        ) {
            setSelectedStudents([]);
        } else {
            setSelectedStudents(firstFiveIds);
        }
    };

    // ── PDF generation ───────────────────────────────────────────────────────
    const handleGeneratePDF = async () => {
        if (selectedStudents.length === 0) {
            toast({ title: 'Error', description: 'No students selected', status: 'error', duration: 3000 });
            return;
        }
        const validIds = selectedStudents.filter(id => id != null && !isNaN(parseInt(id, 10)));
        if (validIds.length === 0) {
            toast({ title: 'Error', description: 'No valid student IDs selected', status: 'error', duration: 3000 });
            return;
        }
        setIsGenerating(true);
        try {
            const response = await idCardService.generateFourthYearPDF(validIds);
            setPdfPath(response.path);
            toast({
                title: 'PDF Generated',
                description: '4th Year ID cards generated successfully',
                status: 'success',
                duration: 3000,
            });
        } catch (error) {
            toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
        } finally {
            setIsGenerating(false);
        }
    };

    const handlePreviewPDF = () => {
        if (pdfPath) window.open(`${pdfPath}`, '_blank');
    };

    const handleDownloadPDF = () => {
        if (pdfPath) {
            const link = document.createElement('a');
            link.href = `${pdfPath}`;
            link.download = 'fourth_year_ids.pdf';
            link.click();
        }
    };

    const handleMarkComplete = () => {
        const newCompleted = [...new Set([...completedStudents, ...selectedStudents])];
        localStorage.setItem('completedStudents_4thYear', JSON.stringify(newCompleted));
        setCompletedStudents(newCompleted);
        setSelectedStudents([]);
        setPdfPath(null);
        toast({
            title: 'Marked as Complete',
            description: `${selectedStudents.length} students marked as complete`,
            status: 'success',
            duration: 2000,
        });
    };

    // ── Student detail modal ─────────────────────────────────────────────────
    const handleModalOpen = async (student) => {
        setModalStudent(student);
        setPhotoError(false);
        setPhotoUrl(null);
        try {
            if (student.Photo) {
                const url = await studentInfoService.getStudentPhoto(student.Photo);
                setPhotoUrl(url);
            }
        } catch {
            setPhotoError(true);
        }
        setIsModalOpen(true);
    };

    const handleModalClose = () => {
        setIsModalOpen(false);
        setModalStudent(null);
        setPhotoError(false);
        setPhotoUrl(null);
    };

    const handlePhotoUpload = async (event) => {
        const file = event.target.files[0];
        if (!file || file.size > 1024 * 1024) {
            toast({ title: 'Error', description: 'Image size should be less than 1MB', status: 'error', duration: 3000 });
            return;
        }
        try {
            await studentInfoService.uploadStudentPhoto(modalStudent.Photo, file);
            const newPhotoUrl = await studentInfoService.getStudentPhoto(modalStudent.Photo);
            setPhotoUrl(newPhotoUrl);
            setPhotoError(false);
            toast({ title: 'Success', description: 'Photo uploaded successfully', status: 'success', duration: 2000 });
        } catch (error) {
            toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
        }
    };

    const triggerFileInput = () => fileInputRef.current.click();

    const formatDate = date => {
        if (!date) return 'N/A';
        try {
            const d = (date instanceof Date) ? date : new Date(date);
            if (isNaN(d.getTime())) return 'N/A';
            
            // Check if UTC time is midnight (00:00) to avoid timezone shift on YYYY-MM-DD
            if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) {
                const year = d.getUTCFullYear();
                const month = d.getUTCMonth();
                const day = d.getUTCDate();
                return format(new Date(year, month, day), 'MMM dd, yyyy');
            }
            
            return format(d, 'MMM dd, yyyy');
        } catch {
            return 'N/A';
        }
    };

    // ── Validity Update Handlers ─────────────────────────────────────────────
    const refreshTable = async () => {
        try {
            const [studentsData, total] = await Promise.all([
                fourthYearIdCardService.getStudents(currentPage, filters),
                fourthYearIdCardService.getTotalCount(filters),
            ]);
            setStudents(studentsData || []);
            setTotalCount(total || 0);
            setTotalPages(Math.max(1, Math.ceil((total || 0) / 100)));
        } catch (err) {
            console.error('Error refreshing table:', err);
        }
    };

    const handleValidityBatchUpdate = async () => {
        if (!validityBatch || !validityDate) {
            toast({ title: 'Missing fields', description: 'Please enter a batch and a date', status: 'warning', duration: 3000 });
            return;
        }
        setIsUpdatingValidity(true);
        try {
            const result = await idCardService.updateFourthYearValidityByBatch(validityBatch, validityDate);
            toast({ title: 'Validity Updated', description: result.message, status: 'success', duration: 4000 });
            await refreshTable();
            setValidityBatch('');
            setValidityDate('');
        } catch (error) {
            toast({ title: 'Update Failed', description: error.message, status: 'error', duration: 4000 });
        } finally {
            setIsUpdatingValidity(false);
        }
    };

    const handleValidityStudentUpdate = async () => {
        if (!validityStudentId || !validityDate) {
            toast({ title: 'Missing fields', description: 'Please enter a Student ID and a date', status: 'warning', duration: 3000 });
            return;
        }
        setIsUpdatingValidity(true);
        try {
            const result = await idCardService.updateFourthYearValidityByStudent(validityStudentId, validityDate);
            toast({ title: 'Validity Updated', description: result.message, status: 'success', duration: 4000 });
            await refreshTable();
            setValidityStudentId('');
            setValidityDate('');
        } catch (error) {
            toast({ title: 'Update Failed', description: error.message, status: 'error', duration: 4000 });
        } finally {
            setIsUpdatingValidity(false);
        }
    };

    const handleValidityModalClose = () => {
        setIsValidityModalOpen(false);
        setValidityBatch('');
        setValidityDate('');
        setValidityStudentId('');
    };

    return (
        <>
            {/* Generating overlay */}
            {isGenerating && (
                <Modal isOpen={isGenerating} isCentered closeOnOverlayClick={false}>
                    <ModalOverlay bg="rgba(0,0,0,0.6)" />
                    <ModalContent bg="transparent" boxShadow="none">
                        <ModalBody textAlign="center">
                            <Spinner size="xl" color="white" />
                            <Text color="white" mt={4}>Generating 4th Year IDs, please wait...</Text>
                        </ModalBody>
                    </ModalContent>
                </Modal>
            )}

            {/* Importing overlay */}
            {isImporting && (
                <Modal isOpen={isImporting} isCentered closeOnOverlayClick={false}>
                    <ModalOverlay bg="rgba(0,0,0,0.6)" />
                    <ModalContent bg="transparent" boxShadow="none">
                        <ModalBody textAlign="center">
                            <Spinner size="xl" color="purple.200" />
                            <Text color="white" mt={4}>Importing from Google Sheet, please wait...</Text>
                        </ModalBody>
                    </ModalContent>
                </Modal>
            )}

            <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
                <Card variant="outline" bg={bgColor} overflow="hidden">
                    <Box px={6} py={4}>
                        {/* ── Header ── */}
                        <Flex justify="space-between" align="center" mb={4}>
                            <Box>
                                <HStack spacing={3} mb={1}>
                                    <Text fontSize="2xl" fontWeight="bold" color="gray.700">
                                        4th Year Honours
                                    </Text>
                                    <Badge colorScheme="purple" fontSize="sm" px={2} py={1} borderRadius="md">
                                        ID Cards
                                    </Badge>
                                </HStack>
                                <Text color={textColor} fontSize="sm">
                                    Manage 4th Year student records and generate ID cards
                                </Text>
                            </Box>
                            <HStack spacing={2} flexWrap="wrap">
                                {/* Import button */}
                                <Tooltip label="Import from Google Sheet (replaces existing data)" hasArrow>
                                    <Button
                                        id="fourth-year-import-btn"
                                        colorScheme="purple"
                                        leftIcon={<CloudArrowUpIcon className="h-4 w-4" />}
                                        onClick={handleImport}
                                        isLoading={isImporting}
                                        loadingText="Importing..."
                                        size="md"
                                    >
                                        Import
                                    </Button>
                                </Tooltip>

                                <Tooltip label="Update Validity Date for a batch or student" hasArrow>
                                    <Button
                                        id="fourth-year-update-validity-btn"
                                        colorScheme="orange"
                                        leftIcon={<CalendarDaysIcon className="h-4 w-4" />}
                                        onClick={() => setIsValidityModalOpen(true)}
                                        size="md"
                                    >
                                        Update Validity
                                    </Button>
                                </Tooltip>

                                {/* Generate PDF button */}
                                <Button
                                    id="fourth-year-generate-pdf-btn"
                                    colorScheme="blue"
                                    onClick={handleGeneratePDF}
                                    isDisabled={selectedStudents.length === 0}
                                >
                                    Generate PDF
                                </Button>

                                {pdfPath && (
                                    <>
                                        <Button colorScheme="teal" onClick={handlePreviewPDF}>
                                            Preview
                                        </Button>
                                        <IconButton
                                            icon={<ArrowDownTrayIcon className="h-5 w-5" />}
                                            colorScheme="green"
                                            onClick={handleDownloadPDF}
                                            aria-label="Download PDF"
                                        />
                                    </>
                                )}

                                <Button
                                    id="fourth-year-mark-complete-btn"
                                    colorScheme="green"
                                    onClick={handleMarkComplete}
                                    isDisabled={selectedStudents.length === 0}
                                >
                                    Mark Complete
                                </Button>
                            </HStack>
                        </Flex>

                        {/* ── Filters — NO Batch filter for 4th Year ── */}
                        <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
                            <InputGroup maxW={{ md: '300px' }}>
                                <InputLeftElement pointerEvents="none">
                                    <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                                </InputLeftElement>
                                <Input
                                    id="fourth-year-search-input"
                                    placeholder="Search students by name or ID..."
                                    value={filters.search}
                                    onChange={e => setFilters({ ...filters, search: e.target.value })}
                                />
                            </InputGroup>
                            <Select
                                id="fourth-year-gender-filter"
                                placeholder="Filter by Gender"
                                value={filters.gender}
                                onChange={e => setFilters({ ...filters, gender: e.target.value })}
                                maxW={{ md: '200px' }}
                            >
                                <option value="Male">Male</option>
                                <option value="Female">Female</option>
                            </Select>
                        </Stack>

                        <Text color={textColor} fontSize="sm" mb={4}>
                            Showing {students.length} of {totalCount} students
                            {selectedStudents.length > 0 && (
                                <Text as="span" color="purple.500" fontWeight="medium">
                                    {' '}· {selectedStudents.length} selected
                                </Text>
                            )}
                        </Text>

                        {/* ── Table ── */}
                        <Box overflowX="auto" maxHeight="calc(100vh - 320px)">
                            <Table>
                                <Thead position="sticky" top={0} zIndex={1}>
                                    <Tr bg={gradientBg}>
                                        <Th color="white" borderColor="white">
                                            <HStack spacing={2}>
                                                <Checkbox
                                                    isChecked={selectedStudents.length === students.length && students.length > 0}
                                                    onChange={handleSelectAll}
                                                />
                                                <Button size="xs" onClick={handleSelectAll} colorScheme="whiteAlpha">
                                                    All
                                                </Button>
                                                <Button size="xs" onClick={handleSelectFirstFive} colorScheme="whiteAlpha">
                                                    First 5
                                                </Button>
                                            </HStack>
                                        </Th>
                                        <Th color="white" borderColor="white">Student ID</Th>
                                        <Th color="white" borderColor="white">Student Info</Th>
                                        <Th color="white" borderColor="white">DOB</Th>
                                        <Th color="white" borderColor="white">Blood Group</Th>
                                        <Th color="white" borderColor="white">Validity</Th>
                                        <Th color="white" borderColor="white">Actions</Th>
                                    </Tr>
                                </Thead>
                                <Tbody>
                                    {isLoading ? (
                                        <Tr>
                                            <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor}>
                                                <Spinner size="sm" mr={2} /> Loading...
                                            </Td>
                                        </Tr>
                                    ) : students.length === 0 ? (
                                        <Tr>
                                            <Td colSpan={7} textAlign="center" py={12} borderColor={borderColor}>
                                                <VStack spacing={3}>
                                                    <Icon as={CloudArrowUpIcon} w={10} h={10} color="purple.300" />
                                                    <Text color={textColor} fontWeight="medium">
                                                        No 4th Year students found
                                                    </Text>
                                                    <Text color={textColor} fontSize="sm">
                                                        Click <strong>Import</strong> to load data from the Google Sheet
                                                    </Text>
                                                </VStack>
                                            </Td>
                                        </Tr>
                                    ) : (
                                        students.map(student => (
                                            <Tr
                                                key={student.StudentCvueNo || student.id}
                                                _hover={{ bg: 'purple.50' }}
                                                bg={completedStudents.includes(student.StudentCvueNo) ? 'green.50' : 'inherit'}
                                            >
                                                <Td borderColor={borderColor}>
                                                    <Checkbox
                                                        isChecked={selectedStudents.includes(student.StudentCvueNo)}
                                                        onChange={() => handleSelectStudent(student.StudentCvueNo)}
                                                        isDisabled={student.StudentCvueNo == null}
                                                        colorScheme="purple"
                                                    />
                                                </Td>
                                                <Td borderColor={borderColor}>
                                                    <Text fontFamily="mono" fontSize="sm" color={textColor}>
                                                        {student.StudentCvueNo || 'N/A'}
                                                    </Text>
                                                </Td>
                                                <Td borderColor={borderColor}>
                                                    <VStack align="start" spacing={1}>
                                                        <Text fontWeight="medium">{student.StudentName}</Text>
                                                        <HStack spacing={2}>
                                                            <Text fontSize="sm" color="purple.500">{student.Gender || 'N/A'}</Text>
                                                            <Text>-</Text>
                                                            <Text fontSize="sm" color={textColor}>{student.EmailID}</Text>
                                                        </HStack>
                                                    </VStack>
                                                </Td>
                                                <Td borderColor={borderColor}>
                                                    <Text fontSize="sm" color={textColor}>{formatDate(student.DOB)}</Text>
                                                </Td>
                                                <Td borderColor={borderColor}>
                                                    <Text fontSize="sm" color={textColor}>{student.BloodGroup || 'N/A'}</Text>
                                                </Td>
                                                <Td borderColor={borderColor}>
                                                    {/* Validity comes from the Google Sheet — shown in purple to indicate it's special */}
                                                    <Badge colorScheme="purple" fontSize="xs">
                                                        {student.Validity ? formatDate(student.Validity) : 'N/A'}
                                                    </Badge>
                                                </Td>
                                                <Td borderColor={borderColor}>
                                                    <Tooltip label="View details" hasArrow>
                                                        <IconButton
                                                            icon={<UserIcon className="h-4 w-4" />}
                                                            variant="ghost"
                                                            colorScheme="purple"
                                                            size="sm"
                                                            onClick={() => handleModalOpen(student)}
                                                        />
                                                    </Tooltip>
                                                </Td>
                                            </Tr>
                                        ))
                                    )}
                                </Tbody>
                            </Table>
                        </Box>

                        {/* ── Pagination ── */}
                        <Flex justify="space-between" mt={4}>
                            <Button
                                leftIcon={<ChevronLeftIcon className="h-5 w-5" />}
                                onClick={() => setCurrentPage(p => Math.max(p - 1, 1))}
                                isDisabled={currentPage === 1}
                            >
                                Previous
                            </Button>
                            <Text>Page {currentPage} of {totalPages}</Text>
                            <Button
                                rightIcon={<ChevronRightIcon className="h-5 w-5" />}
                                onClick={() => setCurrentPage(p => Math.min(p + 1, totalPages))}
                                isDisabled={currentPage === totalPages}
                            >
                                Next
                            </Button>
                        </Flex>
                    </Box>
                </Card>

                {/* ── Student Details Modal ── */}
                <Modal isOpen={isModalOpen} onClose={handleModalClose}>
                    <ModalOverlay />
                    <ModalContent maxWidth="450px">
                        <ModalHeader bg={gradientBg} color="white" borderTopRadius="md">
                            Student Details
                        </ModalHeader>
                        <ModalCloseButton color="white" />
                        <ModalBody>
                            {modalStudent && (
                                <Flex direction={{ base: 'column', md: 'row' }} align="center">
                                    <Box flexShrink={0} mb={{ base: 4, md: 0 }} mr={{ md: 4 }} mt={{ md: 2 }}>
                                        {photoUrl && !photoError ? (
                                            <Image
                                                src={photoUrl}
                                                alt="Student Photo"
                                                boxSize="150px"
                                                objectFit="cover"
                                                borderRadius="md"
                                                onError={() => setPhotoError(true)}
                                            />
                                        ) : (
                                            <Box
                                                boxSize="150px"
                                                display="flex"
                                                alignItems="center"
                                                justifyContent="center"
                                                bg="gray.100"
                                                borderRadius="md"
                                            >
                                                <Icon as={UserIcon} w={16} h={16} color="gray.400" />
                                            </Box>
                                        )}
                                        <IconButton
                                            icon={<CameraIcon className="h-4 w-4" />}
                                            onClick={triggerFileInput}
                                            aria-label="Upload photo"
                                            mt={2}
                                        />
                                        <Input
                                            type="file"
                                            accept=".jpg,.jpeg"
                                            ref={fileInputRef}
                                            onChange={handlePhotoUpload}
                                            style={{ display: 'none' }}
                                        />
                                    </Box>
                                    <VStack align="start" spacing={2}>
                                        <Text fontWeight="bold" color="purple.500">{modalStudent.StudentName}</Text>
                                        <Text color={textColor}>Student ID: {modalStudent.StudentCvueNo || 'N/A'}</Text>
                                        <Text color={textColor}>DOB: {formatDate(modalStudent.DOB)}</Text>
                                        <Text color={textColor}>Blood Group: {modalStudent.BloodGroup || 'N/A'}</Text>
                                        <HStack>
                                            <Text color={textColor} fontWeight="medium">Validity:</Text>
                                            <Badge colorScheme="purple">
                                                {modalStudent.Validity ? formatDate(modalStudent.Validity) : 'N/A'}
                                            </Badge>
                                        </HStack>
                                    </VStack>
                                </Flex>
                            )}
                        </ModalBody>
                        <ModalFooter>
                            <Button variant="outline" onClick={handleModalClose}>Close</Button>
                        </ModalFooter>
                    </ModalContent>
                </Modal>

                {/* ── Validity Update Modal ── */}
                <Modal isOpen={isValidityModalOpen} onClose={handleValidityModalClose} isCentered size="lg">
                    <ModalOverlay bg="rgba(0, 0, 0, 0.5)" backdropFilter="blur(4px)" />
                    <ModalContent borderRadius="xl" overflow="hidden">
                        <ModalHeader
                            bg="linear-gradient(135deg, #6b21a8 0%, #a855f7 100%)"
                            color="white"
                            py={5}
                            fontSize="lg"
                            fontWeight="bold"
                            letterSpacing="wide"
                        >
                            <HStack spacing={3}>
                                <Icon as={CalendarDaysIcon} w={6} h={6} />
                                <Text>Update Validity Date</Text>
                            </HStack>
                        </ModalHeader>
                        <ModalCloseButton color="white" size="lg" />
                        <ModalBody py={6}>
                            <Tabs variant="soft-rounded" colorScheme="purple" isFitted>
                                <TabList mb={6} bg="gray.50" p={1} borderRadius="full">
                                    <Tab
                                        _selected={{ bg: 'purple.500', color: 'white', shadow: 'md' }}
                                        fontWeight="semibold"
                                        borderRadius="full"
                                        transition="all 0.2s"
                                    >
                                        By Batch
                                    </Tab>
                                    <Tab
                                        _selected={{ bg: 'purple.500', color: 'white', shadow: 'md' }}
                                        fontWeight="semibold"
                                        borderRadius="full"
                                        transition="all 0.2s"
                                    >
                                        By Student ID
                                    </Tab>
                                </TabList>
                                <TabPanels>
                                    {/* ── Tab 1: By Batch ── */}
                                    <TabPanel px={0}>
                                        <VStack spacing={5}>
                                            <FormControl>
                                                <FormLabel fontWeight="semibold" color="gray.600">Batch Name</FormLabel>
                                                <Input
                                                    placeholder="Enter batch name (e.g. PH2022)..."
                                                    value={validityBatch}
                                                    onChange={e => setValidityBatch(e.target.value)}
                                                    size="lg"
                                                    borderRadius="lg"
                                                    focusBorderColor="purple.400"
                                                />
                                            </FormControl>
                                            <FormControl>
                                                <FormLabel fontWeight="semibold" color="gray.600">Validity Date</FormLabel>
                                                <Input
                                                    type="date"
                                                    value={validityDate}
                                                    onChange={e => setValidityDate(e.target.value)}
                                                    size="lg"
                                                    borderRadius="lg"
                                                    focusBorderColor="purple.400"
                                                />
                                            </FormControl>
                                            <Button
                                                colorScheme="purple"
                                                size="lg"
                                                width="full"
                                                borderRadius="lg"
                                                onClick={handleValidityBatchUpdate}
                                                isLoading={isUpdatingValidity}
                                                loadingText="Updating..."
                                                _hover={{ transform: 'translateY(-1px)', shadow: 'lg' }}
                                                transition="all 0.2s"
                                            >
                                                Update Batch Validity
                                            </Button>
                                        </VStack>
                                    </TabPanel>
                                    {/* ── Tab 2: By Student ID ── */}
                                    <TabPanel px={0}>
                                        <VStack spacing={5}>
                                            <FormControl>
                                                <FormLabel fontWeight="semibold" color="gray.600">Student ID (CvueNo)</FormLabel>
                                                <InputGroup size="lg">
                                                    <InputLeftElement pointerEvents="none">
                                                        <MagnifyingGlassIcon className="h-5 w-5" style={{ color: '#A0AEC0' }} />
                                                    </InputLeftElement>
                                                    <Input
                                                        placeholder="Enter Student ID..."
                                                        value={validityStudentId}
                                                        onChange={e => setValidityStudentId(e.target.value)}
                                                        borderRadius="lg"
                                                        focusBorderColor="purple.400"
                                                    />
                                                </InputGroup>
                                            </FormControl>
                                            <FormControl>
                                                <FormLabel fontWeight="semibold" color="gray.600">Validity Date</FormLabel>
                                                <Input
                                                    type="date"
                                                    value={validityDate}
                                                    onChange={e => setValidityDate(e.target.value)}
                                                    size="lg"
                                                    borderRadius="lg"
                                                    focusBorderColor="purple.400"
                                                />
                                            </FormControl>
                                            <Button
                                                colorScheme="purple"
                                                size="lg"
                                                width="full"
                                                borderRadius="lg"
                                                onClick={handleValidityStudentUpdate}
                                                isLoading={isUpdatingValidity}
                                                loadingText="Updating..."
                                                _hover={{ transform: 'translateY(-1px)', shadow: 'lg' }}
                                                transition="all 0.2s"
                                            >
                                                Update Student Validity
                                            </Button>
                                        </VStack>
                                    </TabPanel>
                                </TabPanels>
                            </Tabs>
                        </ModalBody>
                        <ModalFooter bg="gray.50" borderTop="1px solid" borderColor="gray.100">
                            <Button variant="ghost" onClick={handleValidityModalClose} size="md">
                                Cancel
                            </Button>
                        </ModalFooter>
                    </ModalContent>
                </Modal>
            </Box>
        </>
    );
}

export default FourthYearIDCards;
