// src/components/planning/review/ReviewLoadTab.jsx
import {
  Table, Thead, Tbody, Tr, Th, Td, Box, Text, HStack, Spinner, Alert, AlertIcon,
} from '@chakra-ui/react';
import { useEffect, useState } from 'react';
import { FeedbackChip } from '../workspace/FeedbackChip';
import { useFeedbackMap } from '../../../hooks/planning/useFeedbackMap';

/**
 * Load tab in ReviewDrawer — faculty load table for a department.
 */
export function ReviewLoadTab({ cycleId, departmentId, workload = 12 }) {
  const [rows, setRows] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const { feedbackMap } = useFeedbackMap(rows.map((r) => ({ pf_faculty_id: r.faculty_id })));

  useEffect(() => {
    if (!cycleId || !departmentId) return;
    setIsLoading(true);
    import('../../../services/planning/http').then(({ api }) =>
      api('GET', `/cycles/${cycleId}/summary/faculty-load`, { params: { department_id: departmentId } })
    )
      .then((res) => setRows(res?.data ?? []))
      .catch(() => setRows([]))
      .finally(() => setIsLoading(false));
  }, [cycleId, departmentId]);

  if (isLoading) return <HStack justify="center" py={8}><Spinner /></HStack>;

  const sorted = [...rows].sort((a, b) => ((b.planned ?? 0) - (b.workload ?? workload)) - ((a.planned ?? 0) - (a.workload ?? workload)));

  return (
    <Box>
      <Box overflowX="auto">
        <Table size="sm" variant="simple">
          <Thead bg="gray.50">
            <Tr>
              <Th>Faculty</Th>
              <Th>Type</Th>
              <Th isNumeric>Planned</Th>
              <Th isNumeric>Workload</Th>
              <Th isNumeric>Δ</Th>
              <Th isNumeric>Sections</Th>
              <Th>Feedback</Th>
            </Tr>
          </Thead>
          <Tbody>
            {sorted.map((r) => {
              const delta = (r.planned ?? 0) - (r.workload ?? workload);
              return (
                <Tr key={r.faculty_id} _hover={{ bg: 'gray.50' }}>
                  <Td>
                    <Text fontWeight="medium" fontSize="sm">{r.name}</Text>
                    {r.designation && <Text fontSize="xs" color="gray.500">{r.designation}</Text>}
                  </Td>
                  <Td><Text fontSize="sm">{r.employment_type ?? '—'}</Text></Td>
                  <Td isNumeric><Text fontSize="sm">{r.planned ?? 0}</Text></Td>
                  <Td isNumeric><Text fontSize="sm">{r.workload ?? workload}</Text></Td>
                  <Td isNumeric>
                    <Text fontSize="sm" color={delta > 0 ? 'red.500' : delta < 0 ? 'green.600' : 'gray.600'} fontWeight={delta > 0 ? 'semibold' : undefined}>
                      {delta > 0 ? '+' : ''}{delta}
                    </Text>
                  </Td>
                  <Td isNumeric><Text fontSize="sm">{r.section_count ?? 0}</Text></Td>
                  <Td>
                    <FeedbackChip data={feedbackMap?.get(r.faculty_id)} size="xs" />
                  </Td>
                </Tr>
              );
            })}
          </Tbody>
        </Table>
      </Box>
      <Text fontSize="xs" color="gray.500" mt={2} px={2}>
        Required faculty = ⌈credits/{workload}⌉ per offering
      </Text>
    </Box>
  );
}
