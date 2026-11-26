// src/components/FacultyActivation.jsx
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
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  Input,
  InputGroup,
  InputLeftElement,
  Stack,
  Spinner,
  Tooltip,
  HStack,
  Button,
  ButtonGroup,
  Checkbox,
  SimpleGrid,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  CheckIcon,
  XMarkIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { facultyService } from '../services/facultyService';
import { facultyActivationService } from '../services/facultyActivationService';

function FacultyActivation() {
  const [facultyData, setFacultyData] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [usersMap, setUsersMap] = useState(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);

  const toast = useToast();
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset page to 1 when search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [globalFilters]);

  // Fetch user statuses
  useEffect(() => {
    const fetchUserStatuses = async () => {
      try {
        const users = await facultyActivationService.getAllUserStatuses();
        setUsersMap(new Map(users.map(u => [u.UserID, u.isActive])));
      } catch (error) {
        toast({
          title: 'Error loading user statuses',
          description: error.message,
          status: 'error',
          duration: 3000,
          isClosable: true,
        });
      }
    };
    fetchUserStatuses();
  }, []);

  // Fetch faculty data
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const data = await facultyService.getFaculty(currentPage, 100, globalFilters);
        setFacultyData(data);
      } catch (error) {
        toast({
          title: 'Error loading faculty data',
          description: error.message,
          status: 'error',
          duration: 3000,
          isClosable: true,
        });
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [currentPage, globalFilters]);

  const getIsActive = (employeeId) => {
    const empId = parseInt(employeeId);
    return usersMap.has(empId) && usersMap.get(empId);
  };

  const handleSelectAll = (checked) => {
    if (checked) {
      setSelectedIds(facultyData.data.map(d => d.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleRowSelect = (id, checked) => {
    if (checked) {
      setSelectedIds(prev => [...prev, id]);
    } else {
      setSelectedIds(prev => prev.filter(sId => sId !== id));
    }
  };

  const handleBulkAction = async (action) => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Are you sure you want to ${action} ${selectedIds.length} selected faculty?`)) return;
    try {
      let response;
      switch (action) {
        case 'activate':
          response = await facultyActivationService.activateBulk(selectedIds);
          break;
        case 'deactivate':
          response = await facultyActivationService.deactivateBulk(selectedIds);
          break;
        case 'reset':
          response = await facultyActivationService.resetBulk(selectedIds);
          break;
        default:
          return;
      }
      toast({
        title: 'Success',
        description: response.message,
        status: 'success',
        duration: 3000,
      });
      // Refetch users and data
      const users = await facultyActivationService.getAllUserStatuses();
      setUsersMap(new Map(users.map(u => [u.UserID, u.isActive])));
      const data = await facultyService.getFaculty(currentPage, 100, globalFilters);
      setFacultyData(data);
      setSelectedIds([]);
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
        isClosable: true,
      });
    }
  };

  const handleAction = async (id, action) => {
    if (!window.confirm(`Are you sure you want to ${action} this faculty?`)) return;
    try {
      let response;
      switch (action) {
        case 'activate':
          response = await facultyActivationService.activate(id);
          break;
        case 'deactivate':
          response = await facultyActivationService.deactivate(id);
          break;
        case 'reset':
          response = await facultyActivationService.reset(id);
          break;
        default:
          return;
      }
      toast({
        title: 'Success',
        description: response.message,
        status: 'success',
        duration: 2000,
      });
      // Refetch users and data
      const users = await facultyActivationService.getAllUserStatuses();
      setUsersMap(new Map(users.map(u => [u.UserID, u.isActive])));
      const data = await facultyService.getFaculty(currentPage, 100, globalFilters);
      setFacultyData(data);
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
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

  const isSelected = (id) => selectedIds.includes(id);
  const selectedCount = selectedIds.length;
  const allSelected = facultyData.data.length > 0 && selectedIds.length === facultyData.data.length;

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          {/* Header & Top Pagination */}
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color="gray.700">
                Visiting Faculty User Access
              </Text>
              <Text color={textColor} fontSize="sm">
                Manage visiting faculty login access
              </Text>
            </Box>

            <ButtonGroup isAttached variant="outline" size="sm">
              <IconButton
                icon={<ChevronLeftIcon className="h-5 w-5" />}
                onClick={goToPreviousPage}
                isDisabled={currentPage === 1}
                aria-label="Previous page"
              />
              <Button minWidth="100px" pointerEvents="none">
                Page {currentPage} of {facultyData.pages}
              </Button>
              <IconButton
                icon={<ChevronRightIcon className="h-5 w-5" />}
                onClick={goToNextPage}
                isDisabled={currentPage === facultyData.pages}
                aria-label="Next page"
              />
            </ButtonGroup>
          </Flex>

          {/* Search and Bulk Actions */}
          <Flex justify="space-between" align="center" mb={4}>
            <InputGroup maxW="300px">
              <InputLeftElement pointerEvents="none">
                <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
              </InputLeftElement>
              <Input
                placeholder="Search faculty..."
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
              />
            </InputGroup>
            {selectedCount > 0 && (
              <HStack spacing={2}>
                <Button size="sm" colorScheme="green" onClick={() => handleBulkAction('activate')}>
                  Activate ({selectedCount})
                </Button>
                <Button size="sm" colorScheme="red" onClick={() => handleBulkAction('deactivate')}>
                  Deactivate ({selectedCount})
                </Button>
                <Button size="sm" variant="outline" onClick={() => handleBulkAction('reset')}>
                  Reset ({selectedCount})
                </Button>
              </HStack>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {`Showing ${facultyData.data.length} of ${facultyData.total} records`}
          </Text>
        </Box>

        {/* Faculty Table */}
        <Box overflowX="auto">
          {isLoading ? (
            <Table>
              <Thead>
                <Tr bg={gradientBg}>
                  {[...Array(8)].map((_, i) => (
                    <Th key={i} color="white">
                      <Box height="20px" width="80%" bg="gray.500" />
                    </Th>
                  ))}
                </Tr>
              </Thead>
              <Tbody>
                {[...Array(5)].map((_, i) => (
                  <Tr key={i}>
                    {[...Array(8)].map((_, j) => (
                      <Td key={j}>
                        <Box height="20px" bg="gray.100" />
                      </Td>
                    ))}
                  </Tr>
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
                    <Td colSpan={8} textAlign="center" py={8} borderColor={borderColor}>
                      No records found
                    </Td>
                  </Tr>
                ),
              }}
              fixedHeaderContent={() => (
                <Tr bg={gradientBg}>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                    <Checkbox
                      isChecked={allSelected}
                      isIndeterminate={!allSelected && selectedCount > 0}
                      onChange={e => handleSelectAll(e.target.checked)}
                    />
                  </Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                    Employee ID
                  </Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                    Name
                  </Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                    Designation
                  </Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                    School
                  </Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                    Department
                  </Th>
                  <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                    Area
                  </Th>
                  <Th color="white" borderBottom="1px solid white">Actions</Th>
                </Tr>
              )}
              itemContent={(index, record) => (
                <>
                  <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                    <Checkbox
                      isChecked={isSelected(record.id)}
                      onChange={e => handleRowSelect(record.id, e.target.checked)}
                    />
                  </Td>
                  <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                    <Text fontSize="sm" color={textColor}>
                      {record.employee_id || 'N/A'}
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
                  <Td borderColor={borderColor}>
                    <HStack spacing={2}>
                      {!getIsActive(record.employee_id) && (
                        <Tooltip label="Activate User" hasArrow>
                          <IconButton
                            icon={<CheckIcon className="h-4 w-4" />}
                            colorScheme="green"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleAction(record.id, 'activate')}
                          />
                        </Tooltip>
                      )}
                      {getIsActive(record.employee_id) && (
                        <Tooltip label="Deactivate User" hasArrow>
                          <IconButton
                            icon={<XMarkIcon className="h-4 w-4" />}
                            colorScheme="red"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleAction(record.id, 'deactivate')}
                          />
                        </Tooltip>
                      )}
                      <Tooltip label="Reset User (Deactivate then Activate Fresh)" hasArrow>
                        <IconButton
                          icon={<ArrowPathIcon className="h-4 w-4" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => handleAction(record.id, 'reset')}
                        />
                      </Tooltip>
                    </HStack>
                  </Td>
                </>
              )}
            />
          )}
        </Box>

        {/* Bottom Pagination - Removed to avoid duplication */}
      </Card>
    </Box>
  );
}

export default FacultyActivation;
