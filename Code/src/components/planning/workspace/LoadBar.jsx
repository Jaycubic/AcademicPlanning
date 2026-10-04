// src/components/planning/workspace/LoadBar.jsx
import { Box, Flex, Progress, Text, Tooltip } from '@chakra-ui/react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import { facultyService } from '../../../services/planning/facultyService';

const PCT_ORANGE = 100;
const PCT_RED = 115;

function pct(planned, workload) {
  if (!workload) return 0;
  return Math.round((planned / workload) * 100);
}

function colorScheme(p) {
  if (p > PCT_RED) return 'red';
  if (p > PCT_ORANGE) return 'orange';
  return 'green';
}

/**
 * Thin progress bar: green ≤100%, orange 100-115%, red >115%.
 * Label: "8/12"
 */
export function LoadBar({ planned = 0, workload = 12, size = 'sm' }) {
  const p = pct(planned, workload);
  return (
    <Flex align="center" gap={1} minW="80px">
      <Progress
        value={Math.min(p, 100)}
        colorScheme={colorScheme(p)}
        size="xs"
        flex={1}
        borderRadius="full"
      />
      <Text fontSize="2xs" color="gray.500" whiteSpace="nowrap">
        {planned}/{workload}
      </Text>
    </Flex>
  );
}

/**
 * Orange warning icon shown when planned > workload.
 * Lazily fetches detail on hover.
 */
export function LoadWarning({ facultyId, cycleId, planned, workload }) {
  const [detail, setDetail] = useState(null);
  const [loaded, setLoaded] = useState(false);

  async function onOpen() {
    if (loaded || !facultyId) return;
    try {
      const res = await facultyService.load(facultyId, cycleId);
      setDetail(res?.data ?? res);
    } catch {
      setDetail(null);
    } finally {
      setLoaded(true);
    }
  }

  const label = detail
    ? detail.sections?.map((s) => `${s.course_code} ${s.section_id} · ${s.credits}cr`).join('\n')
    : `${planned}/${workload} credits`;

  return (
    <Tooltip label={label} hasArrow whiteSpace="pre-line" onOpen={onOpen}>
      <Box as="span" display="inline-flex" alignItems="center" color="orange.500" cursor="help">
        <ExclamationTriangleIcon width={14} height={14} />
        <Text as="span" fontSize="2xs" ml={0.5} fontWeight="semibold">
          {planned}/{workload}
        </Text>
      </Box>
    </Tooltip>
  );
}
