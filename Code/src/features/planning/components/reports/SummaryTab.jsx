// src/components/planning/reports/SummaryTab.jsx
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
  Tooltip,
  HStack,
  Spinner,
  Center,
} from '@chakra-ui/react';
import { useNavigate } from 'react-router-dom';
import {
  AcademicCapIcon,
  BuildingLibraryIcon,
  Square3Stack3DIcon,
  BookmarkSquareIcon,
} from '@heroicons/react/24/outline';
import { StatTile } from '../../../../components/planning/StatTile';
import { DeptBarChart } from './DeptBarChart';
import { GoldenBadge } from '../../../../components/planning/reports/GoldenChecks';

export function SummaryTab({
  cycleId,
  cycle,
  schoolData,
  deptData,
  goldenData,
  isLoading = false,
  isAdmin = false,
  scopeDepartments = [],
  onSelectTab,
}) {
  const navigate = useNavigate();

  if (isLoading && (!schoolData || !deptData)) {
    return (
      <Center h="300px">
        <Spinner size="xl" color="blue.500" thickness="4px" />
      </Center>
    );
  }

  const schoolRows = schoolData?.rows || [];
  const deptRows = deptData?.rows || [];

  const totalSections = deptData?.total?.sections ?? schoolData?.total?.sections ?? 0;
  const totalCredits = deptData?.total?.credits ?? schoolData?.total?.credits ?? 0;
  const distinctDepts = deptRows.length;
  const distinctSchools = schoolRows.length;

  const isBaseline = !!cycle?.is_baseline;
  const isGoldenPass = goldenData?.pass;
  const goldenFailCount = goldenData ? (goldenData.total_checks - goldenData.passed_checks) : 0;

  function handleRowClick(departmentName) {
    if (isAdmin) {
      navigate(`/planning/grid?cycle=${cycleId}&department=${encodeURIComponent(departmentName)}`);
    } else {
      const match = scopeDepartments.find(
        (d) => (d.name || d.description || '').toLowerCase() === departmentName.toLowerCase()
      );
      const deptParam = match?.id ?? departmentName;
      navigate(`/planning/workspace?cycle=${cycleId}&dept=${encodeURIComponent(deptParam)}`);
    }
  }

  return (
    <Box>
      {/* Top Bar with Stat Tiles and Golden Badge if baseline */}
      {isBaseline && goldenData && (
        <Flex justify="flex-end" mb={4}>
          <GoldenBadge
            pass={isGoldenPass}
            failCount={goldenFailCount}
            onClick={() => onSelectTab && onSelectTab('parity')}
          />
        </Flex>
      )}

      <SimpleGrid columns={{ base: 2, sm: 2, md: 4 }} spacing={4} mb={6}>
        <StatTile
          icon={Square3Stack3DIcon}
          accent="sections"
          title="Active Sections"
          value={totalSections}
          caption="Total section rows"
        />
        <StatTile
          icon={AcademicCapIcon}
          accent="credits"
          title="Total Credits"
          value={totalCredits}
          caption="Sum over section rows"
        />
        <StatTile
          icon={BookmarkSquareIcon}
          accent="offerings"
          title="Departments"
          value={distinctDepts}
          caption="Offering departments"
        />
        <StatTile
          icon={BuildingLibraryIcon}
          accent="batch"
          title="Schools"
          value={distinctSchools}
          caption="Offering schools"
        />
      </SimpleGrid>

      {/* Side-by-Side Tables: By School and By Department */}
      <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={6} mb={8}>
        {/* By School Card */}
        <Box
          bg="white"
          p={5}
          borderRadius="16px"
          border="1px solid #E2E8F0"
          boxShadow="sm"
        >
          <Text fontSize="md" fontWeight="700" color="#1E293B" mb={4}>
            Section Rows by School
          </Text>
          <Box overflowX="auto">
            <Table size="sm" variant="simple">
              <Thead bg="#F8FAFC">
                <Tr>
                  <Th>School</Th>
                  <Th isNumeric>
                    <Tooltip
                      label="Sections = COUNTA of Course Code in the Excel — one per section row"
                      hasArrow
                    >
                      <Text as="span" borderBottom="1px dotted" cursor="help">
                        Sections
                      </Text>
                    </Tooltip>
                  </Th>
                  <Th isNumeric>
                    <Tooltip
                      label="Credits = SUM of Credits over section rows"
                      hasArrow
                    >
                      <Text as="span" borderBottom="1px dotted" cursor="help">
                        Credits
                      </Text>
                    </Tooltip>
                  </Th>
                </Tr>
              </Thead>
              <Tbody>
                {schoolRows.map((r) => (
                  <Tr key={r.school} _hover={{ bg: '#F8FAFC' }}>
                    <Td fontWeight="500" color="#334155">{r.school}</Td>
                    <Td isNumeric fontWeight="600" color="#64748B">
                      {r.sections.toLocaleString()}
                    </Td>
                    <Td isNumeric fontWeight="600" color="#1E293B">
                      {r.credits.toLocaleString()}
                    </Td>
                  </Tr>
                ))}
                {/* Grand Total Row */}
                <Tr bg="#F1F5F9">
                  <Td fontWeight="700" color="#1E293B">Grand Total</Td>
                  <Td isNumeric fontWeight="700" color="#1E293B">
                    {schoolData?.total?.sections?.toLocaleString() ?? '—'}
                  </Td>
                  <Td isNumeric fontWeight="700" color="#1E293B">
                    {schoolData?.total?.credits?.toLocaleString() ?? '—'}
                  </Td>
                </Tr>
              </Tbody>
            </Table>
          </Box>
        </Box>

        {/* By Department Card */}
        <Box
          bg="white"
          p={5}
          borderRadius="16px"
          border="1px solid #E2E8F0"
          boxShadow="sm"
        >
          <Text fontSize="md" fontWeight="700" color="#1E293B" mb={4}>
            Section Rows by Department
          </Text>
          <Box overflowX="auto" maxH="440px" overflowY="auto">
            <Table size="sm" variant="simple">
              <Thead bg="#F8FAFC" position="sticky" top={0} zIndex={1}>
                <Tr>
                  <Th>Department</Th>
                  <Th isNumeric>
                    <Tooltip
                      label="Sections = COUNTA of Course Code in the Excel — one per section row"
                      hasArrow
                    >
                      <Text as="span" borderBottom="1px dotted" cursor="help">
                        Sections
                      </Text>
                    </Tooltip>
                  </Th>
                  <Th isNumeric>
                    <Tooltip
                      label="Credits = SUM of Credits over section rows"
                      hasArrow
                    >
                      <Text as="span" borderBottom="1px dotted" cursor="help">
                        Credits
                      </Text>
                    </Tooltip>
                  </Th>
                </Tr>
              </Thead>
              <Tbody>
                {deptRows.map((r) => (
                  <Tr
                    key={r.department}
                    cursor="pointer"
                    _hover={{ bg: '#EFF6FF', color: '#1D4ED8' }}
                    onClick={() => handleRowClick(r.department)}
                    title="Click to view sections in Grid / Workspace"
                  >
                    <Td fontWeight="500" color="#334155">{r.department}</Td>
                    <Td isNumeric fontWeight="600" color="#64748B">
                      {r.sections.toLocaleString()}
                    </Td>
                    <Td isNumeric fontWeight="600" color="#1E293B">
                      {r.credits.toLocaleString()}
                    </Td>
                  </Tr>
                ))}
                {/* Grand Total Row */}
                <Tr bg="#F1F5F9" position="sticky" bottom={0} zIndex={1}>
                  <Td fontWeight="700" color="#1E293B">Grand Total</Td>
                  <Td isNumeric fontWeight="700" color="#1E293B">
                    {deptData?.total?.sections?.toLocaleString() ?? '—'}
                  </Td>
                  <Td isNumeric fontWeight="700" color="#1E293B">
                    {deptData?.total?.credits?.toLocaleString() ?? '—'}
                  </Td>
                </Tr>
              </Tbody>
            </Table>
          </Box>
        </Box>
      </SimpleGrid>

      {/* Credits by Department Bar Chart */}
      <Box
        bg="white"
        p={5}
        borderRadius="16px"
        border="1px solid #E2E8F0"
        boxShadow="sm"
      >
        <Flex justify="space-between" align="center" mb={2}>
          <Box>
            <Text fontSize="md" fontWeight="700" color="#1E293B">
              Credits by Department
            </Text>
            <Text fontSize="xs" color="#64748B">
              Showing top departments sorted by total credits
            </Text>
          </Box>
        </Flex>
        <DeptBarChart rows={deptRows} />
      </Box>
    </Box>
  );
}
