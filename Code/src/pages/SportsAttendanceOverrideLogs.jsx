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
  Select,
  Heading,
  IconButton,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon,
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@heroicons/react/24/outline';
import { sportsAttendanceService } from '../services/sportsAttendanceService';

const OVERRIDE_REASONS = {
  MEDICAL: 'Medical exemption',
  FINGERPRINT: 'Fingerprint did not work',
  DEVICE_ERROR: 'Biometric device error',
  LATE_ARRIVAL: 'Student arrived late',
  OTHER: 'Other',
};

function SportsAttendanceOverrideLogs() {
  const [logs, setLogs] = useState({ data: [], total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const toast = useToast();

  const bgColor = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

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
        setLogs(result);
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
    if (!courseStr) return courseStr;
    const parts = courseStr.split('-');
    return parts[3] || courseStr;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    try {
      const d = new Date(dateStr);
      return d.toLocaleString('en-IN', { 
        timeZone: 'Asia/Kolkata', 
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <Box p={4} maxW="1400px" mx="auto">
      {/* Header */}
      <Card
        bg={gradientBg}
        color="white"
        p={6}
        mb={6}
        borderRadius="xl"
        boxShadow="xl"
      >
        <Heading size="lg" mb={1}>📋 Attendance Override Logs</Heading>
        <Text fontSize="sm" opacity={0.9}>
          Audit trail of all manual attendance overrides and reverts.
        </Text>
      </Card>

      {/* Filters */}
      <Card p={4} mb={4} borderRadius="lg" bg={bgColor} boxShadow="sm">
        <HStack spacing={4} flexWrap="wrap">
          <InputGroup maxW="300px" size="sm">
            <InputLeftElement>
              <MagnifyingGlassIcon style={{ width: 16, height: 16 }} />
            </InputLeftElement>
            <Input
              placeholder="Search student, number, or editor..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              borderRadius="md"
            />
            {searchInput && (
              <InputRightElement>
                <IconButton
                  icon={<XMarkIcon style={{ width: 14, height: 14 }} />}
                  size="xs"
                  variant="ghost"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                />
              </InputRightElement>
            )}
          </InputGroup>
          <Select
            placeholder="All statuses"
            size="sm"
            maxW="180px"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }}
          >
            <option value="active">Active overrides</option>
            <option value="reverted">Reverted</option>
          </Select>
          <Text fontSize="sm" color="gray.500">
            {logs.total} record{logs.total !== 1 ? 's' : ''} found
          </Text>
        </HStack>
      </Card>

      {/* Table */}
      <Card borderRadius="lg" overflow="hidden" bg={bgColor} boxShadow="sm">
        {isLoading ? (
          <Flex justify="center" align="center" py={16}>
            <Spinner size="lg" color="blue.500" />
          </Flex>
        ) : logs.data.length === 0 ? (
          <Flex justify="center" align="center" py={16}>
            <Text color="gray.500">No override logs found.</Text>
          </Flex>
        ) : (
          <Box overflowX="auto">
            <Table variant="simple" size="sm">
              <Thead bg="gray.50">
                <Tr>
                  <Th fontSize="xs">Student</Th>
                  <Th fontSize="xs">Sport</Th>
                  <Th fontSize="xs">Date</Th>
                  <Th fontSize="xs">Status</Th>
                  <Th fontSize="xs">Reason</Th>
                  <Th fontSize="xs">Overridden By</Th>
                  <Th fontSize="xs">Override Time</Th>
                  <Th fontSize="xs">Reverted By</Th>
                  <Th fontSize="xs">Revert Time</Th>
                </Tr>
              </Thead>
              <Tbody>
                {logs.data.map((log) => (
                  <Tr
                    key={log.id}
                    bg={log.is_active ? 'green.50' : 'yellow.50'}
                    _hover={{ bg: hoverBg }}
                    transition="background 0.15s"
                  >
                    <Td>
                      <VStack align="start" spacing={0}>
                        <Text fontSize="xs" fontWeight="bold">{log.student_name}</Text>
                        <Text fontSize="xs" color="gray.500">{log.stu_num}</Text>
                      </VStack>
                    </Td>
                    <Td>
                      <Text fontSize="xs" noOfLines={1} maxW="200px" title={log.sports_course}>
                        {parseSportName(log.sports_course)}
                      </Text>
                    </Td>
                    <Td>
                      <Text fontSize="xs">{log.punchdate}</Text>
                    </Td>
                    <Td>
                      {log.is_active ? (
                        <Badge colorScheme="green" fontSize="xs">Active ✅</Badge>
                      ) : (
                        <Badge colorScheme="yellow" fontSize="xs">Reverted ↩️</Badge>
                      )}
                    </Td>
                    <Td>
                      <Text fontSize="xs">
                        {log.override_reason_text || OVERRIDE_REASONS[log.override_reason] || log.override_reason}
                      </Text>
                    </Td>
                    <Td>
                      <VStack align="start" spacing={0}>
                        <Text fontSize="xs" fontWeight="bold">{log.overridden_by_username}</Text>
                        <Text fontSize="xs" color="gray.500">{log.overridden_by_role}</Text>
                      </VStack>
                    </Td>
                    <Td>
                      <Text fontSize="xs">{formatDate(log.created_at)}</Text>
                    </Td>
                    <Td>
                      {log.reverted_by_username ? (
                        <VStack align="start" spacing={0}>
                          <Text fontSize="xs" fontWeight="bold">{log.reverted_by_username}</Text>
                        </VStack>
                      ) : (
                        <Text fontSize="xs" color="gray.400">—</Text>
                      )}
                    </Td>
                    <Td>
                      <Text fontSize="xs">
                        {log.reverted_at ? formatDate(log.reverted_at) : '—'}
                      </Text>
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </Box>
        )}

        {/* Pagination */}
        {logs.pages > 1 && (
          <Flex justify="space-between" align="center" p={4} borderTop="1px solid" borderColor={borderColor}>
            <Text fontSize="sm" color="gray.500">
              Page {logs.page} of {logs.pages}
            </Text>
            <HStack spacing={2}>
              <Button
                size="sm"
                leftIcon={<ChevronLeftIcon style={{ width: 14, height: 14 }} />}
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                isDisabled={currentPage <= 1}
                variant="outline"
              >
                Previous
              </Button>
              <Button
                size="sm"
                rightIcon={<ChevronRightIcon style={{ width: 14, height: 14 }} />}
                onClick={() => setCurrentPage(p => Math.min(logs.pages, p + 1))}
                isDisabled={currentPage >= logs.pages}
                variant="outline"
              >
                Next
              </Button>
            </HStack>
          </Flex>
        )}
      </Card>
    </Box>
  );
}

export default SportsAttendanceOverrideLogs;
