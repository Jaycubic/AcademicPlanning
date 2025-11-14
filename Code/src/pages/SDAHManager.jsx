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
import { schoolService } from '../services/schoolService';
import { departmentService } from '../services/departmentService';
import { areaService } from '../services/areaService';
import { hodService } from '../services/hodService';
import { sectionCodingService } from '../services/sectionCodingService';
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
function SDAHManager() {
  const [activeTab, setActiveTab] = useState(0);
  const [schools, setSchools] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [departments, setDepartments] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [areas, setAreas] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [hods, setHods] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [sectionCodes, setSectionCodes] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState({ school: true, department: true, area: true, hod: true, sectionCode: true });
  const [selectedEntity, setSelectedEntity] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    school: { code: [], name: [], dean: [], email_id: [] },
    department: { name: [], school: [] },
    area: { name: [], department: [] },
    hod: { name: [], department: [], active: [] },
    sectionCode: {},
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState({ school: 1, department: 1, area: 1, hod: 1, sectionCode: 1 });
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
    { key: 'school', service: schoolService, filterable: ['code', 'name', 'dean', 'email_id'], columns: ['Code', 'Name', 'Dean', 'Email ID'] },
    { key: 'department', service: departmentService, filterable: ['name', 'school'], columns: ['Name', 'School'] },
    { key: 'area', service: areaService, filterable: ['name', 'department'], columns: ['Name', 'Department'] },
    { key: 'hod', service: hodService, filterable: ['name', 'department', 'active'], columns: ['Name', 'Email', 'Department', 'Active'] },
    { key: 'sectionCode', service: sectionCodingService, filterable: [], columns: ['Code', 'Section Alphabet'] },
  ];
  const getCurrentData = () => {
    switch (activeTab) {
      case 0: return schools;
      case 1: return departments;
      case 2: return areas;
      case 3: return hods;
      case 4: return sectionCodes;
      default: return { data: [], total: 0, page: 1, pages: 1 };
    }
  };
  const setCurrentData = (data) => {
    switch (activeTab) {
      case 0: setSchools(data); break;
      case 1: setDepartments(data); break;
      case 2: setAreas(data); break;
      case 3: setHods(data); break;
      case 4: setSectionCodes(data); break;
    }
  };
  const currentData = getCurrentData();
  const currentPageNum = activeTab === 0 ? currentPage.school : activeTab === 1 ? currentPage.department : activeTab === 2 ? currentPage.area : activeTab === 3 ? currentPage.hod : currentPage.sectionCode;
  const setCurrentPageNum = (page) => {
    const newPages = { ...currentPage };
    newPages[tabData[activeTab].key] = page;
    setCurrentPage(newPages);
  };
  const currentIsLoading = activeTab === 0 ? isLoading.school : activeTab === 1 ? isLoading.department : activeTab === 2 ? isLoading.area : activeTab === 3 ? isLoading.hod : isLoading.sectionCode;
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
        for (const col in columnFilters[tabData[activeTab].key]) {
          if (columnFilters[tabData[activeTab].key][col].length > 0) {
            filters[col] = columnFilters[tabData[activeTab].key][col].join(',');
          }
        }
        let data;
        const currentTabKey = tabData[activeTab].key;
        if (currentTabKey === 'school') {
          data = await tabData[activeTab].service.getSchools(currentPageNum, 100, filters, sortField, sortDir);
        } else if (currentTabKey === 'department') {
          data = await tabData[activeTab].service.getDepartments(currentPageNum, 100, filters, sortField, sortDir);
        } else if (currentTabKey === 'area') {
          data = await tabData[activeTab].service.getAreas(currentPageNum, 100, filters, sortField, sortDir);
        } else if (currentTabKey === 'hod') {
          data = await tabData[activeTab].service.getHods(currentPageNum, 100, filters, sortField, sortDir);
        } else if (currentTabKey === 'sectionCode') {
          const rawData = await tabData[activeTab].service.getAllSectionCodings();
          data = { data: rawData, total: rawData.length, page: 1, pages: 1 };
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
    if (currentTabKey === 'school') {
      formInit = { code: '', name: '', dean: '', email_id: '' };
    } else if (currentTabKey === 'department') {
      formInit = { name: '', school_id: '' };
    } else if (currentTabKey === 'area') {
      formInit = { name: '', department_id: '' };
    } else if (currentTabKey === 'hod') {
      formInit = { name: '', email: '', department_id: '', active: true };
    } else if (currentTabKey === 'sectionCode') {
      formInit = { code: '', section_alphabet: '' };
    }
    setEditForm(formInit);
    onOpen();
  };
  // Handle edit click
  const handleEditClick = (entity) => {
    setSelectedEntity(entity);
    const currentTabKey = tabData[activeTab].key;
    let formInit = {};
    if (currentTabKey === 'school') {
      formInit = { code: entity.code || '', name: entity.name || '', dean: entity.dean || '', email_id: entity.email_id || '' };
    } else if (currentTabKey === 'department') {
      formInit = { name: entity.name || '', school_id: entity.school_id ? entity.school_id.toString() : '' };
    } else if (currentTabKey === 'area') {
      formInit = { name: entity.name || '', department_id: entity.department_id ? entity.department_id.toString() : '' };
    } else if (currentTabKey === 'hod') {
      formInit = {
        name: entity.name || '',
        email: entity.email || '',
        department_id: entity.department_id ? entity.department_id.toString() : '',
        active: entity.active !== undefined ? entity.active : true
      };
    } else if (currentTabKey === 'sectionCode') {
      formInit = { code: entity.code || '', section_alphabet: entity.section_alphabet || '' };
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
        if (currentTabKey === 'school') {
          updated = await tabData[activeTab].service.updateSchool(selectedEntity.id, {
            code: editForm.code, description: editForm.name, dean: editForm.dean, email_id: editForm.email_id
          });
        } else if (currentTabKey === 'department') {
          updated = await tabData[activeTab].service.updateDepartment(selectedEntity.id, {
            description: editForm.name, school_id: editForm.school_id ? parseInt(editForm.school_id) : null
          });
        } else if (currentTabKey === 'area') {
          updated = await tabData[activeTab].service.updateArea(selectedEntity.id, {
            name: editForm.name, department_id: editForm.department_id ? parseInt(editForm.department_id) : null
          });
        } else if (currentTabKey === 'hod') {
          updated = await tabData[activeTab].service.updateHod(selectedEntity.id, {
            name: editForm.name, email: editForm.email, department_id: editForm.department_id ? parseInt(editForm.department_id) : null, active: editForm.active
          });
        } else if (currentTabKey === 'sectionCode') {
          updated = await tabData[activeTab].service.updateSectionCoding(selectedEntity.id, {
            code: editForm.code,
            section_alphabet: editForm.section_alphabet
          });
        }
        setCurrentData(prev => ({
          ...prev,
          data: prev.data.map(e => e.id === selectedEntity.id ? { ...e, ...updated.sectionCoding } : e)
        }));
        toast({
          title: 'Success',
          description: `${currentTabKey} updated successfully`,
          status: 'success',
          duration: 2000,
        });
      } else {
        if (currentTabKey === 'school') {
          updated = await tabData[activeTab].service.createSchool({
            code: editForm.code, description: editForm.name, dean: editForm.dean, email_id: editForm.email_id
          });
        } else if (currentTabKey === 'department') {
          updated = await tabData[activeTab].service.createDepartment({
            description: editForm.name, school_id: editForm.school_id ? parseInt(editForm.school_id) : null
          });
        } else if (currentTabKey === 'area') {
          updated = await tabData[activeTab].service.createArea({
            name: editForm.name, department_id: editForm.department_id ? parseInt(editForm.department_id) : null
          });
        } else if (currentTabKey === 'hod') {
          updated = await tabData[activeTab].service.createHod({
            name: editForm.name, email: editForm.email, department_id: editForm.department_id ? parseInt(editForm.department_id) : null, active: editForm.active
          });
        } else if (currentTabKey === 'sectionCode') {
          updated = await tabData[activeTab].service.createSectionCoding({
            code: editForm.code,
            section_alphabet: editForm.section_alphabet
          });
        }
        let data;
        if (currentTabKey === 'sectionCode') {
          const rawData = await tabData[activeTab].service.getAllSectionCodings();
          data = { data: rawData, total: rawData.length, page: 1, pages: 1 };
        } else {
          data = currentTabKey === 'school' ? await tabData[activeTab].service.getSchools(1, 100, filters, sortField, sortDir) :
            currentTabKey === 'department' ? await tabData[activeTab].service.getDepartments(1, 100, filters, sortField, sortDir) :
            currentTabKey === 'area' ? await tabData[activeTab].service.getAreas(1, 100, filters, sortField, sortDir) :
            await tabData[activeTab].service.getHods(1, 100, filters, sortField, sortDir);
        }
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
      if (currentTabKey === 'school') {
        await tabData[activeTab].service.deleteSchool(id);
      } else if (currentTabKey === 'department') {
        await tabData[activeTab].service.deleteDepartment(id);
      } else if (currentTabKey === 'area') {
        await tabData[activeTab].service.deleteArea(id);
      } else if (currentTabKey === 'hod') {
        await tabData[activeTab].service.deleteHod(id);
      } else if (currentTabKey === 'sectionCode') {
        await tabData[activeTab].service.deleteSectionCoding(id);
      }
      let data;
      if (currentTabKey === 'sectionCode') {
        const rawData = await tabData[activeTab].service.getAllSectionCodings();
        data = { data: rawData, total: rawData.length, page: 1, pages: 1 };
      } else {
        const filters = { ...globalFilters };
        for (const col in columnFilters[tabData[activeTab].key]) {
          if (columnFilters[tabData[activeTab].key][col].length > 0) {
            filters[col] = columnFilters[tabData[activeTab].key][col].join(',');
          }
        }
        data = currentTabKey === 'school' ? await tabData[activeTab].service.getSchools(currentPageNum, 100, filters, sortField, sortDir) :
          currentTabKey === 'department' ? await tabData[activeTab].service.getDepartments(currentPageNum, 100, filters, sortField, sortDir) :
          currentTabKey === 'area' ? await tabData[activeTab].service.getAreas(currentPageNum, 100, filters, sortField, sortDir) :
          await tabData[activeTab].service.getHods(currentPageNum, 100, filters, sortField, sortDir);
      }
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
          const currentTabKey = tabData[activeTab].key;
          if (currentTabKey === 'school') {
            vals = await tabData[activeTab].service.getUnique(column, filterText);
          } else if (currentTabKey === 'department') {
            vals = await tabData[activeTab].service.getUnique(column, filterText);
          } else if (currentTabKey === 'area') {
            vals = await tabData[activeTab].service.getUnique(column, filterText);
          } else if (currentTabKey === 'hod') {
            vals = await tabData[activeTab].service.getUnique(column, filterText);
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
          data={[...(blanksMatch ? [{ value: '', label: '(Blanks)' }] : []), ...filteredValues]}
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
              {tabData[activeTab].key.charAt(0).toUpperCase() + tabData[activeTab].key.slice(1)} Information
            </Text>
            <Text color={textColor} fontSize="sm">
              Manage {tabData[activeTab].key} records
            </Text>
          </>
        )}
      </Box>
      <HStack spacing={2}>
        {tabData[activeTab].key === 'school' && (
          <Tooltip label="Import SDAH from Sheet" hasArrow>
            <IconButton
              icon={isImporting ? <Spinner size="sm" /> : <CloudArrowDownIcon className="h-5 w-5" />}
              onClick={handleImportSDAH}
              isDisabled={isImporting}
              aria-label="Import SDAH from Sheet"
            />
          </Tooltip>
        )}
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
                {tabData[activeTab].columns.map((col, idx) => (
                  <Th key={idx} color="white" borderRight="1px solid white" borderBottom="1px solid white">
                    <Flex justify="space-between" align="center">
                      <Text>{col}</Text>
                      {tabData[activeTab].filterable.includes(col.toLowerCase().replace(/ /g, '_')) && renderFilterPopover(col.toLowerCase().replace(/ /g, '_'))}
                    </Flex>
                  </Th>
                ))}
                <Th color="white" borderBottom="1px solid white">Actions</Th>
              </Tr>
            )}
            itemContent={(index, record) => (
              <>
                {tabData[activeTab].columns.map((col, idx) => {
                  const field = col.toLowerCase().replace(/ /g, '_');
                  let value;
                  const currentTabKey = tabData[activeTab].key;
                  if (field === 'code') {
                    value = record.code || 'N/A';
                  } else if (field === 'name') {
                    value = record.name || 'N/A';
                  } else if (field === 'dean') {
                    value = record.dean || 'N/A';
                  } else if (field === 'email_id') {
                    value = record.email_id || 'N/A';
                  } else if (field === 'school') {
                    value = record.school && typeof record.school === 'object' ? (record.school.name || 'N/A') : (record.school || 'N/A');
                  } else if (field === 'department') {
                    value = record.department && typeof record.department === 'object' ? (record.department.name || 'N/A') : (record.department || 'N/A');
                  } else if (currentTabKey === 'hod') {
                    if (field === 'email') {
                      value = record.email || 'N/A';
                    } else if (field === 'active') {
                      value = record.active ? 'Yes' : 'No';
                    } else {
                      value = record[field] || 'N/A';
                    }
                  } else if (currentTabKey === 'sectionCode') {
                    if (field === 'section_alphabet') {
                      value = record.section_alphabet || 'N/A';
                    } else {
                      value = record[field] || 'N/A';
                    }
                  } else {
                    value = record[`${field}_name`] || record[field] || 'N/A';
                  }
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
                let value;
                const currentTabKey = tabData[activeTab].key;
                if (field === 'code') {
                  value = record.code || 'N/A';
                } else if (field === 'name') {
                  value = record.name || 'N/A';
                } else if (field === 'dean') {
                  value = record.dean || 'N/A';
                } else if (field === 'email_id') {
                  value = record.email_id || 'N/A';
                } else if (field === 'school') {
                  value = record.school && typeof record.school === 'object' ? (record.school.name || 'N/A') : (record.school || 'N/A');
                } else if (field === 'department') {
                  value = record.department && typeof record.department === 'object' ? (record.department.name || 'N/A') : (record.department || 'N/A');
                } else if (currentTabKey === 'hod') {
                  if (field === 'email') {
                    value = record.email || 'N/A';
                  } else if (field === 'active') {
                    value = record.active ? 'Yes' : 'No';
                  } else {
                    value = record[field] || 'N/A';
                  }
                } else if (currentTabKey === 'sectionCode') {
                  if (field === 'section_alphabet') {
                    value = record.section_alphabet || 'N/A';
                  } else {
                    value = record[field] || 'N/A';
                  }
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
              {currentTabKey === 'school' ? (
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
                  <FormControl>
                    <FormLabel>Dean</FormLabel>
                    <Input
                      value={editForm.dean}
                      onChange={e => setEditForm(prev => ({ ...prev, dean: e.target.value }))}
                      placeholder="Enter dean"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>Email ID</FormLabel>
                    <Input
                      value={editForm.email_id}
                      onChange={e => setEditForm(prev => ({ ...prev, email_id: e.target.value }))}
                      placeholder="Enter email ID"
                    />
                  </FormControl>
                </>
              ) : currentTabKey === 'department' ? (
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
              ) : currentTabKey === 'area' ? (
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
              ) : currentTabKey === 'hod' ? (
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
                    <FormLabel>Email</FormLabel>
                    <Input
                      value={editForm.email}
                      onChange={e => setEditForm(prev => ({ ...prev, email: e.target.value }))}
                      placeholder="Enter email"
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
                  <FormControl>
                    <Checkbox
                      isChecked={!!editForm.active}
                      onChange={e => setEditForm(prev => ({ ...prev, active: e.target.checked }))}
                    >
                      <FormLabel>Active</FormLabel>
                    </Checkbox>
                  </FormControl>
                </>
              ) : currentTabKey === 'sectionCode' ? (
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
                    <FormLabel>Section Alphabet</FormLabel>
                    <Input
                      value={editForm.section_alphabet}
                      onChange={e => setEditForm(prev => ({ ...prev, section_alphabet: e.target.value }))}
                      placeholder="Enter section alphabet"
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
    <Box p={8}>
      <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>
      <Tabs index={activeTab} onChange={handleTabChange} variant="enclosed-colored">
        <TabList justifyContent="center">
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>School</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Department</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Area</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>HOD</Tab>
          <Tab _selected={{ bg: gradientBg, color: 'white', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>Section Code</Tab>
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
export default SDAHManager;