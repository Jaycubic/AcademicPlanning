// src/components/planning/reports/FacultyLoadTab.jsx
import { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  SimpleGrid,
  Text,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Button,
  Switch,
  FormControl,
  FormLabel,
  Input,
  InputGroup,
  InputLeftElement,
  Select,
  HStack,
  Tooltip,
  Spinner,
  Center,
  Icon,
} from '@chakra-ui/react';
import { useNavigate } from 'react-router-dom';
import {
  ExclamationTriangleIcon,
  QuestionMarkCircleIcon,
  UserMinusIcon,
  ArrowDownTrayIcon,
  MagnifyingGlassIcon,
  ArrowTopRightOnSquareIcon,
} from '@heroicons/react/24/outline';
import * as XLSX from 'xlsx';
import { StatTile } from '../../../../components/planning/StatTile';
import { reportService } from '../../../../services/planning/reportService';
import { downloadBlob } from '../../../../utils/planning/downloadBlob';

export function FacultyLoadTab({
  cycleId,
  isAdmin = false,
  departments = [],
}) {
  const navigate = useNavigate();

  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [overOnly, setOverOnly] = useState(false);
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!cycleId) return;

    let mounted = true;
    async function fetchLoad() {
      setIsLoading(true);
      try {
        const res = await reportService.facultyLoad(cycleId, {
          page,
          limit: 25,
          q: searchQuery,
          over_only: overOnly,
          department_id: selectedDeptId || undefined,
        });

        if (!mounted) return;
        const dataRows = res?.data || [];
        setRows(dataRows);
        setMeta(res?.meta || null);
        setTotalCount(res?.meta?.total || dataRows.length);
        setTotalPages(res?.meta?.total_pages || Math.ceil((res?.meta?.total || dataRows.length) / 25) || 1);
      } catch (err) {
        console.error('[FacultyLoadTab] Failed to fetch load report:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    fetchLoad();
    return () => { mounted = false; };
  }, [cycleId, page, searchQuery, overOnly, selectedDeptId]);

  const unassigned = meta?.unassigned || {
    tbd_sections: 0,
    tbd_credits: 0,
    missing_sections: 0,
    missing_credits: 0,
    unlinked_names: [],
  };

  const unlinkedCount = Array.isArray(unassigned.unlinked_names)
    ? unassigned.unlinked_names.length
    : (unassigned.unlinked_count || 0);

  function handleExportCsv() {
    if (rows.length === 0) return;
    const exportData = rows.map((r) => ({
      'Faculty Name': r.name,
      'Department': r.department,
      'Employment Type': r.employment_type || 'Regular',
      'Workload Target': r.workload,
      'Planned Credits': r.planned,
      'Planned In Department': r.planned_in_department ?? r.planned,
      'Delta (Over/Under)': r.delta,
      'Overload': r.over ? 'Yes' : 'No',
      'Assigned Sections': r.sections,
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Faculty Load View');
    const wbout = XLSX.write(wb, { bookType: 'csv', type: 'array' });
    const blob = new Blob([wbout], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `faculty_load_view_cycle_${cycleId}.csv`);
  }

  return (
    <Box>
      {/* Top Unassigned Warning Stat Tiles */}
      <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={4} mb={6}>
        <StatTile
          icon={QuestionMarkCircleIcon}
          accent="sections"
          tone={unassigned.tbd_sections > 0 ? 'warning' : 'batch'}
          title="TBD Sections"
          value={unassigned.tbd_sections}
          caption={`${unassigned.tbd_credits} credits pending faculty`}
        />
        <StatTile
          icon={ExclamationTriangleIcon}
          accent="offerings"
          tone={unassigned.missing_sections > 0 ? 'danger' : 'batch'}
          title="Missing Primary"
          value={unassigned.missing_sections}
          caption={`${unassigned.missing_credits} credits with no primary`}
        />
        <Box
          bg="white"
          border="1px solid #E2E8F0"
          borderRadius="16px"
          p={5}
          flex="1"
          boxShadow="sm"
          _hover={{ boxShadow: 'md' }}
          transition="all 0.2s"
        >
          <Flex align="center" justify="space-between" mb={2}>
            <Flex align="center" gap={3}>
              <Flex
                align="center"
                justify="center"
                w={9}
                h={9}
                bg={unlinkedCount > 0 ? '#FEF2F2' : '#F1F5F9'}
                borderRadius="10px"
              >
                <Icon
                  as={UserMinusIcon}
                  boxSize={5}
                  color={unlinkedCount > 0 ? '#DC2626' : '#64748B'}
                />
              </Flex>
              <Text fontSize="xs" fontWeight="600" color="#64748B" textTransform="uppercase" letterSpacing="wider">
                Unlinked Names
              </Text>
            </Flex>
            <Tooltip label="Use 'Fix unlinked names' in Faculty Assignment workspace" hasArrow>
              <Button
                size="xs"
                variant="outline"
                colorScheme="blue"
                rightIcon={<Icon as={ArrowTopRightOnSquareIcon} />}
                onClick={() => navigate(`/planning/workspace?cycle=${cycleId}`)}
              >
                Fix in Workspace
              </Button>
            </Tooltip>
          </Flex>
          <Text fontSize="2xl" fontWeight="700" color={unlinkedCount > 0 ? '#DC2626' : '#1E293B'}>
            {unlinkedCount}
          </Text>
          <Text fontSize="11px" color="#94A3B8" mt={1}>
            Raw names without linked faculty record
          </Text>
        </Box>
      </SimpleGrid>

      {/* Filter Toolbar */}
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
          <InputGroup maxW="240px" size="sm">
            <InputLeftElement pointerEvents="none">
              <MagnifyingGlassIcon style={{ width: '16px', height: '16px', color: '#94A3B8' }} />
            </InputLeftElement>
            <Input
              placeholder="Search faculty name..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              borderRadius="8px"
            />
          </InputGroup>

          {isAdmin && departments.length > 0 && (
            <Select
              size="sm"
              maxW="200px"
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

          <FormControl display="flex" alignItems="center" w="auto">
            <Switch
              id="over-workload-only"
              colorScheme="red"
              isChecked={overOnly}
              onChange={(e) => {
                setOverOnly(e.target.checked);
                setPage(1);
              }}
              mr={2}
            />
            <FormLabel htmlFor="over-workload-only" mb={0} fontSize="sm" fontWeight="600" cursor="pointer">
              Over workload only (Δ &gt; 0)
            </FormLabel>
          </FormControl>
        </HStack>

        <Button
          size="sm"
          variant="outline"
          leftIcon={<Icon as={ArrowDownTrayIcon} />}
          onClick={handleExportCsv}
          isDisabled={rows.length === 0}
        >
          Export this view
        </Button>
      </Flex>

      {/* Table Card */}
      <Box
        bg="white"
        p={5}
        borderRadius="16px"
        border="1px solid #E2E8F0"
        boxShadow="sm"
      >
        <Flex justify="space-between" align="center" mb={4}>
          <Text fontSize="md" fontWeight="700" color="#1E293B">
            Faculty Assigned Workload ({totalCount} faculty)
          </Text>
        </Flex>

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
                    <Th>Faculty</Th>
                    <Th>Department</Th>
                    <Th>Type</Th>
                    <Th isNumeric>Planned</Th>
                    <Th isNumeric>Workload</Th>
                    <Th isNumeric>Δ (Planned − Workload)</Th>
                    <Th isNumeric>Sections</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {rows.map((r) => {
                    const isOver = r.delta > 0;
                    return (
                      <Tr key={r.faculty_id} _hover={{ bg: '#F8FAFC' }}>
                        <Td fontWeight="600" color="#1E293B">{r.name}</Td>
                        <Td color="#64748B">{r.department}</Td>
                        <Td>
                          <Badge
                            size="sm"
                            colorScheme={r.employment_type?.toLowerCase().includes('visiting') ? 'purple' : 'blue'}
                            variant="subtle"
                          >
                            {r.employment_type || 'Regular'}
                          </Badge>
                        </Td>
                        <Td isNumeric fontWeight="700" color="#1E293B">{r.planned}</Td>
                        <Td isNumeric fontWeight="600" color="#64748B">{r.workload}</Td>
                        <Td isNumeric>
                          <Text
                            as="span"
                            fontWeight="700"
                            color={isOver ? '#DC2626' : '#16A34A'}
                          >
                            {r.delta > 0 ? `+${r.delta}` : r.delta}
                          </Text>
                        </Td>
                        <Td isNumeric fontWeight="600">{r.sections}</Td>
                      </Tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <Tr>
                      <Td colSpan={7} textAlign="center" py={6} color="#94A3B8">
                        No faculty match the selected criteria.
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
