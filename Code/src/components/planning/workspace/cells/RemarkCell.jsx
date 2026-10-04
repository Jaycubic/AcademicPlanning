// src/components/planning/workspace/cells/RemarkCell.jsx
import {
  Box, Input, Text, Tooltip,
} from '@chakra-ui/react';
import { useState } from 'react';
import { useSectionEdit } from '../../../../hooks/planning/useSectionEdit';
import { LockClosedIcon } from '@heroicons/react/24/outline';

/**
 * Inline click-to-edit remark cell.
 * Saves on blur/Enter (max 500 chars).
 */
export function RemarkCell({ row, value, disabled, disabledReason, patchRow, refetch, ctx }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const { save } = useSectionEdit({ cycleId: ctx?.cycle?.id, patchRow, refetch, toast: ctx?.toast });

  if (disabled) {
    return (
      <Tooltip label={disabledReason} hasArrow>
        <Box cursor="not-allowed" display="flex" alignItems="center" gap={1} opacity={0.7}>
          <LockClosedIcon width={12} height={12} style={{ color: '#718096' }} />
          <Text fontSize="sm" noOfLines={1} color="gray.600">{value || '—'}</Text>
        </Box>
      </Tooltip>
    );
  }

  if (!editing) {
    return (
      <Tooltip label={value} hasArrow isDisabled={!value || value.length < 40}>
        <Text
          fontSize="sm"
          color={value ? 'gray.700' : 'gray.400'}
          noOfLines={1}
          cursor="pointer"
          onClick={() => { setDraft(value ?? ''); setEditing(true); }}
          _hover={{ bg: 'gray.50', borderRadius: 'sm' }}
          px={1}
        >
          {value || 'Add remark…'}
        </Text>
      </Tooltip>
    );
  }

  async function commit() {
    setEditing(false);
    if (draft !== (value ?? '')) {
      await save(row, { remark: draft }, { label: 'Remark' });
    }
  }

  return (
    <Box position="relative">
      <Input
        size="sm"
        value={draft}
        onChange={(e) => setDraft(e.target.value.slice(0, 500))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setEditing(false);
        }}
        autoFocus
        maxLength={500}
        fontSize="sm"
      />
      {draft.length > 450 && (
        <Text
          position="absolute"
          right={1}
          bottom={-4}
          fontSize="2xs"
          color={draft.length >= 500 ? 'red.500' : 'gray.400'}
        >
          {draft.length}/500
        </Text>
      )}
    </Box>
  );
}
