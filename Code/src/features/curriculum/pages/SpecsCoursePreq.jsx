import React, { useState, useEffect } from 'react';
import {
    Box,
    Table,
    Thead,
    Tbody,
    Tr,
    Th,
    Td,
    IconButton,
    useDisclosure,
    Flex,
    Text,
    Card,
    useToast,
    useColorModeValue,
    Input,
    InputGroup,
    InputLeftElement,
    InputRightElement,
    Stack,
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
    FormControl,
    FormLabel,
    useBreakpointValue,
    Button,
    ButtonGroup,
    VStack,
    Skeleton,
} from '@chakra-ui/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    PencilSquareIcon,
    MagnifyingGlassIcon,
    CloudArrowDownIcon,
    XMarkIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { specsCoursePreqService } from '../services/specsCoursePreqService';

// Shimmer Animation
const Shimmer = () => (
    <Box
        position="absolute"
        top={0}
        left="-150%"
        height="100%"
        width="150%"
        background="linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)"
        animation="shimmer 2s infinite"
    />
);

const SkeletonRow = () => (
    <Tr>
        {[...Array(9)].map((_, i) => (
            <Td key={i} borderColor="gray.200">
                <Box position="relative" overflow="hidden" borderRadius="md">
                    <Skeleton height="20px" />
                    <Shimmer />
                </Box>
            </Td>
        ))}
    </Tr>
);

const SkeletonMobileCard = () => (
    <Card p={4} mb={4}>
        <VStack align="start" spacing={3}>
            <Skeleton height="16px" width="70%" />
            <Skeleton height="14px" width="60%" />
            <Skeleton height="14px" width="80%" />
            <Skeleton height="14px" width="50%" />
            <Skeleton height="32px" width="40px" borderRadius="full" />
        </VStack>
    </Card>
);

function SpecsCoursePreq() {
    const [prereqData, setPrereqData] = useState({ data: [], total: 0, page: 1, pages: 1 });
    const [isLoading, setIsLoading] = useState(true);
    const [selectedPrereq, setSelectedPrereq] = useState(null);
    const [editForm, setEditForm] = useState({
        batch: '', semester: '', major: '', minor: '', area: '',
        course_code: '', course_name: '', credits: '', pre_req_course_code: ''
    });
    const [globalFilters, setGlobalFilters] = useState({ search: '' });
    const [currentPage, setCurrentPage] = useState(1);
    const [isImporting, setIsImporting] = useState(false);
    const [searchInput, setSearchInput] = useState('');

    const toast = useToast();
    const { isOpen, onOpen, onClose } = useDisclosure();
    const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
    const bgColor = useColorModeValue('white', 'gray.800');
    const textColor = useColorModeValue('gray.600', 'gray.300');
    const borderColor = useColorModeValue('gray.200', 'gray.600');
    const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
    const titleColor = useColorModeValue('gray.700', 'white');
    const hoverBg = useColorModeValue('gray.50', 'gray.700');

    useEffect(() => {
        const timer = setTimeout(() => {
            setGlobalFilters(prev => ({ ...prev, search: searchInput }));
            setCurrentPage(1);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => {
        fetchData();
    }, [currentPage, globalFilters]);

    const fetchData = async () => {
        setIsLoading(true);
        try {
            const data = await specsCoursePreqService.getPrereqs(currentPage, 100, globalFilters.search);
            setPrereqData(data);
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

    const handleEditClick = (prereq) => {
        setSelectedPrereq(prereq);
        setEditForm({
            batch: prereq.batch || '',
            semester: prereq.semester || '',
            major: prereq.major || '',
            minor: prereq.minor || '',
            area: prereq.area || '',
            course_code: prereq.course_code || '',
            course_name: prereq.course_name || '',
            credits: prereq.credits || '',
            pre_req_course_code: prereq.pre_req_course_code || ''
        });
        onOpen();
    };

    const handleSubmit = async () => {
        try {
            if (!selectedPrereq?.id) throw new Error('Invalid record ID');
            const updated = await specsCoursePreqService.updatePrereq(selectedPrereq.id, editForm);
            const updatedData = {
                ...prereqData,
                data: prereqData.data.map(s => s.id === selectedPrereq.id ? { ...s, ...updated.data } : s)
            };
            setPrereqData(updatedData);
            onClose();
            toast({ title: 'Success', description: 'Record updated successfully', status: 'success', duration: 2000 });
        } catch (error) {
            toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
        }
    };

    const goToPreviousPage = () => { if (currentPage > 1) setCurrentPage(currentPage - 1); };
    const goToNextPage = () => { if (currentPage < prereqData.pages) setCurrentPage(currentPage + 1); };

    const handleImport = async () => {
        setIsImporting(true);
        try {
            const result = await specsCoursePreqService.importFromSheet();
            toast({ title: 'Success', description: result.message, status: 'success', duration: 3000 });
            fetchData();
        } catch (error) {
            toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 3000 });
        } finally {
            setIsImporting(false);
        }
    };

    return (
        <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
            <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>

            <Card variant="outline" bg={bgColor} overflow="hidden">
                <Box px={6} py={4}>
                    {/* Header */}
                    <Flex justify="space-between" align="center" mb={4}>
                        <Box>
                            {isLoading ? (
                                <>
                                    <Skeleton height="32px" width="280px" mb={2} />
                                    <Skeleton height="20px" width="200px" />
                                </>
                            ) : (
                                <>
                                    <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                                        Specialization Prerequisites
                                    </Text>
                                    <Text color={textColor} fontSize="sm">
                                        Manage prerequisite courses for specializations
                                    </Text>
                                </>
                            )}
                        </Box>

                        <VStack align="flex-end" spacing={2}>
                            <Tooltip label="Import from CoreCoursePrereq Sheet" hasArrow>
                                <IconButton
                                    icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
                                    onClick={handleImport}
                                    isDisabled={isImporting}
                                    aria-label="Import from Sheet"
                                />
                            </Tooltip>
                        </VStack>
                    </Flex>

                    {/* Controls */}
                    <Flex justify="space-between" align="center" mb={4}>
                        <HStack spacing={2}>
                            <InputGroup maxW="300px">
                                <InputLeftElement pointerEvents="none">
                                    <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                                </InputLeftElement>
                                {isLoading ? (
                                    <Skeleton height="40px" flex="1" />
                                ) : (
                                    <Input
                                        placeholder="Search by Course Code..."
                                        value={searchInput}
                                        onChange={e => setSearchInput(e.target.value)}
                                    />
                                )}
                                {(!isLoading && searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
                            </InputGroup>
                            {globalFilters.search && !isLoading && (
                                <Tooltip label="Clear search" hasArrow>
                                    <IconButton
                                        icon={<XMarkIcon className="h-5 w-5" />}
                                        variant="ghost"
                                        onClick={() => setSearchInput('')}
                                        aria-label="Clear search"
                                    />
                                </Tooltip>
                            )}
                        </HStack>
                        {isLoading ? (
                            <Skeleton height="40px" width="200px" borderRadius="md" />
                        ) : (
                            <ButtonGroup isAttached>
                                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={goToPreviousPage} isDisabled={currentPage === 1} />
                                <Button minWidth="100px">Page {currentPage} of {prereqData.pages}</Button>
                                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={goToNextPage} isDisabled={currentPage === prereqData.pages} />
                            </ButtonGroup>
                        )}
                    </Flex>

                    <Text color={textColor} fontSize="sm" mb={4}>
                        {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${prereqData.data.length} of ${prereqData.total} records`}
                    </Text>
                </Box>

                {/* Table */}
                <Box>
                    {displayMode === 'desktop' ? (
                        <Box overflowX="auto">
                            {isLoading ? (
                                <Table>
                                    <Thead>
                                        <Tr bg={gradientBg}>
                                            {[...Array(9)].map((_, i) => (
                                                <Th key={i} color="white">
                                                    <Skeleton height="20px" width="80%" />
                                                </Th>
                                            ))}
                                        </Tr>
                                    </Thead>
                                    <Tbody>
                                        {[...Array(8)].map((_, i) => (
                                            <SkeletonRow key={i} />
                                        ))}
                                    </Tbody>
                                </Table>
                            ) : (
                                <TableVirtuoso
                                    data={prereqData.data || []}
                                    style={{ height: 'calc(100vh - 300px)' }}
                                    components={{
                                        Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                                        TableHead: Thead,
                                        TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                                        TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                                        EmptyPlaceholder: () => (
                                            <Tr>
                                                <Td colSpan={9} textAlign="center" py={8} borderColor={borderColor}>
                                                    No records found
                                                </Td>
                                            </Tr>
                                        ),
                                    }}
                                    fixedHeaderContent={() => (
                                        <Tr bg={gradientBg}>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Batch</Th>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Semester</Th>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Major</Th>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Minor</Th>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Area</Th>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Course Code</Th>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Course Name</Th>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Credits</Th>
                                            <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Pre-req Code</Th>
                                            <Th color="white" borderBottom="1px solid white">Actions</Th>
                                        </Tr>
                                    )}
                                    itemContent={(index, record) => (
                                        <>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.batch}</Text></Td>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.semester}</Text></Td>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.major}</Text></Td>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.minor}</Text></Td>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.area}</Text></Td>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.course_code}</Text></Td>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.course_name}</Text></Td>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.credits}</Text></Td>
                                            <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}><Text fontSize="sm" color={textColor}>{record.pre_req_course_code}</Text></Td>
                                            <Td borderColor={borderColor}>
                                                <HStack spacing={2}>
                                                    <Tooltip label="Edit record" hasArrow>
                                                        <IconButton
                                                            icon={<PencilSquareIcon className="h-4 w-4" />}
                                                            variant="ghost"
                                                            colorScheme="blue"
                                                            size="sm"
                                                            onClick={() => handleEditClick(record)}
                                                        />
                                                    </Tooltip>
                                                </HStack>
                                            </Td>
                                        </>
                                    )}
                                />
                            )}
                        </Box>
                    ) : (
                        <Stack spacing={4} px={4} py={2}>
                            {isLoading ? (
                                [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
                            ) : prereqData.data.length === 0 ? (
                                <Text color={textColor}>No records found</Text>
                            ) : (
                                prereqData.data.map(record => (
                                    <Card key={record.id} bg={bgColor} w="100%" p={4}>
                                        <Stack direction="column" align="start" spacing={2}>
                                            <Text fontSize="sm"><strong>Batch:</strong> {record.batch}</Text>
                                            <Text fontSize="sm"><strong>Semester:</strong> {record.semester}</Text>
                                            <Text fontSize="sm"><strong>Major:</strong> {record.major}</Text>
                                            <Text fontSize="sm"><strong>Minor:</strong> {record.minor}</Text>
                                            <Text fontSize="sm"><strong>Area:</strong> {record.area}</Text>
                                            <Text fontSize="sm"><strong>Course Code:</strong> {record.course_code}</Text>
                                            <Text fontSize="sm"><strong>Course Name:</strong> {record.course_name}</Text>
                                            <Text fontSize="sm"><strong>Pre-req Code:</strong> {record.pre_req_course_code}</Text>
                                            <HStack spacing={2}>
                                                <IconButton
                                                    icon={<PencilSquareIcon className="h-4 w-4" />}
                                                    variant="outline"
                                                    colorScheme="blue"
                                                    size="sm"
                                                    onClick={() => handleEditClick(record)}
                                                />
                                            </HStack>
                                        </Stack>
                                    </Card>
                                ))
                            )}
                        </Stack>
                    )}
                </Box>
            </Card>

            {/* Edit Modal */}
            <Modal isOpen={isOpen} onClose={onClose} size="xl">
                <ModalOverlay />
                <ModalContent>
                    <ModalHeader>Edit Prerequisite Record</ModalHeader>
                    <ModalCloseButton />
                    <ModalBody>
                        {selectedPrereq && (
                            <Stack direction="column" spacing={4}>
                                <HStack>
                                    <FormControl><FormLabel>Batch</FormLabel><Input value={editForm.batch} onChange={e => setEditForm({ ...editForm, batch: e.target.value })} /></FormControl>
                                    <FormControl><FormLabel>Semester</FormLabel><Input value={editForm.semester} onChange={e => setEditForm({ ...editForm, semester: e.target.value })} /></FormControl>
                                </HStack>
                                <HStack>
                                    <FormControl><FormLabel>Major</FormLabel><Input value={editForm.major} onChange={e => setEditForm({ ...editForm, major: e.target.value })} /></FormControl>
                                    <FormControl><FormLabel>Minor</FormLabel><Input value={editForm.minor} onChange={e => setEditForm({ ...editForm, minor: e.target.value })} /></FormControl>
                                </HStack>
                                <FormControl><FormLabel>Area</FormLabel><Input value={editForm.area} onChange={e => setEditForm({ ...editForm, area: e.target.value })} /></FormControl>
                                <HStack>
                                    <FormControl><FormLabel>Course Code</FormLabel><Input value={editForm.course_code} onChange={e => setEditForm({ ...editForm, course_code: e.target.value })} /></FormControl>
                                    <FormControl><FormLabel>Credits</FormLabel><Input value={editForm.credits} onChange={e => setEditForm({ ...editForm, credits: e.target.value })} /></FormControl>
                                </HStack>
                                <FormControl><FormLabel>Course Name</FormLabel><Input value={editForm.course_name} onChange={e => setEditForm({ ...editForm, course_name: e.target.value })} /></FormControl>
                                <FormControl><FormLabel>Pre-req Course Code</FormLabel><Input value={editForm.pre_req_course_code} onChange={e => setEditForm({ ...editForm, pre_req_course_code: e.target.value })} /></FormControl>
                            </Stack>
                        )}
                    </ModalBody>
                    <ModalFooter>
                        <Button variant="outline" mr={3} onClick={onClose}>Cancel</Button>
                        <Button colorScheme="blue" onClick={handleSubmit}>Save Changes</Button>
                    </ModalFooter>
                </ModalContent>
            </Modal>
        </Box>
    );
}

export default SpecsCoursePreq;
