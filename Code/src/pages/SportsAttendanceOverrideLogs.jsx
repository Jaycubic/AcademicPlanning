// src/pages/SportsAttendanceOverrideLogs.jsx
import React, { useState, useEffect } from 'react';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Spinner,
  HStack,
  VStack,
  Badge,
  Button,
  ButtonGroup,
  Select,
  IconButton,
  Skeleton,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { sportsAttendanceService } from '../services/sportsAttendanceService';

// Hardcoded reasons matching backend
const OVERRIDE_REASONS = {
  MEDICAL: 'Medical exemption',
  FINGERPRINT: 'Fingerprint did not work',
  DEVICE_ERROR: 'Biometric device error',
  LATE_ARRIVAL: 'Student arrived late',
  OTHER: 'Other',
};

// Shimmer Animation matching Annexure theme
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

function SportsAttendanceOverrideLogs() {
  const [logs, setLogs] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const toast = useToast();

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const hasFilters = Boolean(search || statusFilter);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
      setCurrentPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const fetchLogs = async () => {
      setIsLoading(true);
      try {
        const filters = {};
        if (search) filters.search = search;
        if (statusFilter) filters.status = statusFilter;
        const result = await sportsAttendanceService.getOverrideLogs(currentPage, 50, filters);
        setLogs(result || { data: [], total: 0, page: 1, pages: 1 });
      } catch (error) {
        toast({
          title: 'Error loading override logs',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        setIsLoading(false);
      }
    };
    fetchLogs();
  }, [currentPage, search, statusFilter, toast]);

  const parseSportName = (courseStr) => {
    if (!courseStr) return '';
    const parts = courseStr.split('-');
    return parts[3] || courseStr;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return 'N/A';
      return d.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return String(dateStr);
    }
  };

  const goToPreviousPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (currentPage < (logs.pages || 1)) setCurrentPage(currentPage + 1);
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setSearch('');
    setStatusFilter('');
    setCurrentPage(1);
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
                    Attendance Override Logs
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    Audit trail of all manual attendance overrides and reverts
                  </Text>
                </>
              )}
            </Box>
          </Flex>

          {/* Controls */}
          <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={3}>
            <HStack spacing={2} flexWrap="wrap">
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                {isLoading ? (
                  <Skeleton height="40px" flex="1" />
                ) : (
                  <Input
                    placeholder="Search student, number, editor..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                  />
                )}
                {(!isLoading && searchInput !== search) && (
                  <InputRightElement>
                    <Spinner size="sm" />
                  </InputRightElement>
                )}
              </InputGroup>

              {!isLoading && (
                <Select
                  placeholder="All Statuses"
                  maxW="180px"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                >
                  <option value="active">Active (Present)</option>
                  <option value="reverted">Reverted (Absent)</option>
                </Select>
              )}

              {hasFilters && !isLoading && (
                <Button
                  leftIcon={<XMarkIcon className="h-4 w-4" />}
                  variant="ghost"
                  colorScheme="red"
                  onClick={handleClearFilters}
                  size="sm"
                >
                  Clear
                </Button>
              )}
            </HStack>

            {isLoading ? (
              <Skeleton height="40px" width="200px" borderRadius="md" />
            ) : (
              <ButtonGroup isAttached>
                <IconButton
                  icon={<ChevronLeftIcon className="h-5 w-5" />}
                  onClick={goToPreviousPage}
                  isDisabled={currentPage <= 1}
                  aria-label="Previous Page"
                />
                <Button minWidth="100px">
                  Page {currentPage} of {logs.pages || 1}
                </Button>
                <IconButton
                  icon={<ChevronRightIcon className="h-5 w-5" />}
                  onClick={goToNextPage}
                  isDisabled={currentPage >= (logs.pages || 1)}
                  aria-label="Next Page"
                />
              </ButtonGroup>
            )}
          </Flex>

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading ? (
              <Skeleton height="20px" width="180px" />
            ) : (
              `Showing ${logs.data?.length || 0} of ${logs.total || 0} records`
            )}
          </Text>
        </Box>

        {/* Table */}
        <Box overflowX="auto">
          <Table variant="simple">
            <Thead>
              <Tr bg={gradientBg}>
                <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  Student
                </Th>
                <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  Sport
                </Th>
                <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  Date
                </Th>
                <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  Status
                </Th>
                <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  Reason
                </Th>
                <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  Overridden By
                </Th>
                <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  Override Time
                </Th>
                <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                  Reverted By
                </Th>
                <Th color="white" borderBottom="1px solid white">
                  Revert Time
                </Th>
              </Tr>
            </Thead>
            <Tbody>
              {isLoading ? (
                [...Array(8)].map((_, i) => <SkeletonRow key={i} />)
              ) : !logs.data || logs.data.length === 0 ? (
                <Tr>
                  <Td colSpan={9} textAlign="center" py={8} borderColor={borderColor}>
                    No override records found
                  </Td>
                </Tr>
              ) : (
                logs.data.map((log) => {
                  const overrideTimeStr = log.created_at || log.createdAt || log.updated_at || log.updatedAt;
                  return (
                    <Tr
                      key={log.id}
                      _hover={{ bg: hoverBg }}
                      transition="background 0.15s"
                    >
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <VStack align="start" spacing={0}>
                          <Text fontSize="sm" fontWeight="medium" color={textColor}>
                            {log.student_name}
                          </Text>
                          <Text fontSize="xs" color="gray.500">
                            {log.stu_num}
                          </Text>
                        </VStack>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="xs" color={textColor} fontWeight="medium" title={log.sports_course}>
                          {parseSportName(log.sports_course)}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="xs" color={textColor}>
                          {log.punchdate}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        {log.is_active ? (
                          <Badge colorScheme="green" px={2} py={0.5} borderRadius="md" fontSize="xs">
                            Active ✅
                          </Badge>
                        ) : (
                          <Badge colorScheme="orange" px={2} py={0.5} borderRadius="md" fontSize="xs">
                            Reverted ↩️
                          </Badge>
                        )}
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="xs" color={textColor}>
                          {log.override_reason_text || OVERRIDE_REASONS[log.override_reason] || log.override_reason}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <VStack align="start" spacing={0}>
                          <Text fontSize="xs" fontWeight="bold" color={textColor}>
                            {log.overridden_by_username}
                          </Text>
                          <Text fontSize="xs" color="gray.500">
                            {log.overridden_by_role}
                          </Text>
                        </VStack>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="xs" color={textColor}>
                          {formatDate(overrideTimeStr)}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        {log.reverted_by_username ? (
                          <VStack align="start" spacing={0}>
                            <Text fontSize="xs" fontWeight="bold" color={textColor}>
                              {log.reverted_by_username}
                            </Text>
                          </VStack>
                        ) : (
                          <Text fontSize="xs" color="gray.400">
                            —
                          </Text>
                        )}
                      </Td>
                      <Td borderColor={borderColor}>
                        <Text fontSize="xs" color={textColor}>
                          {log.reverted_at ? formatDate(log.reverted_at) : '—'}
                        </Text>
                      </Td>
                    </Tr>
                  );
                })
              )}
            </Tbody>
          </Table>
        </Box>
      </Card>
    </Box>
  );
}

export default SportsAttendanceOverrideLogs;
