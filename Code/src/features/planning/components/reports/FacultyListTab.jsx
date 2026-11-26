// src/components/planning/reports/FacultyListTab.jsx
import { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  Text,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Input,
  InputGroup,
  InputLeftElement,
  Select,
  HStack,
  Alert,
  AlertIcon,
  Button,
  Spinner,
  Center,
} from '@chakra-ui/react';
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { reportService } from '../../../../services/planning/reportService';

export function FacultyListTab({
  cycleId,
  departments = [],
}) {
  const [faculty, setFaculty] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!cycleId) return;

    let mounted = true;
    async function fetchList() {
      setIsLoading(true);
      try {
        const res = await reportService.facultyList(cycleId, {
          page,
          limit: 25,
          q: searchQuery,
          department_id: selectedDeptId || undefined,
        });

        if (!mounted) return;
        const rows = res?.data || [];
        setFaculty(rows);
        setMeta(res?.meta || null);
        setTotalCount(res?.meta?.total || rows.length);
        setTotalPages(res?.meta?.total_pages || Math.ceil((res?.meta?.total || rows.length) / 25) || 1);
      } catch (err) {
        console.error('[FacultyListTab] Failed to fetch faculty list:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    fetchList();
    return () => { mounted = false; };
  }, [cycleId, page, searchQuery, selectedDeptId]);

  const gaps = meta?.gaps || [];

  return (
    <Box>
      {/* Muted Gap Alert */}
      {gaps.length > 0 && (
        <Alert
          status="info"
          borderRadius="12px"
          mb={5}
          fontSize="xs"
          variant="subtle"
          bg="#F8FAFC"
          border="1px solid #E2E8F0"
          color="#64748B"
        >
          <AlertIcon color="#94A3B8" />
          DOJ and Secondary Designation exist in the Excel workbook but not in the faculty data — those columns are left blank in the export.
        </Alert>
      )}

      {/* Filter toolbar */}
      <Flex
        justify="space-between"
        align="center"
        wrap="wrap"
        gap={4}
        mb={4}
        bg="white"
        p={4}
        borderRadius="12px"
        border="1px solid #E2E8F0"
      >
        <HStack spacing={4} wrap="wrap" flex="1">
          <InputGroup maxW="280px" size="sm">
            <InputLeftElement pointerEvents="none">
              <MagnifyingGlassIcon style={{ width: '16px', height: '16px', color: '#94A3B8' }} />
            </InputLeftElement>
            <Input
              placeholder="Search name or emp ID..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              borderRadius="8px"
            />
          </InputGroup>

          {departments.length > 0 && (
            <Select
              size="sm"
              maxW="220px"
              placeholder="All Departments"
              value={selectedDeptId}
              onChange={(e) => {
                setSelectedDeptId(e.target.value);
                setPage(1);
              }}
              borderRadius="8px"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.description || d.name || `Dept ${d.id}`}
                </option>
              ))}
            </Select>
          )}
        </HStack>

        <Text fontSize="xs" color="#64748B" fontWeight="500">
          Showing {faculty.length} of {totalCount} active faculty
        </Text>
      </Flex>

      {/* Table Card */}
      <Box
        bg="white"
        p={5}
        borderRadius="16px"
        border="1px solid #E2E8F0"
        boxShadow="sm"
      >
        {isLoading ? (
          <Center h="250px">
            <Spinner size="lg" color="blue.500" thickness="3px" />
          </Center>
        ) : (
          <>
            <Box overflowX="auto">
              <Table size="sm" variant="simple">
                <Thead bg="#F8FAFC">
                  <Tr>
                    <Th w="60px">Sr No</Th>
                    <Th>Emp Code</Th>
                    <Th>Name</Th>
                    <Th>Designation with Area</Th>
                    <Th>Faculty of (School)</Th>
                    <Th>Department</Th>
                    <Th>Reporting Manager</Th>
                    <Th>Type</Th>
                    <Th isNumeric>Workload</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {faculty.map((f) => (
                    <Tr key={f.id || f.sr_no} _hover={{ bg: '#F8FAFC' }}>
                      <Td color="#94A3B8" fontWeight="600">{f.sr_no}</Td>
                      <Td fontWeight="500" color="#64748B">{f.employee_id || '—'}</Td>
                      <Td fontWeight="600" color="#1E293B">{f.name}</Td>
                      <Td color="#334155">{f.designation_with_area || f.designation}</Td>
                      <Td color="#64748B">
                        {f.school ? (f.school_code ? `${f.school} (${f.school_code})` : f.school) : '—'}
                      </Td>
                      <Td color="#64748B">{f.department || '—'}</Td>
                      <Td color="#64748B">{f.reporting_manager || '—'}</Td>
                      <Td>
                        <Badge
                          size="sm"
                          colorScheme={f.regular_visiting?.toLowerCase().includes('visiting') ? 'purple' : 'blue'}
                          variant="subtle"
                        >
                          {f.regular_visiting || 'Regular'}
                        </Badge>
                      </Td>
                      <Td isNumeric fontWeight="600" color="#64748B">
                        {f.workload ?? 12}
                      </Td>
                    </Tr>
                  ))}
                  {faculty.length === 0 && (
                    <Tr>
                      <Td colSpan={9} textAlign="center" py={6} color="#94A3B8">
                        No faculty match the criteria.
                      </Td>
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </Box>

            {/* Pagination */}
            <Flex justify="space-between" align="center" mt={4} pt={2} borderTop="1px solid #F1F5F9">
              <Text fontSize="xs" color="#64748B">
                Page {page} of {totalPages}
              </Text>
              <HStack spacing={2}>
                <Button
                  size="xs"
                  isDisabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="xs"
                  isDisabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </HStack>
            </Flex>
          </>
        )}
      </Box>
    </Box>
  );
}
