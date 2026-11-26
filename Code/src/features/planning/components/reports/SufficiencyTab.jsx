// src/components/planning/reports/SufficiencyTab.jsx
import { useState } from 'react';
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
  Switch,
  FormControl,
  FormLabel,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverHeader,
  PopoverBody,
  PopoverArrow,
  PopoverCloseButton,
  Button,
  IconButton,
  Progress,
  HStack,
  Link,
  Icon,
} from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';
import {
  AcademicCapIcon,
  UserGroupIcon,
  UsersIcon,
  ScaleIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline';
import { StatTile } from '../../../../components/planning/StatTile';
import { SufficiencyChart } from './SufficiencyChart';

export function SufficiencyTab({
  data,
  includeEmpty = false,
  onToggleIncludeEmpty,
  isAdmin = false,
  isLoading = false,
}) {
  const [countRegularOnly, setCountRegularOnly] = useState(false);

  const rawRows = data?.rows || [];
  const workload = data?.meta?.workload || 12;

  // Client-side regular faculty recompute
  let totalCredits = 0;
  let totalRequired = 0;
  let totalStrength = 0;

  const rows = rawRows.map((r) => {
    const cred = r.credits || 0;
    const req = r.required ?? Math.ceil(cred / workload);
    const str = countRegularOnly ? (r.regular_strength ?? r.strength) : r.strength;
    const suff = str - req;

    totalCredits += cred;
    totalRequired += req;
    totalStrength += str;

    return {
      ...r,
      effectiveStrength: str,
      effectiveSufficiency: suff,
    };
  });

  const totalSufficiency = totalStrength - totalRequired;
  const gapTone = totalSufficiency < 0 ? 'danger' : 'batch';

  return (
    <Box>
      {/* Top Stat Tiles */}
      <SimpleGrid columns={{ base: 2, sm: 2, md: 4 }} spacing={4} mb={6}>
        <StatTile
          icon={AcademicCapIcon}
          accent="credits"
          title="Total Credits"
          value={totalCredits}
          caption="Active sections credits"
        />
        <StatTile
          icon={UserGroupIcon}
          accent="offerings"
          title="Faculty Required"
          value={totalRequired}
          caption={`⌈credits ÷ ${workload}⌉ per department`}
        />
        <StatTile
          icon={UsersIcon}
          accent="sections"
          title="Current Strength"
          value={totalStrength}
          caption={countRegularOnly ? 'Regular faculty only' : 'All active faculty'}
        />
        <StatTile
          icon={ScaleIcon}
          accent="batch"
          tone={gapTone}
          title="Sufficiency Gap"
          value={totalSufficiency >= 0 ? `+${totalSufficiency}` : totalSufficiency}
          caption="Strength − Required"
        />
      </SimpleGrid>

      {/* Controls & Popover Row */}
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
        <HStack spacing={6} wrap="wrap">
          <FormControl display="flex" alignItems="center" w="auto">
            <Switch
              id="regular-faculty-only"
              colorScheme="blue"
              isChecked={countRegularOnly}
              onChange={(e) => setCountRegularOnly(e.target.checked)}
              mr={2}
            />
            <FormLabel htmlFor="regular-faculty-only" mb={0} fontSize="sm" fontWeight="600" cursor="pointer">
              Count regular faculty only
            </FormLabel>
          </FormControl>

          {onToggleIncludeEmpty && (
            <FormControl display="flex" alignItems="center" w="auto">
              <Switch
                id="include-empty-depts"
                colorScheme="blue"
                isChecked={includeEmpty}
                onChange={(e) => onToggleIncludeEmpty(e.target.checked)}
                mr={2}
              />
              <FormLabel htmlFor="include-empty-depts" mb={0} fontSize="sm" fontWeight="600" cursor="pointer">
                Include departments without sections
              </FormLabel>
            </FormControl>
          )}
        </HStack>

        {/* Calculation Info Popover */}
        <Popover placement="bottom-end">
          <PopoverTrigger>
            <Button
              size="xs"
              variant="ghost"
              leftIcon={<Icon as={InformationCircleIcon} boxSize={4} />}
              color="blue.600"
            >
              How is this calculated?
            </Button>
          </PopoverTrigger>
          <PopoverContent fontSize="xs" p={2} maxW="340px" boxShadow="lg">
            <PopoverArrow />
            <PopoverCloseButton />
            <PopoverHeader fontWeight="700">Faculty Sufficiency Calculation</PopoverHeader>
            <PopoverBody color="#475569" lineHeight="tall">
              <Text mb={2}>
                <strong>Required:</strong> ⌈Total credits ÷ workload⌉ calculated per department (workload = {workload} credits per faculty).
              </Text>
              <Text mb={2}>
                <strong>Strength:</strong> Count of active faculty in the department.
              </Text>
              <Text mb={2}>
                <strong>Sufficiency:</strong> Strength − Required.
              </Text>
              <Text fontSize="11px" color="#94A3B8">
                Note: The original Excel workbook's last column was typed manually and may differ.
              </Text>
              {isAdmin && (
                <Box mt={3} pt={2} borderTop="1px solid #F1F5F9">
                  <Link as={RouterLink} to="/planning/console?tab=settings" color="blue.600" fontWeight="600">
                    Edit workload target in Planning Settings →
                  </Link>
                </Box>
              )}
            </PopoverBody>
          </PopoverContent>
        </Popover>
      </Flex>

      {/* Table Card */}
      <Box
        bg="white"
        p={5}
        borderRadius="16px"
        border="1px solid #E2E8F0"
        boxShadow="sm"
        mb={8}
      >
        <Text fontSize="md" fontWeight="700" color="#1E293B" mb={4}>
          Department Faculty Sufficiency
        </Text>
        <Box overflowX="auto">
          <Table size="sm" variant="simple">
            <Thead bg="#F8FAFC">
              <Tr>
                <Th>Department</Th>
                <Th isNumeric>Total Credits</Th>
                <Th isNumeric>Required (⌈credits/{workload}⌉)</Th>
                <Th isNumeric>Current Strength</Th>
                <Th w="220px">Sufficiency</Th>
              </Tr>
            </Thead>
            <Tbody>
              {rows.map((r) => {
                const isNeg = r.effectiveSufficiency < 0;
                return (
                  <Tr key={r.department} _hover={{ bg: '#F8FAFC' }}>
                    <Td fontWeight="500" color="#334155">{r.department}</Td>
                    <Td isNumeric fontWeight="600" color="#64748B">
                      {r.credits.toLocaleString()}
                    </Td>
                    <Td isNumeric fontWeight="600" color="#D97706">
                      {r.required}
                    </Td>
                    <Td isNumeric fontWeight="600" color="#2563EB">
                      {r.effectiveStrength}
                    </Td>
                    <Td>
                      <HStack spacing={3}>
                        <Text
                          fontWeight="700"
                          fontSize="xs"
                          w="36px"
                          color={isNeg ? '#DC2626' : '#16A34A'}
                        >
                          {r.effectiveSufficiency >= 0 ? `+${r.effectiveSufficiency}` : r.effectiveSufficiency}
                        </Text>
                        <Box flex="1">
                          <Progress
                            value={Math.min(100, Math.max(10, (r.effectiveStrength / (r.required || 1)) * 100))}
                            size="xs"
                            borderRadius="full"
                            colorScheme={isNeg ? 'red' : 'green'}
                          />
                        </Box>
                      </HStack>
                    </Td>
                  </Tr>
                );
              })}

              {/* Totals Row */}
              <Tr bg="#F1F5F9">
                <Td fontWeight="700" color="#1E293B">Grand Total</Td>
                <Td isNumeric fontWeight="700" color="#1E293B">{totalCredits.toLocaleString()}</Td>
                <Td isNumeric fontWeight="700" color="#D97706">{totalRequired}</Td>
                <Td isNumeric fontWeight="700" color="#2563EB">{totalStrength}</Td>
                <Td>
                  <Text
                    fontWeight="700"
                    color={totalSufficiency < 0 ? '#DC2626' : '#16A34A'}
                  >
                    {totalSufficiency >= 0 ? `+${totalSufficiency}` : totalSufficiency}
                  </Text>
                </Td>
              </Tr>
            </Tbody>
          </Table>
        </Box>
      </Box>

      {/* Sufficiency Chart Card */}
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
              Faculty Required vs Current Strength
            </Text>
            <Text fontSize="xs" color="#64748B">
              Grouped comparison by department
            </Text>
          </Box>
        </Flex>
        <SufficiencyChart rows={rows} countRegularOnly={countRegularOnly} />
      </Box>
    </Box>
  );
}
