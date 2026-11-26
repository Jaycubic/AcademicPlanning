// src/components/Faculty.jsx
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
  Select,
  Skeleton,
  SimpleGrid,
  Heading,
  Link,
  Center,
  Avatar,
  Icon,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  TrashIcon,
  PlusIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  XMarkIcon,
  CloudArrowUpIcon,
  EyeIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso, Virtuoso } from 'react-virtuoso';
import { facultyService } from '../services/facultyService';
import { facultyProfileService } from '../services/facultyProfileService';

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
    {[...Array(12)].map((_, i) => (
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
      <Skeleton height="16px" width="60%" />
      <Skeleton height="14px" width="80%" />
      <Skeleton height="14px" width="70%" />
      <Skeleton height="14px" width="50%" />
      <Skeleton height="14px" width="40%" />
      <Skeleton height="14px" width="30%" />
      <Skeleton height="32px" width="40px" borderRadius="full" />
    </VStack>
  </Card>
);

function Faculty() {
  const [facultyData, setFacultyData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedFaculty, setSelectedFaculty] = useState(null);
  const [viewedFaculty, setViewedFaculty] = useState(null);
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    employee_id: '', name: '', designation: '', school_id: '', reporting_manager: '', department_id: '', area_id: '', active: true,
    sfdcid: '', email: '', mobile: '', regular_visiting: '', pan_card_number: '', pan_card_attachment: '',
    aadhar_card_number: '', aadhar_card_attachment: '', gst_number: '', company_name: '', self_photo: '',
    address: '', cancel_cheque_copy: '', workload: ''
  });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    active: [],
    designation: [],
    school: [],
    department: [],
    area: [],
    regular_visiting: [],
    workload: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [schools, setSchools] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [areas, setAreas] = useState([]);
  const [loadingDropdowns, setLoadingDropdowns] = useState(true);

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const filterableColumns = ['designation', 'school', 'department', 'area', 'active', 'regular_visiting', 'workload'];

  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

  const initialEditForm = {
    employee_id: '', name: '', designation: '', school_id: '', reporting_manager: '', department_id: '', area_id: '', active: true,
    sfdcid: '', email: '', mobile: '', regular_visiting: '', pan_card_number: '', pan_card_attachment: '',
    aadhar_card_number: '', aadhar_card_attachment: '', gst_number: '', company_name: '', self_photo: '',
    address: '', cancel_cheque_copy: '', workload: ''
  };

  // Fetch dropdowns
  useEffect(() => {
    const fetchDropdowns = async () => {
      setLoadingDropdowns(true);
      try {
        const [s, d, a] = await Promise.all([
          facultyService.getAllSchools(),
          facultyService.getAllDepartments(),
          facultyService.getAllAreas(),
        ]);
        setSchools(s);
        setDepartments(d);
        setAreas(a);
      } catch (error) {
        const errorData = error.response?.data || { message: error.message };
        toast({
          title: 'Error loading dropdowns',
          description: errorData.errors ? errorData.errors.join('\n') : errorData.message,
          status: 'error',
          duration: 3000,
          isClosable: true,
        });
      } finally {
        setLoadingDropdowns(false);
      }
    };
    fetchDropdowns();
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset page to 1 when filters or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [globalFilters, columnFilters, sortField, sortDir]);

  // Fetch data
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const filters = { ...globalFilters };
        for (const col in columnFilters) {
          if (columnFilters[col].length > 0) {
            filters[col] = columnFilters[col].join(',');
          }
        }
        const data = await facultyService.getFaculty(currentPage, 100, filters, sortField, sortDir);
        setFacultyData(data);
      } catch (error) {
        const errorData = error.response?.data || { message: error.message };
        toast({
          title: 'Error loading data',
          description: errorData.errors ? errorData.errors.join('\n') : errorData.message,
          status: 'error',
          duration: 3000,
          isClosable: true,
        });
      } finally {
        setIsLoading(false);
        setLoadingFilters({});
      }
    };

    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  // Handle import
  const handleImport = async () => {
    try {
      const response = await facultyService.importFacultySheet();
      toast({
        title: 'Success',
        description: response.message,
        status: 'success',
        duration: 3000,
      });
      // Refresh data
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) {
          filters[col] = columnFilters[col].join(',');
        }
      }
      const data = await facultyService.getFaculty(1, 100, filters, sortField, sortDir);
      setFacultyData(data);
      setCurrentPage(1);
    } catch (error) {
      const errorData = error.response?.data || { message: error.message };
      toast({
        title: errorData.errors ? 'Import Errors' : 'Error',
        description: errorData.errors ? errorData.errors.join('\n') : errorData.message,
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    }
  };

  // Handle view more
  const handleViewMore = (faculty) => {
    setViewedFaculty(faculty);
    setViewModalOpen(true);
  };

  // Handle create click
  const handleCreateClick = () => {
    setSelectedFaculty(null);
    setEditForm(initialEditForm);
    onOpen();
  };

  // Handle edit click
  const handleEditClick = (faculty) => {
    setSelectedFaculty(faculty);
    setEditForm({
      employee_id: faculty.employee_id || '',
      name: faculty.name || '',
      designation: faculty.designation || '',
      school_id: faculty.school_id ? faculty.school_id.toString() : '',
      reporting_manager: faculty.reporting_manager || '',
      department_id: faculty.department_id ? faculty.department_id.toString() : '',
      area_id: faculty.area_id ? faculty.area_id.toString() : '',
      active: faculty.active === 'true',
      sfdcid: faculty.sfdcid || '',
      email: faculty.email || '',
      mobile: faculty.mobile || '',
      regular_visiting: faculty.regular_visiting || '',
      pan_card_number: faculty.pan_card_number || '',
      pan_card_attachment: faculty.pan_card_attachment || '',
      aadhar_card_number: faculty.aadhar_card_number || '',
      aadhar_card_attachment: faculty.aadhar_card_attachment || '',
      gst_number: faculty.gst_number || '',
      company_name: faculty.company_name || '',
      self_photo: faculty.self_photo || '',
      address: faculty.address || '',
      cancel_cheque_copy: faculty.cancel_cheque_copy || '',
      workload: faculty.workload || '',
    });
    onOpen();
  };

  // Handle form submit
  const handleSubmit = async () => {
    try {
      const submitData = {
        ...editForm,
        school_id: editForm.school_id ? parseInt(editForm.school_id) : null,
        department_id: editForm.department_id ? parseInt(editForm.department_id) : null,
        area_id: editForm.area_id ? parseInt(editForm.area_id) : null,
        active: editForm.active,
        workload: editForm.workload ? parseInt(editForm.workload) : null,
      };
      let updated;
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) {
          filters[col] = columnFilters[col].join(',');
        }
      }
      if (selectedFaculty) {
        updated = await facultyService.updateFaculty(selectedFaculty.id, submitData);
        setFacultyData(prev => ({
          ...prev,
          data: prev.data.map(f => f.id === selectedFaculty.id ? { ...f, ...updated.faculty } : f)
        }));
        toast({
          title: 'Success',
          description: 'Faculty updated successfully',
          status: 'success',
          duration: 2000,
        });
      } else {
        updated = await facultyService.createFaculty(submitData);
        const data = await facultyService.getFaculty(1, 100, filters, sortField, sortDir);
        setFacultyData(data);
        setCurrentPage(1);
        toast({
          title: 'Success',
          description: 'Faculty created successfully',
          status: 'success',
          duration: 2000,
        });
      }
      onClose();
      setSelectedFaculty(null);
      setEditForm(initialEditForm);
    } catch (error) {
      const errorData = error.response?.data || { message: error.message };
      toast({
        title: 'Error',
        description: errorData.errors ? errorData.errors.join('\n') : errorData.message,
        status: 'error',
        duration: 3000,
        isClosable: true,
      });
    }
  };

  // Handle delete
  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this faculty?')) return;
    try {
      await facultyService.deleteFaculty(id);
      const filters = { ...globalFilters };
      for (const col in columnFilters) {
        if (columnFilters[col].length > 0) {
          filters[col] = columnFilters[col].join(',');
        }
      }
      const data = await facultyService.getFaculty(currentPage, 100, filters, sortField, sortDir);
      setFacultyData(data);
      toast({
        title: 'Success',
        description: 'Faculty deleted successfully',
        status: 'success',
        duration: 2000,
      });
    } catch (error) {
      const errorData = error.response?.data || { message: error.message };
      toast({
        title: 'Error',
        description: errorData.errors ? errorData.errors.join('\n') : errorData.message,
        status: 'error',
        duration: 3000,
        isClosable: true,
      });
    }
  };

  // Pagination handlers
  const goToPreviousPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (currentPage < facultyData.pages) setCurrentPage(currentPage + 1);
  };

  // Handle individual checkbox change
  const handleCheckboxChange = (column, val, isChecked) => {
    setLoadingFilters(prev => ({
      ...prev,
      [column]: {
        ...prev[column],
        [val || 'blank']: true,
      }
    }));

    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val)) {
          current.push(val);
        }
      } else {
        const index = current.indexOf(val);
        if (index > -1) {
          current.splice(index, 1);
        }
      }
      return { ...prev, [column]: current };
    });
  };

  // Handle sort
  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };

  // Regular/Visiting display
  const getRegularVisitingDisplay = (value) => {
    if (!value) return <Text color={textColor}>N/A</Text>;
    switch (value) {
      case 'R':
        return <Text fontWeight="bold" color="green.600">R</Text>;
      case 'V':
        return <Text fontWeight="bold" color="orange.600">V</Text>;
      default:
        return <Text color={textColor}>{value}</Text>;
    }
  };

// ── Secure Image Component ──────────────────────────────────────────────────
function SecureImage({ url, name, size = 'md', ...props }) {
  const [src, setSrc] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let objectUrl = null
    if (url) {
      setLoading(true)
      facultyProfileService.getFileBlobUrl(url)
        .then(u => {
          objectUrl = u
          setSrc(u)
        })
        .catch(() => setSrc(null))
        .finally(() => setLoading(false))
    } else {
      setSrc(null)
      setLoading(false)
    }
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [url])

  if (loading) return <Center w="40px" h="40px"><Spinner size="xs" color="vrv.500" /></Center>

  return <Avatar size={size} name={name} src={src} {...props} />
}

// ── Secure Attachment Preview ────────────────────────────────────────────────
function AttachmentPreview({ employee_id, type, label }) {
  const [previewing, setPreviewing] = useState(false)
  const url = employee_id ? facultyProfileService.getAttachmentUrl(employee_id, type) : null

  const handlePreview = async (e) => {
    e.preventDefault()
    if (!url) return
    setPreviewing(true)
    try {
      const blobUrl = await facultyProfileService.getFileBlobUrl(url)
      window.open(blobUrl, '_blank')
    } catch (err) {
      console.error('Preview failed', err)
    } finally { setPreviewing(false) }
  }

  if (!url) return null

  return (
    <Tooltip label={`View ${label}`}>
      <Button
        size="xs"
        variant="link"
        colorScheme="blue"
        onClick={handlePreview}
        isLoading={previewing}
        leftIcon={<Icon as={EyeIcon} className="h-3 w-3" />}
      >
        View {label}
      </Button>
    </Tooltip>
  )
}

  // Filter Popover Content Component
  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);

    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));

      const timer = setTimeout(async () => {
        try {
          const vals = await facultyService.getUnique(column, filterText);
          const sorted = vals.sort((a, b) => {
            const aStr = a.label;
            const bStr = b.label;
            const aLc = aStr.toLowerCase();
            const bLc = bStr.toLowerCase();
            const aStarts = aLc.startsWith(lcFilter);
            const bStarts = bLc.startsWith(lcFilter);
            if (aStarts !== bStarts) return aStarts ? -1 : 1;
            return aStr.localeCompare(bStr);
          });
          setFilteredValues(sorted);
        } catch (error) {
          console.error(`Error fetching filtered unique for ${column}:`, error);
        }
      }, 300);

      return () => clearTimeout(timer);
    }, [filterText, column]);

    const handleSelectAll = () => {
      const loadObj = {};
      filteredValues.forEach(item => {
        loadObj[String(item.value)] = true;
      });
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));

      const fullFiltered = filteredValues.map(item => String(item.value));
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = {};
      current.forEach(val => {
        loadObj[val || 'blank'] = true;
      });
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'ASC')}>Sort A to Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'DESC')}>Sort Z to A</Button>
        <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
        <Input
          placeholder="Search"
          size="sm"
          value={filterText}
          onChange={e => setFilterText(e.target.value)}
        />
        <Flex justify="space-between" align="center">
          <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
          <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
          <Text fontSize="sm">{filteredValues.length + (blanksMatch ? 1 : 0)}</Text>
        </Flex>
        <Virtuoso
          style={{ height: '150px', width: '100%' }}
          data={[...(blanksMatch ? [{ value: '', label: '(Blanks)' }] : []), ...filteredValues]}
          itemContent={(index, item) => {
            const val = String(item.value);
            const label = item.label;
            const key = val || 'blank';
            return (
              <Flex key={key} align="center" w="full">
                <Checkbox
                  value={val}
                  isChecked={columnFilters[column]?.includes(val)}
                  onChange={e => handleCheckboxChange(column, val, e.target.checked)}
                >
                  {label}
                </Checkbox>
                {loadingFilters[column]?.[val || 'blank'] && <Spinner size="xs" ml="auto" />}
              </Flex>
            );
          }}
        />
      </VStack>
    );
  };

  // Render filter popover
  const renderFilterPopover = (column) => {
    return (
      <Popover placement="bottom-end">
        <PopoverTrigger>
          <IconButton
            icon={<FunnelIcon className="h-4 w-4" />}
            variant="ghost"
            size="sm"
            aria-label={`Filter ${column}`}
          />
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
                  <Text fontSize="2xl" fontWeight="bold" color="gray.700">
                    Visiting Faculty Records
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Manage faculty records
                  </Text>
                </>
              )}
            </Box>

            <VStack align="flex-end" spacing={2}>
              <HStack spacing={2}>
                <Tooltip label="Import from Google Sheet" hasArrow>
                  <IconButton
                    icon={<CloudArrowUpIcon className="h-5 w-5" />}
                    onClick={handleImport}
                    aria-label="Import Faculty"
                  />
                </Tooltip>
                <Tooltip label="Add Faculty" hasArrow>
                  <IconButton
                    icon={<PlusIcon className="h-5 w-5" />}
                    onClick={handleCreateClick}
                    aria-label="Add Faculty"
                  />
                </Tooltip>
              </HStack>
            </VStack>
          </Flex>

          {/* Search, Clear, and Pagination in one row */}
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
                    placeholder="Search faculty..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                )}
                {(!isLoading && searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
              </InputGroup>
              {hasFilters && !isLoading && (
                <Tooltip label="Clear all filters" hasArrow>
                  <IconButton
                    icon={<XMarkIcon className="h-5 w-5" />}
                    variant="ghost"
                    onClick={() => setColumnFilters(initialColumnFilters)}
                    aria-label="Clear all filters"
                  />
                </Tooltip>
              )}
            </HStack>
            {isLoading ? (
              <Skeleton height="40px" width="200px" borderRadius="md" />
            ) : (
              <ButtonGroup isAttached>
                <IconButton
                  icon={<ChevronLeftIcon className="h-5 w-5" />}
                  onClick={goToPreviousPage}
                  isDisabled={currentPage === 1}
                  aria-label="Previous page"
                />
                <Button minWidth="100px">
                  Page {currentPage} of {facultyData.pages}
                </Button>
                <IconButton
                  icon={<ChevronRightIcon className="h-5 w-5" />}
                  onClick={goToNextPage}
                  isDisabled={currentPage === facultyData.pages}
                  aria-label="Next page"
                />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${facultyData.data.length} of ${facultyData.total} records`}
          </Text>
        </Box>

        {/* Faculty Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Table>
                  <Thead>
                    <Tr bg={gradientBg}>
                      {[...Array(12)].map((_, i) => (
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
                  data={facultyData.data || []}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: 'gray.50' }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={12} textAlign="center" py={8} borderColor={borderColor}>
                          No records found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        Employee ID
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        SFDC ID
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        Name
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Designation</Text>
                          {renderFilterPopover('designation')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>School</Text>
                          {renderFilterPopover('school')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Department</Text>
                          {renderFilterPopover('department')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Area</Text>
                          {renderFilterPopover('area')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        Reporting Manager
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Workload</Text>
                          {renderFilterPopover('workload')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Regular/Visiting</Text>
                          {renderFilterPopover('regular_visiting')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text>Active</Text>
                          {renderFilterPopover('active')}
                        </Flex>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, record) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.employee_id || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.sfdcid || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.name || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.designation || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.school?.name || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.department?.name || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.area?.name || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.reporting_manager || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.workload || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        {getRegularVisitingDisplay(record.regular_visiting)}
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {record.active === 'true' ? 'Yes' : 'No'}
                        </Text>
                      </Td>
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
                          <Tooltip label="View more details" hasArrow>
                            <IconButton
                              icon={<EyeIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="gray"
                              size="sm"
                              onClick={() => handleViewMore(record)}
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
              ) : facultyData.data.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                facultyData.data.map(record => (
                  <Card key={record.id} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="sm">Employee ID: {record.employee_id || 'N/A'}</Text>
                      <Text fontSize="sm">SFDC ID: {record.sfdcid || 'N/A'}</Text>
                      <Text fontSize="sm">Name: {record.name || 'N/A'}</Text>
                      <Text fontSize="sm">Designation: {record.designation || 'N/A'}</Text>
                      <Text fontSize="sm">School: {record.school?.name || 'N/A'}</Text>
                      <Text fontSize="sm">Department: {record.department?.name || 'N/A'}</Text>
                      <Text fontSize="sm">Area: {record.area?.name || 'N/A'}</Text>
                      <Text fontSize="sm">Reporting Manager: {record.reporting_manager || 'N/A'}</Text>
                      <Text fontSize="sm">Workload: {record.workload || 'N/A'}</Text>
                      <Text fontSize="sm">Regular/Visiting: {getRegularVisitingDisplay(record.regular_visiting)}</Text>
                      <Text fontSize="sm">Active: {record.active === 'true' ? 'Yes' : 'No'}</Text>
                      <HStack spacing={2}>
                        <IconButton
                          icon={<PencilSquareIcon className="h-4 w-4" />}
                          variant="outline"
                          colorScheme="blue"
                          size="sm"
                          onClick={() => handleEditClick(record)}
                        />
                        <IconButton
                          icon={<EyeIcon className="h-4 w-4" />}
                          variant="outline"
                          colorScheme="gray"
                          size="sm"
                          onClick={() => handleViewMore(record)}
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

      {/* Edit/Create Modal */}
      <Modal isOpen={isOpen} onClose={onClose} size="6xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{selectedFaculty ? 'Edit Faculty Record' : 'Create Faculty Record'}</ModalHeader>
          <ModalCloseButton />
          <ModalBody maxH="80vh" overflowY="auto">
            {loadingDropdowns ? (
              <Flex justify="center" py={8}>
                <Spinner />
              </Flex>
            ) : (
              <SimpleGrid columns={2} spacing={4}>
                <FormControl>
                  <FormLabel>Employee ID</FormLabel>
                  <Input
                    value={editForm.employee_id}
                    onChange={e => setEditForm(prev => ({ ...prev, employee_id: e.target.value }))}
                    placeholder="Enter employee ID"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>SFDC ID</FormLabel>
                  <Input
                    value={editForm.sfdcid}
                    onChange={e => setEditForm(prev => ({ ...prev, sfdcid: e.target.value }))}
                    placeholder="Enter SFDC ID"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Name</FormLabel>
                  <Input
                    value={editForm.name}
                    onChange={e => setEditForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Enter name"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Designation</FormLabel>
                  <Input
                    value={editForm.designation}
                    onChange={e => setEditForm(prev => ({ ...prev, designation: e.target.value }))}
                    placeholder="Enter designation"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>School</FormLabel>
                  <Select
                    value={editForm.school_id}
                    onChange={e => setEditForm(prev => ({ ...prev, school_id: e.target.value }))}
                    placeholder="Select School"
                  >
                    {schools.map(s => (
                      <option key={s.id} value={s.id.toString()}>{s.name}</option>
                    ))}
                  </Select>
                </FormControl>

                <FormControl>
                  <FormLabel>Department</FormLabel>
                  <Select
                    value={editForm.department_id}
                    onChange={e => setEditForm(prev => ({ ...prev, department_id: e.target.value }))}
                    placeholder="Select Department"
                  >
                    {departments.map(d => (
                      <option key={d.id} value={d.id.toString()}>{d.name}</option>
                    ))}
                  </Select>
                </FormControl>

                <FormControl>
                  <FormLabel>Area</FormLabel>
                  <Select
                    value={editForm.area_id}
                    onChange={e => setEditForm(prev => ({ ...prev, area_id: e.target.value }))}
                    placeholder="Select Area"
                  >
                    {areas.map(a => (
                      <option key={a.id} value={a.id.toString()}>{a.name}</option>
                    ))}
                  </Select>
                </FormControl>

                <FormControl>
                  <FormLabel>Reporting Manager</FormLabel>
                  <Input
                    value={editForm.reporting_manager}
                    onChange={e => setEditForm(prev => ({ ...prev, reporting_manager: e.target.value }))}
                    placeholder="Enter reporting manager"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Email</FormLabel>
                  <Input
                    value={editForm.email}
                    onChange={e => setEditForm(prev => ({ ...prev, email: e.target.value }))}
                    placeholder="Enter email"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Mobile</FormLabel>
                  <Input
                    value={editForm.mobile}
                    onChange={e => setEditForm(prev => ({ ...prev, mobile: e.target.value }))}
                    placeholder="Enter mobile"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Regular Visiting</FormLabel>
                  <Input
                    value={editForm.regular_visiting}
                    onChange={e => setEditForm(prev => ({ ...prev, regular_visiting: e.target.value }))}
                    placeholder="Enter R or V"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>PAN Card Number</FormLabel>
                  <Input
                    value={editForm.pan_card_number}
                    onChange={e => setEditForm(prev => ({ ...prev, pan_card_number: e.target.value }))}
                    placeholder="Enter PAN number"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>PAN Card Attachment</FormLabel>
                  <Input
                    value={editForm.pan_card_attachment}
                    onChange={e => setEditForm(prev => ({ ...prev, pan_card_attachment: e.target.value }))}
                    placeholder="Enter attachment URL/path"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Aadhar Card Number</FormLabel>
                  <Input
                    value={editForm.aadhar_card_number}
                    onChange={e => setEditForm(prev => ({ ...prev, aadhar_card_number: e.target.value }))}
                    placeholder="Enter Aadhar number"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Aadhar Card Attachment</FormLabel>
                  <Input
                    value={editForm.aadhar_card_attachment}
                    onChange={e => setEditForm(prev => ({ ...prev, aadhar_card_attachment: e.target.value }))}
                    placeholder="Enter attachment URL/path"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>GST Number</FormLabel>
                  <Input
                    value={editForm.gst_number}
                    onChange={e => setEditForm(prev => ({ ...prev, gst_number: e.target.value }))}
                    placeholder="Enter GST number"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Company Name</FormLabel>
                  <Input
                    value={editForm.company_name}
                    onChange={e => setEditForm(prev => ({ ...prev, company_name: e.target.value }))}
                    placeholder="Enter company name"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Self Photo</FormLabel>
                  <Input
                    value={editForm.self_photo}
                    onChange={e => setEditForm(prev => ({ ...prev, self_photo: e.target.value }))}
                    placeholder="Enter photo URL/path"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Address</FormLabel>
                  <Input
                    value={editForm.address}
                    onChange={e => setEditForm(prev => ({ ...prev, address: e.target.value }))}
                    placeholder="Enter address"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Cancel Cheque Copy</FormLabel>
                  <Input
                    value={editForm.cancel_cheque_copy}
                    onChange={e => setEditForm(prev => ({ ...prev, cancel_cheque_copy: e.target.value }))}
                    placeholder="Enter cheque copy URL/path"
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Workload</FormLabel>
                  <Input
                    type="number"
                    value={editForm.workload}
                    onChange={e => setEditForm(prev => ({ ...prev, workload: e.target.value }))}
                    placeholder="Enter workload"
                  />
                </FormControl>

                <Box gridColumn="1 / -1">
                  <FormControl>
                    <Checkbox
                      isChecked={editForm.active}
                      onChange={e => setEditForm(prev => ({ ...prev, active: e.target.checked }))}
                    >
                      Active
                    </Checkbox>
                  </FormControl>
                </Box>
              </SimpleGrid>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={onClose}>
              Cancel
            </Button>
            <Button colorScheme="blue" onClick={handleSubmit} isDisabled={loadingDropdowns}>
              {selectedFaculty ? 'Save Changes' : 'Create'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* View More Modal */}
      <Modal isOpen={viewModalOpen} onClose={() => setViewModalOpen(false)} size="2xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Faculty Details</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {viewedFaculty && (
              <Stack spacing={6}>
                {/* Profile Photo */}
                {viewedFaculty.employee_id && (
                  <Box>
                    <FormLabel>Profile Photo</FormLabel>
                    <SecureImage
                      url={facultyProfileService.getAttachmentUrl(viewedFaculty.employee_id, 'photo')}
                      name={viewedFaculty.name}
                      size="xl"
                      borderRadius="md"
                    />
                  </Box>
                )}

                {/* Contact Information */}
                <Box>
                  <Heading size="sm" mb={3}>Contact Information</Heading>
                  <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                    <FormControl>
                      <FormLabel>Email</FormLabel>
                      <Text fontSize="sm" color={textColor}>{viewedFaculty.email || 'N/A'}</Text>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Mobile</FormLabel>
                      <Text fontSize="sm" color={textColor}>{viewedFaculty.mobile || 'N/A'}</Text>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Address</FormLabel>
                      <Text fontSize="sm" color={textColor}>{viewedFaculty.address || 'N/A'}</Text>
                    </FormControl>
                  </SimpleGrid>
                </Box>

                {/* Documents */}
                <Box>
                  <Heading size="sm" mb={3}>Documents</Heading>
                  <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                    <FormControl>
                      <FormLabel>PAN Card Number</FormLabel>
                      <Text fontSize="sm" color={textColor}>{viewedFaculty.pan_card_number || 'N/A'}</Text>
                    </FormControl>
                     <FormControl>
                      <FormLabel>PAN Card Attachment</FormLabel>
                      <AttachmentPreview employee_id={viewedFaculty.employee_id} type="pan" label="PAN" />
                    </FormControl>
                    <FormControl>
                      <FormLabel>Aadhar Card Number</FormLabel>
                      <Text fontSize="sm" color={textColor}>{viewedFaculty.aadhar_card_number || 'N/A'}</Text>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Aadhar Card Attachment</FormLabel>
                      <AttachmentPreview employee_id={viewedFaculty.employee_id} type="aadhar" label="Aadhar" />
                    </FormControl>
                  </SimpleGrid>
                </Box>

                {/* Company Information */}
                <Box>
                  <Heading size="sm" mb={3}>Company Information</Heading>
                  <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                    <FormControl>
                      <FormLabel>GST Number</FormLabel>
                      <Text fontSize="sm" color={textColor}>{viewedFaculty.gst_number || 'N/A'}</Text>
                    </FormControl>
                    <FormControl>
                      <FormLabel>Company Name</FormLabel>
                      <Text fontSize="sm" color={textColor}>{viewedFaculty.company_name || 'N/A'}</Text>
                    </FormControl>
                  </SimpleGrid>
                </Box>

                {/* Banking */}
                <Box>
                  <Heading size="sm" mb={3}>Banking</Heading>
                  <FormControl>
                    <FormLabel>Cancel Cheque Copy</FormLabel>
                    <AttachmentPreview employee_id={viewedFaculty.employee_id} type="cheque" label="Cheque" />
                  </FormControl>
                </Box>

                {/* Workload */}
                <Box>
                  <Heading size="sm" mb={3}>Workload</Heading>
                  <Text fontSize="sm" color={textColor}>{viewedFaculty.workload || 'N/A'}</Text>
                </Box>
              </Stack>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default Faculty;
