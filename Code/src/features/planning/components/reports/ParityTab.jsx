// src/components/planning/reports/ParityTab.jsx
import { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  Text,
  Select,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
  FormControl,
  FormLabel,
  FormHelperText,
  HStack,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Button,
  Spinner,
  Center,
} from '@chakra-ui/react';
import { useNavigate } from 'react-router-dom';
import { GoldenChecks } from '../../../../components/planning/reports/GoldenChecks';
import { reportService } from '../../../../services/planning/reportService';

const CATEGORY_COLORS = {
  ONLY_IN_CYCLE: 'purple',
  ONLY_IN_BASELINE: 'gray',
  SECTION_COUNT_DIFF: 'orange',
  CAPACITY_DIFF: 'yellow',
  SAME: 'green',
};

const CATEGORY_LABELS = {
  ONLY_IN_CYCLE: 'Only in this cycle',
  ONLY_IN_BASELINE: 'Only in baseline',
  SECTION_COUNT_DIFF: 'Section count differs',
  CAPACITY_DIFF: 'Capacity differs',
  SAME: 'Same',
};

export function ParityTab({
  cycleId,
  cycle,
  cycles = [],
  goldenData,
  onRefreshGolden,
  isLoadingGolden = false,
}) {
  const navigate = useNavigate();
  const isBaseline = !!cycle?.is_baseline;

  // Baseline comparison state (for non-baseline cycles)
  const baselineCycles = cycles.filter((c) => c.is_baseline);
  const defaultBaselineId = baselineCycles[0]?.id || '';
  const [againstCycleId, setAgainstCycleId] = useState(defaultBaselineId);
  const [batchYearShift, setBatchYearShift] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState(null);

  const [diffData, setDiffData] = useState(null);
  const [page, setPage] = useState(1);
  const [isLoadingDiff, setIsLoadingDiff] = useState(false);

  useEffect(() => {
    if (isBaseline || !cycleId || !againstCycleId) return;

    let mounted = true;
    async function fetchDiff() {
      setIsLoadingDiff(true);
      try {
        const res = await reportService.parity(cycleId, {
          against: againstCycleId,
          batch_year_shift: batchYearShift,
          category: selectedCategory || undefined,
          page,
          limit: 25,
        });
        if (!mounted) return;
        setDiffData(res?.data || null);
      } catch (err) {
        console.error('[ParityTab] Failed to fetch parity diff:', err);
      } finally {
        if (mounted) setIsLoadingDiff(false);
      }
    }

    fetchDiff();
    return () => { mounted = false; };
  }, [isBaseline, cycleId, againstCycleId, batchYearShift, selectedCategory, page]);

  // Mode 1: Baseline cycle
  if (isBaseline) {
    return (
      <GoldenChecks
        data={goldenData}
        isLoading={isLoadingGolden}
        onRefresh={onRefreshGolden}
      />
    );
  }

  // Mode 2: Engine-generated cycle comparison against baseline
  const summary = diffData?.summary || {
    only_in_cycle: 0,
    only_in_baseline: 0,
    section_count_diff: 0,
    capacity_diff: 0,
    same: 0,
  };

  const diffRows = diffData?.rows || [];
  const meta = diffData?.meta || {};
  const totalPages = meta.total_pages || 1;

  function handleRowClick(row) {
    navigate(
      `/planning/grid?cycle=${cycleId}&q=${encodeURIComponent(row.course_code)}&batch=${encodeURIComponent(row.batch)}`
    );
  }

  return (
    <Box>
      {/* Controls row */}
      <Flex
        justify="space-between"
        align="flex-start"
        wrap="wrap"
        gap={4}
        mb={6}
        bg="white"
        p={5}
        borderRadius="16px"
        border="1px solid #E2E8F0"
        boxShadow="sm"
      >
        <FormControl maxW="320px">
          <FormLabel fontSize="xs" fontWeight="700" color="#64748B" textTransform="uppercase">
            Compare With Baseline
          </FormLabel>
          <Select
            size="sm"
            borderRadius="8px"
            value={againstCycleId}
            onChange={(e) => {
              setAgainstCycleId(e.target.value);
              setPage(1);
            }}
          >
            {baselineCycles.map((bc) => (
              <option key={bc.id} value={bc.id}>
                {bc.academic_year} (Baseline #{bc.id})
              </option>
            ))}
          </Select>
        </FormControl>

        <FormControl maxW="240px">
          <FormLabel fontSize="xs" fontWeight="700" color="#64748B" textTransform="uppercase">
            Batch Year Shift
          </FormLabel>
          <NumberInput
            size="sm"
            maxW="120px"
            value={batchYearShift}
            onChange={(val) => {
              setBatchYearShift(parseInt(val, 10) || 0);
              setPage(1);
            }}
          >
            <NumberInputField borderRadius="8px" />
            <NumberInputStepper>
              <NumberIncrementStepper />
              <NumberDecrementStepper />
            </NumberInputStepper>
          </NumberInput>
          <FormHelperText fontSize="11px">
            Use +1 to compare AY 2028-29 first-years with AY 2027-28
          </FormHelperText>
        </FormControl>
      </Flex>

      {/* Clickable Filter Chips */}
      <Flex wrap="wrap" gap={3} mb={6}>
        {Object.entries(CATEGORY_LABELS).map(([catKey, label]) => {
          const count =
            catKey === 'ONLY_IN_CYCLE'
              ? summary.only_in_cycle
              : catKey === 'ONLY_IN_BASELINE'
              ? summary.only_in_baseline
              : catKey === 'SECTION_COUNT_DIFF'
              ? summary.section_count_diff
              : catKey === 'CAPACITY_DIFF'
              ? summary.capacity_diff
              : summary.same;

          const isSelected = selectedCategory === catKey;
          const colorScheme = CATEGORY_COLORS[catKey] || 'gray';

          return (
            <Button
              key={catKey}
              size="sm"
              variant={isSelected ? 'solid' : 'outline'}
              colorScheme={colorScheme}
              onClick={() => {
                setSelectedCategory(isSelected ? null : catKey);
                setPage(1);
              }}
              borderRadius="full"
              fontWeight="600"
            >
              {label} ({count})
            </Button>
          );
        })}
        {selectedCategory && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSelectedCategory(null);
              setPage(1);
            }}
          >
            Clear Filter
          </Button>
        )}
      </Flex>

      {/* Diff Table Card */}
      <Box
        bg="white"
        p={5}
        borderRadius="16px"
        border="1px solid #E2E8F0"
        boxShadow="sm"
      >
        <Text fontSize="md" fontWeight="700" color="#1E293B" mb={4}>
          Parity Comparison Rows ({meta.total || diffRows.length})
        </Text>

        {isLoadingDiff ? (
          <Center h="250px">
            <Spinner size="lg" color="blue.500" thickness="3px" />
          </Center>
        ) : (
          <>
            <Box overflowX="auto">
              <Table size="sm" variant="simple">
                <Thead bg="#F8FAFC">
                  <Tr>
                    <Th>Batch</Th>
                    <Th>Semester</Th>
                    <Th>Course Code</Th>
                    <Th>Course Title</Th>
                    <Th isNumeric>Baseline (Sec / Cap)</Th>
                    <Th isNumeric>This Cycle (Sec / Cap)</Th>
                    <Th textAlign="center">Category</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {diffRows.map((r, i) => (
                    <Tr
                      key={`${r.batch}-${r.semester}-${r.course_code}-${i}`}
                      cursor="pointer"
                      _hover={{ bg: '#EFF6FF' }}
                      onClick={() => handleRowClick(r)}
                      title="Click to view in Planning Grid"
                    >
                      <Td fontWeight="600" color="#334155">{r.batch}</Td>
                      <Td color="#64748B">{r.semester}</Td>
                      <Td fontWeight="700" color="#2563EB">{r.course_code}</Td>
                      <Td fontWeight="500" color="#1E293B" maxW="220px" isTruncated>
                        {r.course_title}
                      </Td>
                      <Td isNumeric fontWeight="600" color="#64748B">
                        {r.base ? `${r.base.sections} sec / ${r.base.capacity} cap` : '—'}
                      </Td>
                      <Td isNumeric fontWeight="700" color="#1E293B">
                        {r.cur ? `${r.cur.sections} sec / ${r.cur.capacity} cap` : '—'}
                      </Td>
                      <Td textAlign="center">
                        <Badge
                          size="sm"
                          colorScheme={CATEGORY_COLORS[r.category] || 'gray'}
                          variant="subtle"
                        >
                          {CATEGORY_LABELS[r.category] || r.category}
                        </Badge>
                      </Td>
                    </Tr>
                  ))}
                  {diffRows.length === 0 && (
                    <Tr>
                      <Td colSpan={7} textAlign="center" py={6} color="#94A3B8">
                        No rows found matching the filter.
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
