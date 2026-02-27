// src/components/CourseAreaMasterManager.jsx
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
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  Skeleton,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  TrashIcon,
  PlusIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  CloudArrowDownIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso, Virtuoso } from 'react-virtuoso';
import { courseAreaMasterService } from '../services/courseAreaMasterService';
import { classroomMasterService } from '../services/classroomMasterService';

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

const SkeletonRow = ({ numCols }) => (
  <Tr>
    {[...Array(numCols)].map((_, i) => (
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
      <Skeleton height="32px" width="40px" borderRadius="full" />
    </VStack>
  </Card>
);

function CourseAreaMasterManager() {
  const [activeTab, setActiveTab] = useState(0);
  const [courseAreaMasters, setCourseAreaMasters] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [classroomMasters, setClassroomMasters] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState({ courseAreaMaster: true, classroomMaster: true });
  const [selectedEntity, setSelectedEntity] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    courseAreaMaster: { area: [], course_code: [], transcript_course_name: [], level: [], active: [], course_id: [], credits_for_area: [] },
    classroomMaster: { building_name: [], classroom_code: [], classroom_desc: [], capacity: [], classroom_type: [] },
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState({ courseAreaMaster: 1, classroomMaster: 1 });
  const [isImporting, setIsImporting] = useState(false);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const tabData = [
    { key: 'courseAreaMaster', service: courseAreaMasterService, filterable: ['area', 'course_code', 'transcript_course_name', 'level', 'active', 'course_id', 'credits_for_area'], columns: ['Area', 'Course Code', 'Transcript Course Name', 'Level', 'Active', 'Course ID', 'Credits for Area'] },
    { key: 'classroomMaster', service: classroomMasterService, filterable: ['building_name', 'classroom_code', 'classroom_desc', 'capacity', 'classroom_type'], columns: ['Building Name', 'Classroom Code', 'Classroom Desc', 'Capacity', 'Classroom Type'] },
  ];

  const getCurrentData = () => {
    switch (activeTab) {
      case 0: return courseAreaMasters;
      case 1: return classroomMasters;
      default: return { data: [], total: 0, page: 1, pages: 1 };
    }
  };

  const setCurrentData = (data) => {
    switch (activeTab) {
      case 0: setCourseAreaMasters(data); break;
      case 1: setClassroomMasters(data); break;
    }
  };

  const currentData = getCurrentData();

  const currentPageNum = activeTab === 0 ? currentPage.courseAreaMaster : currentPage.classroomMaster;
  const setCurrentPageNum = (page) => {
    const newPages = { ...currentPage };
    newPages[tabData[activeTab].key] = page;
    setCurrentPage(newPages);
  };
  const currentIsLoading = activeTab === 0 ? isLoading.courseAreaMaster : isLoading.classroomMaster;
  const setCurrentIsLoading = (loading) => {
    const newLoading = { ...isLoading };
    newLoading[tabData[activeTab].key] = loading;
    setIsLoading(newLoading);
  };

  const hasFilters = Object.values(columnFilters[tabData[activeTab].key] || {}).some(arr => arr.length > 0);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset page to 1 when filters or sort change
  useEffect(() => {
    setCurrentPageNum(1);
  }, [globalFilters, columnFilters, sortField, sortDir, activeTab]);

  // Fetch data for current tab
  useEffect(() => {
    const fetchData = async () => {
      setCurrentIsLoading(true);
      try {
        const filters = { ...globalFilters };
        for (const col in columnFilters[tabData[activeTab].key]) {
          if (columnFilters[tabData[activeTab].key][col].length > 0) {
            filters[col] = columnFilters[tabData[activeTab].key][col].join(',');
          }
        }
        let data;
        const currentTabKey = tabData[activeTab].key;
        if (currentTabKey === 'courseAreaMaster') {
          data = await tabData[activeTab].service.getCourseAreaMasters(currentPageNum, 100, filters, sortField, sortDir);
        } else if (currentTabKey === 'classroomMaster') {
          data = await tabData[activeTab].service.getClassroomMasters(currentPageNum, 100, filters, sortField, sortDir);
        }
        setCurrentData(data);
      } catch (error) {
        toast({
          title: `Error loading ${tabData[activeTab].key}`,
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        setCurrentIsLoading(false);
        setLoadingFilters({});
      }
    };

    fetchData();
  }, [currentPageNum, globalFilters, columnFilters, sortField, sortDir, activeTab]);

  // Handle tab change
  const handleTabChange = (index) => {
    setActiveTab(index);
    setGlobalFilters({ search: '' });
    setSearchInput('');
    setColumnFilters(initialColumnFilters);
    setSortField('');
    setSortDir('');
    setCurrentPageNum(1);
  };

  // Handle create click
  const handleCreateClick = () => {
    setSelectedEntity(null);
    const currentTabKey = tabData[activeTab].key;
    let formInit = {};
    if (currentTabKey === 'courseAreaMaster') {
      formInit = { area: '', course_code: '', transcript_course_name: '', level: '', active: '', course_id: '', credits_for_area: '' };
    } else if (currentTabKey === 'classroomMaster') {
      formInit = { building_name: '', classroom_code: '', classroom_desc: '', capacity: '', classroom_type: '' };
    }
    setEditForm(formInit);
    onOpen();
  };

  // Handle edit click
  const handleEditClick = (entity) => {
    setSelectedEntity(entity);
    const currentTabKey = tabData[activeTab].key;
    let formInit = {};
    if (currentTabKey === 'courseAreaMaster') {
      formInit = {
        area: entity.area || '',
        course_code: entity.course_code || '',
        transcript_course_name: entity.transcript_course_name || '',
        level: entity.level || '',
        active: entity.active || '',
        course_id: entity.course_id || '',
        credits_for_area: entity.credits_for_area || ''
      };
    } else if (currentTabKey === 'classroomMaster') {
      formInit = {
        building_name: entity.building_name || '',
        classroom_code: entity.classroom_code || '',
        classroom_desc: entity.classroom_desc || '',
        capacity: entity.capacity || '',
        classroom_type: entity.classroom_type || ''
      };
    }
    setEditForm(formInit);
    onOpen();
  };

  // Handle form submit
  const handleSubmit = async () => {
    try {
      let updated;
      const filters = { ...globalFilters };
      for (const col in columnFilters[tabData[activeTab].key]) {
        if (columnFilters[tabData[activeTab].key][col].length > 0) {
          filters[col] = columnFilters[tabData[activeTab].key][col].join(',');
        }
      }
      const currentTabKey = tabData[activeTab].key;
      if (selectedEntity) {
        if (currentTabKey === 'courseAreaMaster') {
          updated = await tabData[activeTab].service.updateCourseAreaMaster(selectedEntity.id, {
            area: editForm.area,
            course_code: editForm.course_code,
            transcript_course_name: editForm.transcript_course_name,
            level: editForm.level,
            active: editForm.active,
            course_id: editForm.course_id,
            credits_for_area: editForm.credits_for_area,
          });
        } else if (currentTabKey === 'classroomMaster') {
          updated = await tabData[activeTab].service.updateClassroomMaster(selectedEntity.id, {
            building_name: editForm.building_name,
            classroom_code: editForm.classroom_code,
            classroom_desc: editForm.classroom_desc,
            capacity: editForm.capacity,
            classroom_type: editForm.classroom_type,
          });
        }
        setCurrentData(prev => ({
          ...prev,
          data: prev.data.map(e => e.id === selectedEntity.id ? { ...e, ...updated.courseAreaMaster || updated.classroomMaster } : e)
        }));
        toast({
          title: 'Success',
          description: `${currentTabKey} updated successfully`,
          status: 'success',
          duration: 2000,
        });
      } else {
        if (currentTabKey === 'courseAreaMaster') {
          updated = await tabData[activeTab].service.createCourseAreaMaster({
            area: editForm.area,
            course_code: editForm.course_code,
            transcript_course_name: editForm.transcript_course_name,
            level: editForm.level,
            active: editForm.active,
            course_id: editForm.course_id,
            credits_for_area: editForm.credits_for_area,
          });
        } else if (currentTabKey === 'classroomMaster') {
          updated = await tabData[activeTab].service.createClassroomMaster({
            building_name: editForm.building_name,
            classroom_code: editForm.classroom_code,
            classroom_desc: editForm.classroom_desc,
            capacity: editForm.capacity,
            classroom_type: editForm.classroom_type,
          });
        }
        const data = currentTabKey === 'courseAreaMaster' ? await tabData[activeTab].service.getCourseAreaMasters(1, 100, filters, sortField, sortDir) : currentTabKey === 'classroomMaster' ? await tabData[activeTab].service.getClassroomMasters(1, 100, filters, sortField, sortDir) : { data: [], total: 0 };
        setCurrentData(data);
        setCurrentPageNum(1);
        toast({
          title: 'Success',
          description: `${currentTabKey} created successfully`,
          status: 'success',
          duration: 2000,
        });
      }
      onClose();
      setSelectedEntity(null);
      setEditForm({});
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  // Handle delete
  const handleDelete = async (id) => {
    if (!window.confirm(`Are you sure you want to delete this ${tabData[activeTab].key}?`)) return;
    try {
      const currentTabKey = tabData[activeTab].key;
      if (currentTabKey === 'courseAreaMaster') {
        await tabData[activeTab].service.deleteCourseAreaMaster(id);
      } else if (currentTabKey === 'classroomMaster') {
        await tabData[activeTab].service.deleteClassroomMaster(id);
      }
      const filters = { ...globalFilters };
      for (const col in columnFilters[tabData[activeTab].key]) {
        if (columnFilters[tabData[activeTab].key][col].length > 0) {
          filters[col] = columnFilters[tabData[activeTab].key][col].join(',');
        }
      }
      const data = currentTabKey === 'courseAreaMaster' ? await tabData[activeTab].service.getCourseAreaMasters(currentPageNum, 100, filters, sortField, sortDir) : currentTabKey === 'classroomMaster' ? await tabData[activeTab].service.getClassroomMasters(currentPageNum, 100, filters, sortField, sortDir) : { data: [], total: 0 };
      setCurrentData(data);
      toast({
        title: 'Success',
        description: `${currentTabKey} deleted successfully`,
        status: 'success',
        duration: 2000,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  // Pagination handlers
  const goToPreviousPage = () => {
    if (currentPageNum > 1) setCurrentPageNum(currentPageNum - 1);
  };

  const goToNextPage = () => {
    if (currentPageNum < currentData.pages) setCurrentPageNum(currentPageNum + 1);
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
      const currentFilters = prev[tabData[activeTab].key] || {};
      const current = [...(currentFilters[column] || [])];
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
      return { ...prev, [tabData[activeTab].key]: { ...currentFilters, [column]: current } };
    });
  };

  // Handle sort
  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };

  // Handle import
  const handleImportFromSheet = async () => {
    setIsImporting(true);
    try {
      const result = await tabData[activeTab].service.importFromSheet();
      toast({
        title: 'Success',
        description: result.message,
        status: 'success',
        duration: 3000,
      });
      // Refresh data
      const filters = { ...globalFilters };
      for (const col in columnFilters[tabData[activeTab].key]) {
        if (columnFilters[tabData[activeTab].key][col].length > 0) {
          filters[col] = columnFilters[tabData[activeTab].key][col].join(',');
        }
      }
      const data = tabData[activeTab].key === 'courseAreaMaster' ? await tabData[activeTab].service.getCourseAreaMasters(1, 100, filters, sortField, sortDir) : tabData[activeTab].key === 'classroomMaster' ? await tabData[activeTab].service.getClassroomMasters(1, 100, filters, sortField, sortDir) : { data: [], total: 0 };
      setCurrentData(data);
      setCurrentPageNum(1);
    } catch (error) {
      toast({
        title: 'Error',
        description: error.response?.data?.message || error.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsImporting(false);
    }
  };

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
          let vals;
          const currentTabKey = tabData[activeTab].key;
          if (currentTabKey === 'courseAreaMaster') {
            vals = await tabData[activeTab].service.getUnique(column, filterText);
          } else if (currentTabKey === 'classroomMaster') {
            vals = await tabData[activeTab].service.getUnique(column, filterText);
          }
          const sorted = vals.sort((a, b) => a.localeCompare(b));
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
        loadObj[String(item)] = true;
      });
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));

      const fullFiltered = filteredValues;
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => {
        const currentFilters = prev[tabData[activeTab].key] || {};
        return { ...prev, [tabData[activeTab].key]: { ...currentFilters, [column]: fullFiltered } };
      });
    };

    const handleClear = () => {
      const current = columnFilters[tabData[activeTab].key]?.[column] || [];
      const loadObj = {};
      current.forEach(val => {
        loadObj[val || 'blank'] = true;
      });
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));
      setColumnFilters(prev => {
        const currentFilters = prev[tabData[activeTab].key] || {};
        return { ...prev, [tabData[activeTab].key]: { ...currentFilters, [column]: [] } };
      });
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
          data={[...(blanksMatch ? [{ value: '', label: '(Blanks)' }] : []), ...filteredValues.map(v => ({ value: v, label: v }))]}
          itemContent={(index, item) => {
            const val = String(item.value);
            const label = item.label;
            const key = val || 'blank';
            return (
              <Flex key={key} align="center" w="full">
                <Checkbox
                  value={val}
                  isChecked={columnFilters[tabData[activeTab].key]?.[column]?.includes(val)}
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

  // Render header for current tab
  const renderTabHeader = () => (
    <Flex justify="space-between" align="center" mb={4}>
      <Box>
        {currentIsLoading ? (
          <>
            <Skeleton height="32px" width="280px" mb={2} />
            <Skeleton height="20px" width="200px" />
          </>
        ) : (
          <>
            <Text fontSize="2xl" fontWeight="bold" color="gray.700">
              {tabData[activeTab].key === 'courseAreaMaster' ? 'Course Area Master Information' : 'Classroom Master Information'}
            </Text>
            <Text color={textColor} fontSize="sm">
              {tabData[activeTab].key === 'courseAreaMaster' ? 'Manage course area master records' : 'Manage classroom master records'}
            </Text>
          </>
        )}
      </Box>
      <HStack spacing={2}>
        <Tooltip label={`Import from Sheet for ${tabData[activeTab].key}`} hasArrow>
          <IconButton
            icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
            onClick={handleImportFromSheet}
            isDisabled={isImporting}
            aria-label={`Import from Sheet for ${tabData[activeTab].key}`}
          />
        </Tooltip>
        <Tooltip label={`Add ${tabData[activeTab].key}`} hasArrow>
          <IconButton
            icon={<PlusIcon className="h-5 w-5" />}
            onClick={handleCreateClick}
            aria-label={`Add ${tabData[activeTab].key}`}
          />
        </Tooltip>
      </HStack>
    </Flex>
  );

  // Render search and pagination
  const renderSearchAndPagination = () => (
    <Flex justify="space-between" align="center" mb={4}>
      <HStack spacing={2}>
        <InputGroup maxW={{ md: '300px' }}>
          <InputLeftElement pointerEvents="none">
            <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
          </InputLeftElement>
          {currentIsLoading ? (
            <Skeleton height="40px" flex="1" />
          ) : (
            <Input
              placeholder={`Search ${tabData[activeTab].key}...`}
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
            />
          )}
          {(!currentIsLoading && searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
        </InputGroup>
        {hasFilters && !currentIsLoading && (
          <Tooltip label="Clear all filters" hasArrow>
            <IconButton
              icon={<XMarkIcon className="h-5 w-5" />}
              variant="ghost"
              onClick={() => setColumnFilters(prev => ({ ...prev, [tabData[activeTab].key]: {} }))}
              aria-label="Clear all filters"
            />
          </Tooltip>
        )}
      </HStack>
      {currentIsLoading ? (
        <Skeleton height="40px" width="200px" borderRadius="md" />
      ) : (
        <ButtonGroup isAttached>
          <IconButton
            icon={<ChevronLeftIcon className="h-5 w-5" />}
            onClick={goToPreviousPage}
            isDisabled={currentPageNum === 1}
            aria-label="Previous page"
          />
          <Button minWidth="100px">
            Page {currentPageNum} of {currentData.pages}
          </Button>
          <IconButton
            icon={<ChevronRightIcon className="h-5 w-5" />}
            onClick={goToNextPage}
            isDisabled={currentPageNum === currentData.pages}
            aria-label="Next page"
          />
        </ButtonGroup>
      )}
    </Flex>
  );

  // Render table for current tab
  const renderTable = () => {
    const numCols = tabData[activeTab].columns.length;
    return (
      <Box overflowX="auto">
        {currentIsLoading ? (
          <Table>
            <Thead>
              <Tr bg={gradientBg}>
                {[...Array(numCols)].map((_, i) => (
                  <Th key={i} color="white">
                    <Skeleton height="20px" width="80%" />
                  </Th>
                ))}
                <Th color="white">
                  <Skeleton height="20px" width="80px" />
                </Th>
              </Tr>
            </Thead>
            <Tbody>
              {[...Array(8)].map((_, i) => (
                <SkeletonRow key={i} numCols={numCols + 1} />
              ))}
            </Tbody>
          </Table>
        ) : (
          <TableVirtuoso
            data={currentData.data || []}
            style={{ height: '50vh' }}
            components={{
              Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
              TableHead: Thead,
              TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: 'gray.50' }} />,
              TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
              EmptyPlaceholder: () => (
                <Tr>
                  <Td colSpan={tabData[activeTab].columns.length + 1} textAlign="center" py={8} borderColor={borderColor}>
                    No records found
                  </Td>
                </Tr>
              ),
            }}
            fixedHeaderContent={() => (
              <Tr bg={gradientBg}>
                {tabData[activeTab].columns.map((col, idx) => {
                  const field = col.toLowerCase().replace(/ /g, '_');
                  return (
                    <Th key={idx} color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text>{col}</Text>
                        {tabData[activeTab].filterable.includes(field) && renderFilterPopover(field)}
                      </Flex>
                    </Th>
                  );
                })}
                <Th color="white" borderBottom="1px solid white">Actions</Th>
              </Tr>
            )}
            itemContent={(index, record) => (
              <>
                {tabData[activeTab].columns.map((col, idx) => {
                  const field = col.toLowerCase().replace(/ /g, '_');
                  const value = record[field] || 'N/A';
                  return (
                    <Td key={idx} py={1} px={3} borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>
                        {value}
                      </Text>
                    </Td>
                  );
                })}
                <Td py={1} px={3} borderColor={borderColor}>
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
                    <Tooltip label="Delete record" hasArrow>
                      <IconButton
                        icon={<TrashIcon className="h-4 w-4" />}
                        variant="ghost"
                        colorScheme="red"
                        size="sm"
                        onClick={() => handleDelete(record.id)}
                      />
                    </Tooltip>
                  </HStack>
                </Td>
              </>
            )}
          />
        )}
      </Box>
    );
  };

  // Render mobile cards
  const renderMobileCards = () => (
    <Stack spacing={4} px={4} py={2}>
      {currentIsLoading ? (
        [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
      ) : currentData.data.length === 0 ? (
        <Text color={textColor}>No records found</Text>
      ) : (
        currentData.data.map(record => (
          <Card key={record.id} bg={bgColor} w="100%" p={4}>
            <Stack direction="column" align="start" spacing={2}>
              {tabData[activeTab].columns.map(col => {
                const field = col.toLowerCase().replace(/ /g, '_');
                const value = record[field] || 'N/A';
                return (
                  <Text key={field} fontSize="sm">{col}: {value}</Text>
                );
              })}
              <HStack spacing={2}>
                <IconButton
                  icon={<PencilSquareIcon className="h-4 w-4" />}
                  variant="outline"
                  colorScheme="blue"
                  size="sm"
                  onClick={() => handleEditClick(record)}
                />
                <IconButton
                  icon={<TrashIcon className="h-4 w-4" />}
                  variant="outline"
                  colorScheme="red"
                  size="sm"
                  onClick={() => handleDelete(record.id)}
                />
              </HStack>
            </Stack>
          </Card>
        ))
      )}
    </Stack>
  );

  // Global Search and Clear Filters text
  const renderShowingText = () => (
    <Text color={textColor} fontSize="sm" mb={4}>
      {currentIsLoading ? <Skeleton height="20px" width="180px" /> : `Showing ${currentData.data.length} of ${currentData.total} records`}
    </Text>
  );

  // Render modal
  const renderModal = () => {
    const currentTabKey = tabData[activeTab].key;
    return (
      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{selectedEntity ? `Edit ${currentTabKey}` : `Create ${currentTabKey}`}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Stack direction="column" spacing={4}>
              {currentTabKey === 'courseAreaMaster' ? (
                <>
                  <FormControl>
                    <FormLabel>Area</FormLabel>
                    <Input
                      value={editForm.area}
                      onChange={e => setEditForm(prev => ({ ...prev, area: e.target.value }))}
                      placeholder="Enter area"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Course Code</FormLabel>
                    <Input
                      value={editForm.course_code}
                      onChange={e => setEditForm(prev => ({ ...prev, course_code: e.target.value }))}
                      placeholder="Enter course code"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Transcript Course Name</FormLabel>
                    <Input
                      value={editForm.transcript_course_name}
                      onChange={e => setEditForm(prev => ({ ...prev, transcript_course_name: e.target.value }))}
                      placeholder="Enter transcript course name"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Level</FormLabel>
                    <Input
                      value={editForm.level}
                      onChange={e => setEditForm(prev => ({ ...prev, level: e.target.value }))}
                      placeholder="Enter level"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Active</FormLabel>
                    <Input
                      value={editForm.active}
                      onChange={e => setEditForm(prev => ({ ...prev, active: e.target.value }))}
                      placeholder="Enter active (e.g., TRUE)"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Course ID</FormLabel>
                    <Input
                      value={editForm.course_id}
                      onChange={e => setEditForm(prev => ({ ...prev, course_id: e.target.value }))}
                      placeholder="Enter course ID"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Credits for Area</FormLabel>
                    <Input
                      value={editForm.credits_for_area}
                      onChange={e => setEditForm(prev => ({ ...prev, credits_for_area: e.target.value }))}
                      placeholder="Enter credits for area"
                    />
                  </FormControl>
                </>
              ) : currentTabKey === 'classroomMaster' ? (
                <>
                  <FormControl>
                    <FormLabel>Building Name</FormLabel>
                    <Input
                      value={editForm.building_name}
                      onChange={e => setEditForm(prev => ({ ...prev, building_name: e.target.value }))}
                      placeholder="Enter building name"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Classroom Code</FormLabel>
                    <Input
                      value={editForm.classroom_code}
                      onChange={e => setEditForm(prev => ({ ...prev, classroom_code: e.target.value }))}
                      placeholder="Enter classroom code"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Classroom Desc</FormLabel>
                    <Input
                      value={editForm.classroom_desc}
                      onChange={e => setEditForm(prev => ({ ...prev, classroom_desc: e.target.value }))}
                      placeholder="Enter classroom description"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Capacity</FormLabel>
                    <Input
                      value={editForm.capacity}
                      onChange={e => setEditForm(prev => ({ ...prev, capacity: e.target.value }))}
                      placeholder="Enter capacity"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Classroom Type</FormLabel>
                    <Input
                      value={editForm.classroom_type}
                      onChange={e => setEditForm(prev => ({ ...prev, classroom_type: e.target.value }))}
                      placeholder="Enter classroom type"
                    />
                  </FormControl>
                </>
              ) : null}
            </Stack>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" mr={3} onClick={onClose}>
              Cancel
            </Button>
            <Button colorScheme="blue" onClick={handleSubmit}>
              {selectedEntity ? 'Save Changes' : 'Create'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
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
      <Tabs index={activeTab} onChange={handleTabChange} variant="enclosed-colored">
        <TabList justifyContent="center">
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Course Area Master</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Classroom Master</Tab>
        </TabList>
        <TabPanels>
          {tabData.map((tab, idx) => (
            <TabPanel key={idx}>
              <Card variant="outline" bg={bgColor} overflow="hidden">
                <Box px={6} py={4}>
                  {renderTabHeader()}
                  {renderSearchAndPagination()}
                  {renderShowingText()}
                  {displayMode === 'desktop' ? renderTable() : renderMobileCards()}
                </Box>
              </Card>
            </TabPanel>
          ))}
        </TabPanels>
      </Tabs>
      {renderModal()}
    </Box>
  );
}

export default CourseAreaMasterManager;