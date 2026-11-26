// src/components/planning/review/SubmissionsTable.jsx
import {
  Table, Thead, Tbody, Tr, Th, Td, Box, HStack, Text, Progress, Badge,
  Tooltip, Button, IconButton, Checkbox, useDisclosure,
} from '@chakra-ui/react';
import { formatDistanceToNow } from 'date-fns';
import { StatusChip } from '../../../../components/planning/StatusChip';
import { EyeIcon, CheckIcon, ArrowUturnLeftIcon, BellIcon } from '@heroicons/react/24/outline';

const STATUS_ORDER = { SUBMITTED: 0, RETURNED: 1, OPEN: 2, APPROVED: 3 };

/**
 * Submissions table for Dean Review — sortable, multi-select.
 */
export function SubmissionsTable({
  submissions = [],
  isLoading,
  onReview,
  onApprove,
  onReturn,
  onReopen,
  onRemind,
  isAdmin,
  selectedIds,
  onSelectChange,
}) {
  const sorted = [...submissions].sort(
    (a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9)
  );

  function toggleSelect(id) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectChange(next);
  }

  function toggleAll() {
    if (selectedIds.size === submissions.length) onSelectChange(new Set());
    else onSelectChange(new Set(submissions.map((s) => s.department_id)));
  }

  return (
    <Box overflowX="auto" borderRadius="xl" border="1px solid" borderColor="gray.200" bg="white">
      <Table size="sm" variant="simple">
        <Thead bg="gray.50">
          <Tr>
            {isAdmin && (
              <Th w="40px">
                <Checkbox
                  isChecked={selectedIds?.size === submissions.length && submissions.length > 0}
                  onChange={toggleAll}
                  size="sm"
                />
              </Th>
            )}
            <Th>Department</Th>
            <Th>HOD</Th>
            <Th>Status</Th>
            <Th>Completeness</Th>
            <Th isNumeric>TBD</Th>
            <Th isNumeric>Missing PF</Th>
            <Th>Submitted</Th>
            <Th></Th>
          </Tr>
        </Thead>
        <Tbody>
          {sorted.map((sub) => {
            const pct = sub.completeness?.sections > 0
              ? Math.round((sub.completeness.with_pf / sub.completeness.sections) * 100)
              : 0;
            const isSelected = selectedIds?.has(sub.department_id);
            return (
              <Tr
                key={sub.department_id}
                _hover={{ bg: 'gray.50' }}
                bg={isSelected ? 'blue.50' : undefined}
              >
                {isAdmin && (
                  <Td>
                    <Checkbox
                      isChecked={isSelected}
                      onChange={() => toggleSelect(sub.department_id)}
                      size="sm"
                    />
                  </Td>
                )}
                <Td>
                  <Text fontWeight="medium" fontSize="sm">{sub.department_name}</Text>
                  <Text fontSize="xs" color="gray.500">{sub.school_name}</Text>
                </Td>
                <Td>
                  <Text fontSize="sm">{sub.hod_name ?? '—'}</Text>
                </Td>
                <Td>
                  <StatusChip kind="submission" status={sub.status} />
                </Td>
                <Td>
                  <HStack spacing={2} minW="120px">
                    <Progress value={pct} size="sm" colorScheme="blue" flex={1} borderRadius="full" />
                    <Text fontSize="xs" color="gray.600">{pct}%</Text>
                  </HStack>
                </Td>
                <Td isNumeric>
                  <Text fontSize="sm" color={sub.completeness?.tbd > 0 ? 'orange.600' : 'gray.600'}>
                    {sub.completeness?.tbd ?? 0}
                  </Text>
                </Td>
                <Td isNumeric>
                  <Text fontSize="sm" color={sub.completeness?.missing > 0 ? 'red.600' : 'gray.600'}>
                    {sub.completeness?.missing ?? 0}
                  </Text>
                </Td>
                <Td>
                  {sub.submitted_at ? (
                    <Tooltip label={new Date(sub.submitted_at).toLocaleString()} hasArrow>
                      <Text fontSize="xs" color="gray.500">
                        {formatDistanceToNow(new Date(sub.submitted_at), { addSuffix: true })}
                      </Text>
                    </Tooltip>
                  ) : '—'}
                </Td>
                <Td>
                  <HStack spacing={1}>
                    <Tooltip label="Review" hasArrow>
                      <IconButton
                        icon={<EyeIcon width={14} />}
                        size="xs"
                        variant="ghost"
                        aria-label="Review"
                        onClick={() => onReview(sub)}
                      />
                    </Tooltip>
                    {sub.status === 'SUBMITTED' && (
                      <>
                        <Tooltip label="Approve" hasArrow>
                          <IconButton
                            icon={<CheckIcon width={14} />}
                            size="xs"
                            colorScheme="green"
                            variant="ghost"
                            aria-label="Approve"
                            onClick={() => onApprove(sub)}
                          />
                        </Tooltip>
                        <Tooltip label="Return to HOD" hasArrow>
                          <IconButton
                            icon={<ArrowUturnLeftIcon width={14} />}
                            size="xs"
                            colorScheme="red"
                            variant="ghost"
                            aria-label="Return"
                            onClick={() => onReturn(sub)}
                          />
                        </Tooltip>
                      </>
                    )}
                    {isAdmin && sub.status !== 'APPROVED' && sub.status !== 'SUBMITTED' && (
                      <Tooltip label="Remind" hasArrow>
                        <IconButton
                          icon={<BellIcon width={14} />}
                          size="xs"
                          variant="ghost"
                          aria-label="Remind"
                          onClick={() => onRemind(sub)}
                        />
                      </Tooltip>
                    )}
                    {isAdmin && sub.status === 'APPROVED' && (
                      <Button size="xs" variant="ghost" onClick={() => onReopen(sub)}>
                        Reopen
                      </Button>
                    )}
                  </HStack>
                </Td>
              </Tr>
            );
          })}
        </Tbody>
      </Table>
    </Box>
  );
}
