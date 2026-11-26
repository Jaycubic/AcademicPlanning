// src/components/planning/review/ReviewFindingsTab.jsx
import { Box, Button, HStack, Spinner, Text } from '@chakra-ui/react';
import { useState, useEffect } from 'react';
import { workflowService } from '../../../../services/planning/workflowService';
import { FindingsList } from '../../../../components/planning/FindingsList';
import { ArrowPathIcon } from '@heroicons/react/24/outline';

/**
 * Findings tab inside ReviewDrawer.
 */
export function ReviewFindingsTab({ cycleId, departmentId }) {
  const [findings, setFindings] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  function load() {
    if (!cycleId || !departmentId) return;
    setIsLoading(true);
    workflowService.findings(cycleId, departmentId)
      .then((res) => {
        const payload = res?.data ?? res;
        const list = Array.isArray(payload) ? payload : (payload?.findings ?? []);
        setFindings(list);
      })
      .catch(() => setFindings([]))
      .finally(() => setIsLoading(false));
  }

  useEffect(() => { load(); }, [cycleId, departmentId]);

  if (isLoading) return <HStack justify="center" py={8}><Spinner /></HStack>;

  return (
    <Box>
      <HStack justify="flex-end" mb={2}>
        <Button size="xs" leftIcon={<ArrowPathIcon width={12} />} variant="ghost" onClick={load}>
          Re-check
        </Button>
      </HStack>
      <FindingsList findings={findings ?? []} />
    </Box>
  );
}
