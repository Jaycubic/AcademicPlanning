// src/components/planning/workspace/cells/PfNameCell.jsx
import {
  Box, HStack, Tag, Text, Tooltip, Popover, PopoverTrigger,
  PopoverContent, PopoverBody, useDisclosure,
} from '@chakra-ui/react';
import { LockClosedIcon } from '@heroicons/react/24/outline';
import { FacultyPicker } from '../FacultyPicker';
import { LoadWarning } from '../LoadBar';
import { useSectionEdit } from '../../../../hooks/planning/useSectionEdit';

/**
 * Primary Faculty name cell — opens FacultyPicker on click/Enter.
 * Registered in CELL_RENDERERS.
 *
 * Cell renderer signature:
 *   ({ row, column, value, disabled, disabledReason, patchRow, refetch, ctx }) => ReactNode
 */
export function PfNameCell({ row, value, disabled, disabledReason, patchRow, refetch, ctx }) {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { save } = useSectionEdit({ cycleId: ctx?.cycle?.id, patchRow, refetch, toast: ctx?.toast });

  const isTBD = row.pf_is_tbd;
  const isNew = row.pf_is_new;
  const isUnlinked = !row.pf_faculty_id && !isTBD && row.pf_name;
  const pfFeedback = ctx?.feedbackMap?.get(row.pf_faculty_id);
  const isOverload = row.pf_planned_load > (row.workload_credits ?? 12);

  async function handleSelect(payload) {
    if (payload === null) {
      await save(row, { primary: null }, { label: 'Primary faculty cleared' });
    } else if (payload.is_tbd) {
      await save(row, { primary: { is_tbd: true } }, { label: 'Primary faculty' });
    } else if (payload.is_new) {
      await save(row, { primary: { name_raw: payload.name_raw, employment_type: payload.employment_type, is_new: true } }, { label: 'Primary faculty' });
    } else {
      await save(row, { primary: { faculty_id: payload.faculty_id, employment_type: payload.employment_type } }, { label: 'Primary faculty' });
    }
  }

  if (disabled) {
    return (
      <Tooltip label={disabledReason} hasArrow>
        <HStack spacing={1} cursor="not-allowed" opacity={0.7}>
          <LockClosedIcon width={12} height={12} style={{ color: '#718096' }} />
          <Text fontSize="sm" noOfLines={1}>{value || '—'}</Text>
        </HStack>
      </Tooltip>
    );
  }

  return (
    <Box position="relative">
      <Popover isOpen={isOpen} onClose={onClose} isLazy placement="bottom-start">
        <PopoverTrigger>
          <HStack
            spacing={1.5}
            cursor="pointer"
            onClick={onOpen}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}
            _hover={{ bg: 'blue.50', borderRadius: 'sm' }}
            px={1}
            py={0.5}
            borderRadius="sm"
          >
            {isTBD ? (
              <Tag size="sm" colorScheme="red" variant="outline">TBD</Tag>
            ) : (
              <>
                {isNew && (
                  <Tag size="xs" colorScheme="blue" variant="subtle">NEW</Tag>
                )}
                {isUnlinked && (
                  <Tooltip label="Name not linked to a faculty record — Fix names" hasArrow>
                    <Box w={2} h={2} borderRadius="full" bg="orange.400" flexShrink={0} />
                  </Tooltip>
                )}
                <Text fontSize="sm" noOfLines={1}>{value || <Text color="gray.400">+ Assign</Text>}</Text>
                {isOverload && (
                  <LoadWarning
                    facultyId={row.pf_faculty_id}
                    cycleId={ctx?.cycle?.id}
                    planned={row.pf_planned_load}
                    workload={row.workload_credits ?? 12}
                  />
                )}
              </>
            )}
          </HStack>
        </PopoverTrigger>
        <PopoverContent w="560px" p={0} boxShadow="xl" border="none">
          <PopoverBody p={0}>
            <FacultyPicker
              role="PRIMARY"
              row={row}
              departmentId={row.department_id}
              cycleId={ctx?.cycle?.id}
              onSelect={handleSelect}
              onClose={onClose}
              excludeFacultyId={row.sf_faculty_id}
              feedbackMap={ctx?.feedbackMap}
              isAdmin={ctx?.scope?.is_admin}
            />
          </PopoverBody>
        </PopoverContent>
      </Popover>
    </Box>
  );
}
