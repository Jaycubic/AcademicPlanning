// src/components/SDAHManager.jsx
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
import { schoolService } from '../services/schoolService';
import { departmentService } from '../services/departmentService';
import { areaService } from '../services/areaService';

function SDAHManager() {
  const [activeTab, setActiveTab] = useState(0);
  const [schools, setSchools] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [departments, setDepartments] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [areas, setAreas] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState({ school: true, department: true, area: true });
  const [selectedEntity, setSelectedEntity] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    school: { code: [], name: [] },
    department: { name: [], school: [] },
    area: { name: [], department: [] },
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState({ school: 1, department: 1, area: 1 });
  const [isImporting, setIsImporting] = useState(false);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');
  const [allSchools, setAllSchools] = useState([]);
  const [allDepartments, setAllDepartments] = useState([]);

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  const tabData = [
    { key: 'school', service: schoolService, filterable: ['code', 'name'], columns: ['Code', 'Name'], dataKey: 'schools' },
    { key: 'department', service: departmentService, filterable: ['name', 'school'], columns: ['Name', 'School'], dataKey: 'departments' },
    { key: 'area', service: areaService, filterable: ['name', 'department'], columns: ['Name', 'Department'], dataKey: 'areas' },
  ];

  const currentTab = tabData[activeTab];
  const currentData = activeTab === 0 ? schools : activeTab === 1 ? departments : areas;
  const setCurrentData = activeTab === 0 ? setSchools : activeTab === 1 ? setDepartments : setAreas;
  const currentPageNum = activeTab === 0 ? currentPage.school : activeTab === 1 ? currentPage.department : currentPage.area;
  const setCurrentPageNum = (page) => {
    const newPages = { ...currentPage };
    newPages[tabData[activeTab].key] = page;
    setCurrentPage(newPages);
  };
  const currentIsLoading = activeTab === 0 ? isLoading.school : activeTab === 1 ? isLoading.department : isLoading.area;
  const setCurrentIsLoading = (loading) => {
    const newLoading = { ...isLoading };
    newLoading[tabData[activeTab].key] = loading;
    setIsLoading(newLoading);
  };

  const hasFilters = Object.values(columnFilters[tabData[activeTab].key] || {}).some(arr => arr.length > 0);

  // Fetch dropdown data
  useEffect(() => {
    const fetchDropdowns = async () => {
      try {
        const [sch, dep] = await Promise.all([
          schoolService.getSchools(1, 1000, {}),
          departmentService.getDepartments(1, 1000, {}),
        ]);
        setAllSchools(sch.data);
        setAllDepartments(dep.data);
      } catch (error) {
        toast({
          title: 'Error loading dropdowns',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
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
    setCurrentPageNum(1);
  }, [globalFilters, columnFilters, sortField, sortDir, activeTab]);

  // Fetch data for current tab
  useEffect(() => {
    const fetchData = async () => {
      setCurrentIsLoading(true);
      try {
        const filters = { ...globalFilters };
        for (const col in columnFilters[currentTab.key]) {
          if (columnFilters[currentTab.key][col].length > 0) {
            filters[col] = columnFilters[currentTab.key][col].join(',');
          }
        }
        let data;
        if (currentTab.key === 'school') {
          data = await currentTab.service.getSchools(currentPageNum, 100, filters, sortField, sortDir);
        } else if (currentTab.key === 'department') {
          data = await currentTab.service.getDepartments(currentPageNum, 100, filters, sortField, sortDir);
        } else {
          data = await currentTab.service.getAreas(currentPageNum, 100, filters, sortField, sortDir);
        }
        setCurrentData(data);
      } catch (error) {
        toast({
          title: `Error loading ${currentTab.key}`,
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
    setEditForm(currentTab.key === 'school' ? { code: '', name: '' } : currentTab.key === 'department' ? { name: '', school_id: '' } : { name: '', department_id: '' });
    onOpen();
  };

  // Handle edit click
  const handleEditClick = (entity) => {
    setSelectedEntity(entity);
    setEditForm({
      ...(currentTab.key === 'school' ? { code: entity.code || '', name: entity.name || '' } : currentTab.key === 'department' ? { name: entity.name || '', school_id: entity.school_id ? entity.school_id.toString() : '' } : { name: entity.name || '', department_id: entity.department_id ? entity.department_id.toString() : '' }),
    });
    onOpen();
  };

  // Handle form submit
  const handleSubmit = async () => {
    try {
      let updated;
      const filters = { ...globalFilters };
      for (const col in columnFilters[currentTab.key]) {
        if (columnFilters[currentTab.key][col].length > 0) {
          filters[col] = columnFilters[currentTab.key][col].join(',');
        }
      }
      if (selectedEntity) {
        if (currentTab.key === 'school') {
          updated = await currentTab.service.updateSchool(selectedEntity.id, {
            code: editForm.code, description: editForm.name
          });
        } else if (currentTab.key === 'department') {
          updated = await currentTab.service.updateDepartment(selectedEntity.id, {
            description: editForm.name, school_id: editForm.school_id ? parseInt(editForm.school_id) : null
          });
        } else {
          updated = await currentTab.service.updateArea(selectedEntity.id, {
            name: editForm.name, department_id: editForm.department_id ? parseInt(editForm.department_id) : null
          });
        }
        setCurrentData(prev => ({
          ...prev,
          data: prev.data.map(e => e.id === selectedEntity.id ? { ...e, ...updated[currentTab.key] } : e)
        }));
        toast({
          title: 'Success',
          description: `${currentTab.key} updated successfully`,
          status: 'success',
          duration: 2000,
        });
      } else {
        if (currentTab.key === 'school') {
          updated = await currentTab.service.createSchool({
            code: editForm.code, description: editForm.name
          });
        } else if (currentTab.key === 'department') {
          updated = await currentTab.service.createDepartment({
            description: editForm.name, school_id: editForm.school_id ? parseInt(editForm.school_id) : null
          });
        } else {
          updated = await currentTab.service.createArea({
            name: editForm.name, department_id: editForm.department_id ? parseInt(editForm.department_id) : null
          });
        }
        const data = currentTab.key === 'school' ? await currentTab.service.getSchools(1, 100, filters, sortField, sortDir) :
          currentTab.key === 'department' ? await currentTab.service.getDepartments(1, 100, filters, sortField, sortDir) :
          await currentTab.service.getAreas(1, 100, filters, sortField, sortDir);
        setCurrentData(data);
        setCurrentPageNum(1);
        toast({
          title: 'Success',
          description: `${currentTab.key} created successfully`,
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
    if (!window.confirm(`Are you sure you want to delete this ${currentTab.key}?`)) return;
    try {
      if (currentTab.key === 'school') {
        await currentTab.service.deleteSchool(id);
      } else if (currentTab.key === 'department') {
        await currentTab.service.deleteDepartment(id);
      } else {
        await currentTab.service.deleteArea(id);
      }
      const filters = { ...globalFilters };
      for (const col in columnFilters[currentTab.key]) {
        if (columnFilters[currentTab.key][col].length > 0) {
          filters[col] = columnFilters[currentTab.key][col].join(',');
        }
      }
      const data = currentTab.key === 'school' ? await currentTab.service.getSchools(currentPageNum, 100, filters, sortField, sortDir) :
        currentTab.key === 'department' ? await currentTab.service.getDepartments(currentPageNum, 100, filters, sortField, sortDir) :
        await currentTab.service.getAreas(currentPageNum, 100, filters, sortField, sortDir);
      setCurrentData(data);
      toast({
        title: 'Success',
        description: `${currentTab.key} deleted successfully`,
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
      const currentFilters = prev[currentTab.key] || {};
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
      return { ...prev, [currentTab.key]: { ...currentFilters, [column]: current } };
    });
  };

  // Handle sort
  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };

  // Handle import for school
  const handleImportSDAH = async () => {
    if (activeTab !== 0) return;
    setIsImporting(true);
    try {
      const result = await schoolService.importSDAHFromSheet();
      toast({
        title: 'Success',
        description: result.message,
        status: 'success',
        duration: 3000,
      });
      // Refresh school data
      const filters = { ...globalFilters };
      for (const col in columnFilters.school) {
        if (columnFilters.school[col].length > 0) {
          filters[col] = columnFilters.school[col].join(',');
        }
      }
      const data = await schoolService.getSchools(1, 100, filters, sortField, sortDir);
      setSchools(data);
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
          if (currentTab.key === 'school') {
            vals = await currentTab.service.getUnique(column, filterText);
          } else if (currentTab.key === 'department') {
            vals = await currentTab.service.getUnique(column, filterText);
          } else {
            vals = await currentTab.service.getUnique(column, filterText);
          }
          const sorted = vals.sort((a, b) => a.label.localeCompare(b.label));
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
      setColumnFilters(prev => {
        const currentFilters = prev[currentTab.key] || {};
        return { ...prev, [currentTab.key]: { ...currentFilters, [column]: fullFiltered } };
      });
    };

    const handleClear = () => {
      const current = columnFilters[currentTab.key]?.[column] || [];
      const loadObj = {};
      current.forEach(val => {
        loadObj[val || 'blank'] = true;
      });
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));
      setColumnFilters(prev => {
        const currentFilters = prev[currentTab.key] || {};
        return { ...prev, [currentTab.key]: { ...currentFilters, [column]: [] } };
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
          data={[...(blanksMatch ? [{ value: '', label: '(Blanks)' }] : []), ...filteredValues]}
          itemContent={(index, item) => {
            const val = String(item.value);
            const label = item.label;
            const key = val || 'blank';
            return (
              <Flex key={key} align="center" w="full">
                <Checkbox 
                  value={val}
                  isChecked={columnFilters[currentTab.key]?.[column]?.includes(val)}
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
        <Text fontSize="2xl" fontWeight="bold" color="gray.700">
          {currentTab.key.charAt(0).toUpperCase() + currentTab.key.slice(1)} Information
        </Text>
        <Text color={textColor} fontSize="sm">
          Manage {currentTab.key} records
        </Text>
      </Box>
      <VStack align="flex-end" spacing={2}>
        {currentTab.key === 'school' && (
          <Tooltip label="Import SDAH from Sheet" hasArrow>
            <IconButton
              icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
              onClick={handleImportSDAH}
              isDisabled={isImporting}
              aria-label="Import SDAH from Sheet"
            />
          </Tooltip>
        )}
        <Tooltip label={`Add ${currentTab.key}`} hasArrow>
          <IconButton
            icon={<PlusIcon className="h-5 w-5" />}
            onClick={handleCreateClick}
            aria-label={`Add ${currentTab.key}`}
          />
        </Tooltip>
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
      </VStack>
    </Flex>
  );

  // Render table for current tab
  const renderTable = () => (
    <Box overflowX="auto">
      {currentIsLoading ? (
        <Flex justify="center" align="center" py={8}>
          <Spinner size="sm" mr={2} /> Loading...
        </Flex>
      ) : (
        <TableVirtuoso
          data={currentData.data || []}
          style={{ height: '60vh' }}
          components={{
            Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
            TableHead: Thead,
            TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: 'gray.50' }} />,
            TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
            EmptyPlaceholder: () => (
              <Tr>
                <Td colSpan={currentTab.columns.length + 1} textAlign="center" py={8} borderColor={borderColor}>
                  No records found
                </Td>
              </Tr>
            ),
          }}
          fixedHeaderContent={() => (
            <Tr bg={gradientBg}>
              {currentTab.columns.map((col, idx) => (
                <Th key={idx} color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  <Flex justify="space-between" align="center">
                    <Text>{col}</Text>
                    {currentTab.filterable.includes(col.toLowerCase().replace(' ', '')) && renderFilterPopover(col.toLowerCase().replace(' ', ''))}
                  </Flex>
                </Th>
              ))}
              <Th color="white" borderBottom="1px solid white">Actions</Th>
            </Tr>
          )}
          itemContent={(index, record) => (
            <>
              {currentTab.columns.map((col, idx) => {
                const field = col.toLowerCase().replace(' ', '');
                let value;
                if (field === 'code') {
                  value = record.code || 'N/A';
                } else if (field === 'name') {
                  value = record.name || 'N/A';
                } else if (field === 'school') {
                  value = record.school && typeof record.school === 'object' ? (record.school.name || 'N/A') : (record.school || 'N/A');
                } else if (field === 'department') {
                  value = record.department && typeof record.department === 'object' ? (record.department.name || 'N/A') : (record.department || 'N/A');
                } else {
                  value = record[`${field}_name`] || record[field] || 'N/A';
                }
                return (
                  <Td key={idx} borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                    <Text fontSize="sm" color={textColor}>
                      {value}
                    </Text>
                  </Td>
                );
              })}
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

  // Render mobile cards
  const renderMobileCards = () => (
    <Stack spacing={4} px={4} py={2}>
      {currentIsLoading ? (
        <Flex justify="center" align="center" py={8}>
          <Spinner size="sm" mr={2} /><Text>Loading...</Text>
        </Flex>
      ) : currentData.data.length === 0 ? (
        <Text color={textColor}>No records found</Text>
      ) : (
        currentData.data.map(record => (
          <Card key={record.id} bg={bgColor} w="100%" p={4}>
            <Stack direction="column" align="start" spacing={2}>
              {currentTab.columns.map(col => {
                const field = col.toLowerCase().replace(' ', '');
                let value;
                if (field === 'code') {
                  value = record.code || 'N/A';
                } else if (field === 'name') {
                  value = record.name || 'N/A';
                } else if (field === 'school') {
                  value = record.school && typeof record.school === 'object' ? (record.school.name || 'N/A') : (record.school || 'N/A');
                } else if (field === 'department') {
                  value = record.department && typeof record.department === 'object' ? (record.department.name || 'N/A') : (record.department || 'N/A');
                } else {
                  value = record[`${field}_name`] || record[field] || 'N/A';
                }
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

  // Global Search and Clear Filters
  const renderSearchAndFilters = () => (
    <>
      <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6} align="center">
        <InputGroup maxW={{ md: '300px' }}>
          <InputLeftElement pointerEvents="none">
            <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
          </InputLeftElement>
          <Input
            placeholder={`Search ${currentTab.key}...`}
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
          />
          {(currentIsLoading || searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
        </InputGroup>
        {hasFilters && (
          <Tooltip label="Clear all filters" hasArrow>
            <IconButton
              icon={<XMarkIcon className="h-5 w-5" />}
              variant="ghost"
              onClick={() => setColumnFilters(prev => ({ ...prev, [currentTab.key]: {} }))}
              aria-label="Clear all filters"
            />
          </Tooltip>
        )}
      </Stack>
      <Text color={textColor} fontSize="sm" mb={4}>
        Showing {currentData.data.length} of {currentData.total} records
      </Text>
    </>
  );

  // Render modal
  const renderModal = () => (
    <Modal isOpen={isOpen} onClose={onClose}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{selectedEntity ? `Edit ${currentTab.key}` : `Create ${currentTab.key}`}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <Stack direction="column" spacing={4}>
            {currentTab.key === 'school' ? (
              <>
                <FormControl>
                  <FormLabel>Code</FormLabel>
                  <Input
                    value={editForm.code}
                    onChange={e => setEditForm(prev => ({ ...prev, code: e.target.value }))}
                    placeholder="Enter code"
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
              </>
            ) : currentTab.key === 'department' ? (
              <>
                <FormControl>
                  <FormLabel>Name</FormLabel>
                  <Input
                    value={editForm.name}
                    onChange={e => setEditForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Enter name"
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>School</FormLabel>
                  <Select
                    value={editForm.school_id}
                    onChange={e => setEditForm(prev => ({ ...prev, school_id: e.target.value }))}
                    placeholder="Select School"
                  >
                    {allSchools.map(s => (
                      <option key={s.id} value={s.id.toString()}>{s.name}</option>
                    ))}
                  </Select>
                </FormControl>
              </>
            ) : (
              <>
                <FormControl>
                  <FormLabel>Name</FormLabel>
                  <Input
                    value={editForm.name}
                    onChange={e => setEditForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Enter name"
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Department</FormLabel>
                  <Select
                    value={editForm.department_id}
                    onChange={e => setEditForm(prev => ({ ...prev, department_id: e.target.value }))}
                    placeholder="Select Department"
                  >
                    {allDepartments.map(d => (
                      <option key={d.id} value={d.id.toString()}>{d.name}</option>
                    ))}
                  </Select>
                </FormControl>
              </>
            )}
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

  return (
    <Box p={8}>
      <Tabs index={activeTab} onChange={handleTabChange} variant="enclosed-colored">
        <TabList justifyContent="center">
          <Tab _selected={{ boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>School</Tab>
          <Tab _selected={{ boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Department</Tab>
          <Tab _selected={{ boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Area</Tab>
        </TabList>
        <TabPanels>
          {tabData.map((tab, idx) => (
            <TabPanel key={idx}>
              <Card variant="outline" bg={bgColor} overflow="hidden">
                <Box px={6} py={4}>
                  {renderTabHeader()}
                  {renderSearchAndFilters()}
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

export default SDAHManager;