// src/pages/NegativeCourses.jsx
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
    Popover,
    PopoverTrigger,
    PopoverContent,
    PopoverArrow,
    PopoverBody,
    Portal,
    VStack,
    Checkbox,
    Skeleton,
} from '@chakra-ui/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    PencilSquareIcon,
    MagnifyingGlassIcon,
    FunnelIcon,
    CloudArrowDownIcon,
    XMarkIcon,
    TrashIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { negativeCourseService } from '../services/negativeCourseService';

// Shimmer Animation for skeletons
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
        {[...Array(6)].map((_, i) => (
            <Td key={i} borderColor="gray.200">
                <Box position="relative" overflow="hidden" borderRadius="md">
                    <Skeleton height="20px" />
                    <Shimmer />
                </Box>
            </Td>
        ))}
    </Tr>
);

function NegativeCourses() {
    const [data, setData] = useState({ data: [], total: 0, page: 1, pages: 1 });
    const [isLoading, setIsLoading] = useState(true);
    const [selectedItem, setSelectedItem] = useState(null);
    const [editForm, setEditForm] = useState({ batch: '', major: '', minor: '', course_code: '', negative_prerequisites: '' });
    const [globalFilters, setGlobalFilters] = useState({ search: '' });
    const initialColumnFilters = { batch: [], major: [], minor: [], course_code: [], negative_prerequisites: [] };
    const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
    const [sortField, setSortField] = useState('');
    const [sortDir, setSortDir] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const [isImporting, setIsImporting] = useState(false);
    const [loadingFilters, setLoadingFilters] = useState({});
    const [searchInput, setSearchInput] = useState('');

    const toast = useToast();
    const { isOpen, onOpen, onClose } = useDisclosure();
    const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
    const bgColor = useColorModeValue('white', 'gray.800');
    const textColor = useColorModeValue('gray.600', 'gray.300');
    const borderColor = useColorModeValue('gray.200', 'gray.600');
    const gradientBg = 'linear-gradient(135deg, #7c3aed 0%, #a855f7 100%)'; // Purple theme for Negative Courses
    const titleColor = useColorModeValue('gray.700', 'white');
    const hoverBg = useColorModeValue('gray.50', 'gray.700');

    const filterableColumns = ['batch', 'major', 'minor', 'course_code', 'negative_prerequisites'];
    const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

    useEffect(() => {
        const timer = setTimeout(() => {
            setGlobalFilters(prev => ({ ...prev, search: searchInput }));
        }, 500);
        return () => clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => {
        setCurrentPage(1);
    }, [globalFilters, columnFilters, sortField, sortDir]);

    const fetchData = async () => {
        setIsLoading(true);
        try {
            const filters = { ...globalFilters };
            for (const col in columnFilters) {
                if (columnFilters[col].length > 0) {
                    filters[col] = columnFilters[col].join(',');
                }
            }
            const result = await negativeCourseService.getNegativeCourses(currentPage, 100, filters, sortField, sortDir);
            setData(result);
        } catch (error) {
            toast({ title: 'Error loading data', description: error.message, status: 'error', duration: 3000 });
        } finally {
            setIsLoading(false);
            setLoadingFilters({});
        }
    };

    useEffect(() => {
        fetchData();
    }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

    const handleEditClick = (item) => {
        setSelectedItem(item);
        setEditForm({
            batch: item.batch || '',
            major: item.major || '',
            minor: item.minor || '',
            course_code: item.course_code || '',
            negative_prerequisites: item.negative_prerequisites || '',
        });
        onOpen();
    };

    const handleSubmit = async () => {
        try {
            if (selectedItem?.id) {
                await negativeCourseService.update(selectedItem.id, editForm);
                toast({ title: 'Success', description: 'Updated successfully', status: 'success', duration: 2000 });
            } else {
                await negativeCourseService.create(editForm);
                toast({ title: 'Success', description: 'Created successfully', status: 'success', duration: 2000 });
            }
            fetchData();
            onClose();
        } catch (error) {
            toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm('Are you sure you want to delete this record?')) return;
        try {
            await negativeCourseService.delete(id);
            toast({ title: 'Success', description: 'Deleted successfully', status: 'success', duration: 2000 });
            fetchData();
        } catch (error) {
            toast({ title: 'Error', description: error.message, status: 'error', duration: 3000 });
        }
    };

    const handleImport = async () => {
        setIsImporting(true);
        try {
            const result = await negativeCourseService.importFromSheet();
            toast({ title: 'Success', description: result.message, status: 'success', duration: 3000 });
            fetchData();
        } catch (error) {
            toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 3000 });
        } finally {
            setIsImporting(false);
        }
    };

    const handleCheckboxChange = (column, val, isChecked) => {
        setLoadingFilters(prev => ({
            ...prev,
            [column]: { ...prev[column], [val || 'blank']: true }
        }));

        setColumnFilters(prev => {
            const current = [...(prev[column] || [])];
            if (isChecked) {
                if (!current.includes(val || '')) current.push(val || '');
            } else {
                const index = current.indexOf(val || '');
                if (index > -1) current.splice(index, 1);
            }
            return { ...prev, [column]: current };
        });
    };

    const handleSort = (column, dir) => {
        setSortField(column);
        setSortDir(dir);
    };

    const FilterPopoverContent = ({ column }) => {
        const [filterText, setFilterText] = useState('');
        const [filteredValues, setFilteredValues] = useState([]);
        const [blanksMatch, setBlanksMatch] = useState(true);

        useEffect(() => {
            const lcFilter = filterText.toLowerCase();
            setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));

            const timer = setTimeout(async () => {
                try {
                    const vals = await negativeCourseService.getUnique(column, filterText);
                    setFilteredValues(vals.sort());
                } catch (error) {
                    console.error(`Error fetching filtered unique for ${column}:`, error);
                }
            }, 300);

            return () => clearTimeout(timer);
        }, [filterText, column]);

        return (
            <VStack align="stretch" spacing={2}>
                <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
                <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
                <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
                <Input placeholder="Search" size="sm" value={filterText} onChange={e => setFilterText(e.target.value)} />
                <Box height="150px" overflowY="auto" border="1px solid" borderColor="gray.200" borderRadius="md" p={1}>
                    {blanksMatch && (
                        <Flex align="center" p={1}>
                            <Checkbox isChecked={columnFilters[column]?.includes('')} onChange={e => handleCheckboxChange(column, '', e.target.checked)}>
                                (Blanks)
                            </Checkbox>
                            {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
                        </Flex>
                    )}
                    {filteredValues.map(val => (
                        <Flex key={val} align="center" p={1}>
                            <Checkbox isChecked={columnFilters[column]?.includes(val)} onChange={e => handleCheckboxChange(column, val, e.target.checked)}>
                                {val}
                            </Checkbox>
                            {loadingFilters[column]?.[val] && <Spinner size="xs" ml="auto" />}
                        </Flex>
                    ))}
                </Box>
            </VStack>
        );
    };

    const renderFilterPopover = (column) => (
        <Popover placement="bottom-end">
            <PopoverTrigger>
                <IconButton icon={<FunnelIcon className="h-4 w-4" />} variant="ghost" size="sm" aria-label={`Filter ${column}`} />
            </PopoverTrigger>
            <Portal>
                <PopoverContent>
                    <PopoverArrow />
                    <PopoverBody>
                        <FilterPopoverContent column={column} />
                    </PopoverBody>
                </PopoverContent>
            </Portal>
        </Popover>
    );

    return (
        <Box p={8}>
            <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>

            <Card variant="outline" bg={bgColor} overflow="hidden">
                <Box px={6} py={4}>
                    <Flex justify="space-between" align="center" mb={4}>
                        <Box>
                            <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                                Negative Prerequisites
                            </Text>
                            <Text color={textColor} fontSize="sm">
                                Manage course exclusions and negative cross-listings
                            </Text>
                        </Box>

                        <HStack spacing={2}>
                            <Tooltip label="Sync from Google Sheets" hasArrow>
                                <IconButton
                                    colorScheme="purple"
                                    icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
                                    onClick={handleImport}
                                    isDisabled={isImporting}
                                    aria-label="Import from Sheet"
                                />
                            </Tooltip>
                            <Button colorScheme="purple" onClick={() => { setSelectedItem(null); setEditForm({ batch: '', major: '', minor: '', course_code: '', negative_prerequisites: '' }); onOpen(); }}>
                                Add New
                            </Button>
                        </HStack>
                    </Flex>

                    <Flex justify="space-between" align="center" mb={4}>
                        <InputGroup maxW="300px">
                            <InputLeftElement pointerEvents="none">
                                <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                            </InputLeftElement>
                            <Input
                                placeholder="Search..."
                                value={searchInput}
                                onChange={e => setSearchInput(e.target.value)}
                            />
                        </InputGroup>

                        <HStack spacing={2}>
                            {hasFilters && (
                                <Button variant="ghost" size="sm" leftIcon={<XMarkIcon className="h-4 w-4" />} onClick={() => setColumnFilters(initialColumnFilters)}>
                                    Clear Filters
                                </Button>
                            )}
                            <ButtonGroup isAttached variant="outline">
                                <IconButton icon={<ChevronLeftIcon className="h-5 w-5" />} onClick={() => setCurrentPage(p => Math.max(1, p - 1))} isDisabled={currentPage === 1} />
                                <Button minWidth="100px">Page {currentPage} of {data.pages || 1}</Button>
                                <IconButton icon={<ChevronRightIcon className="h-5 w-5" />} onClick={() => setCurrentPage(p => Math.min(data.pages, p + 1))} isDisabled={currentPage === data.pages} />
                            </ButtonGroup>
                        </HStack>
                    </Flex>
                </Box>

                <Box overflowX="auto">
                    <Table variant="simple">
                        <Thead bg={gradientBg}>
                            <Tr>
                                <Th color="white">
                                    <Flex align="center" justify="space-between">Batch {renderFilterPopover('batch')}</Flex>
                                </Th>
                                <Th color="white">
                                    <Flex align="center" justify="space-between">Major {renderFilterPopover('major')}</Flex>
                                </Th>
                                <Th color="white">
                                    <Flex align="center" justify="space-between">Minor {renderFilterPopover('minor')}</Flex>
                                </Th>
                                <Th color="white">
                                    <Flex align="center" justify="space-between">Course Code {renderFilterPopover('course_code')}</Flex>
                                </Th>
                                <Th color="white">
                                    <Flex align="center" justify="space-between">Negative Prerequisites {renderFilterPopover('negative_prerequisites')}</Flex>
                                </Th>
                                <Th color="white">Actions</Th>
                            </Tr>
                        </Thead>
                        <Tbody>
                            {isLoading ? (
                                [...Array(5)].map((_, i) => <SkeletonRow key={i} />)
                            ) : data.data.length === 0 ? (
                                <Tr><Td colSpan={6} textAlign="center">No records found</Td></Tr>
                            ) : (
                                data.data.map(item => (
                                    <Tr key={item.id} _hover={{ bg: hoverBg }}>
                                        <Td>{item.batch}</Td>
                                        <Td>{item.major || '-'}</Td>
                                        <Td>{item.minor || '-'}</Td>
                                        <Td>{item.course_code || '-'}</Td>
                                        <Td>{item.negative_prerequisites || '-'}</Td>
                                        <Td>
                                            <HStack spacing={2}>
                                                <IconButton
                                                    icon={<PencilSquareIcon className="h-4 w-4" />}
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => handleEditClick(item)}
                                                    aria-label="Edit"
                                                />
                                                <IconButton
                                                    icon={<TrashIcon className="h-4 w-4" />}
                                                    size="sm"
                                                    variant="ghost"
                                                    colorScheme="red"
                                                    onClick={() => handleDelete(item.id)}
                                                    aria-label="Delete"
                                                />
                                            </HStack>
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </Tbody>
                    </Table>
                </Box>
            </Card>

            <Modal isOpen={isOpen} onClose={onClose}>
                <ModalOverlay />
                <ModalContent>
                    <ModalHeader>{selectedItem ? 'Edit' : 'Add'} Negative Prerequisite</ModalHeader>
                    <ModalCloseButton />
                    <ModalBody>
                        <Stack spacing={4}>
                            <FormControl isRequired>
                                <FormLabel>Batch</FormLabel>
                                <Input value={editForm.batch} onChange={e => setEditForm(prev => ({ ...prev, batch: e.target.value }))} />
                            </FormControl>
                            <FormControl>
                                <FormLabel>Major</FormLabel>
                                <Input value={editForm.major} onChange={e => setEditForm(prev => ({ ...prev, major: e.target.value }))} />
                            </FormControl>
                            <FormControl>
                                <FormLabel>Minor</FormLabel>
                                <Input value={editForm.minor} onChange={e => setEditForm(prev => ({ ...prev, minor: e.target.value }))} />
                            </FormControl>
                            <FormControl>
                                <FormLabel>Course Code</FormLabel>
                                <Input value={editForm.course_code} onChange={e => setEditForm(prev => ({ ...prev, course_code: e.target.value }))} />
                            </FormControl>
                            <FormControl>
                                <FormLabel>Negative Prerequisites</FormLabel>
                                <Input value={editForm.negative_prerequisites} onChange={e => setEditForm(prev => ({ ...prev, negative_prerequisites: e.target.value }))} />
                            </FormControl>
                        </Stack>
                    </ModalBody>
                    <ModalFooter>
                        <Button variant="ghost" mr={3} onClick={onClose}>Cancel</Button>
                        <Button colorScheme="purple" onClick={handleSubmit}>Save</Button>
                    </ModalFooter>
                </ModalContent>
            </Modal>
        </Box>
    );
}

export default NegativeCourses;
