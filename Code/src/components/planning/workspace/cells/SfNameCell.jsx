// src/components/planning/workspace/cells/SfNameCell.jsx
import {
  Box, HStack, Tag, Text, Tooltip, Popover, PopoverTrigger,
  PopoverContent, PopoverBody, useDisclosure,
} from '@chakra-ui/react';
import { LockClosedIcon } from '@heroicons/react/24/outline';
import { FacultyPicker } from '../FacultyPicker';
import { useSectionEdit } from '../../../../hooks/planning/useSectionEdit';

/**
 * Secondary Faculty name cell — opens FacultyPicker on click/Enter.
 */
export function SfNameCell({ row, value, disabled, disabledReason, patchRow, refetch, ctx }) {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { save } = useSectionEdit({ cycleId: ctx?.cycle?.id, patchRow, refetch, toast: ctx?.toast });

  const isNew = row.sf_is_new;
  const isUnlinked = !row.sf_faculty_id && !row.sf_is_tbd && row.sf_name;

  async function handleSelect(payload) {
    if (payload === null) {
      await save(row, { secondary: null }, { label: 'Secondary faculty cleared' });
    } else if (payload.is_tbd) {
      await save(row, { secondary: { is_tbd: true } }, { label: 'Secondary faculty' });
    } else if (payload.is_new) {
      await save(row, { secondary: { name_raw: payload.name_raw, employment_type: payload.employment_type, is_new: true } }, { label: 'Secondary faculty' });
    } else {
      await save(row, { secondary: { faculty_id: payload.faculty_id, employment_type: payload.employment_type } }, { label: 'Secondary faculty' });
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
            {value ? (
              <>
                {isNew && <Tag size="xs" colorScheme="blue" variant="subtle">NEW</Tag>}
                {isUnlinked && (
                  <Tooltip label="Name not linked to a faculty record — Fix names" hasArrow>
                    <Box w={2} h={2} borderRadius="full" bg="orange.400" flexShrink={0} />
                  </Tooltip>
                )}
                <Text fontSize="sm" noOfLines={1}>{value}</Text>
              </>
            ) : (
              <Text fontSize="sm" color="gray.400">+ Add secondary</Text>
            )}
          </HStack>
        </PopoverTrigger>
        <PopoverContent w="560px" p={0} boxShadow="xl" border="none">
          <PopoverBody p={0}>
            <FacultyPicker
              role="SECONDARY"
              row={row}
              departmentId={row.department_id}
              cycleId={ctx?.cycle?.id}
              onSelect={handleSelect}
              onClose={onClose}
              excludeFacultyId={row.pf_faculty_id}
              feedbackMap={ctx?.feedbackMap}
              isAdmin={ctx?.scope?.is_admin}
            />
          </PopoverBody>
        </PopoverContent>
      </Popover>
    </Box>
  );
}
