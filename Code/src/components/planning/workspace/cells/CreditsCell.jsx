// src/components/planning/workspace/cells/CreditsCell.jsx
import {
  Box, HStack, NumberInput, NumberInputField, Text, Tooltip,
} from '@chakra-ui/react';
import { useSectionEdit } from '../../../../hooks/planning/useSectionEdit';
import { splitFor, isValidStep } from '../../../../utils/planning/creditSplit';

/**
 * Factory for PF/SF credits cell. When SF exists, both are editable + linked.
 * Usage: cellRenderers = { pf_credits: CreditsCell('PRIMARY'), sf_credits: CreditsCell('SECONDARY') }
 */
export function CreditsCell(role) {
  return function CreditsCellRenderer({ row, value, disabled, disabledReason, patchRow, refetch, ctx }) {
    const { save } = useSectionEdit({ cycleId: ctx?.cycle?.id, patchRow, refetch, toast: ctx?.toast });
    const C = row.credits ?? 0;
    const hasSf = !!row.sf_name;
    const creditsOk = row.credits_ok !== false;

    if (!hasSf) {
      // Read-only when no SF
      return (
        <Text fontSize="sm" color="gray.600" textAlign="right">
          {value ?? C}
        </Text>
      );
    }

    if (disabled) {
      return (
        <Tooltip label={disabledReason} hasArrow>
          <Text fontSize="sm" color={creditsOk ? 'gray.600' : 'red.500'} textAlign="right">
            {value ?? '—'}
          </Text>
        </Tooltip>
      );
    }

    const pfCredits = role === 'PRIMARY' ? (value ?? C) : (row.pf_credits ?? C);
    const sfCredits = role === 'SECONDARY' ? (value ?? 0) : (row.sf_credits ?? 0);

    async function handleChange(_, newVal) {
      if (isNaN(newVal)) return;
      let patch;
      if (role === 'PRIMARY') {
        const { pf, sf } = splitFor(C, newVal);
        patch = { pf_credits: pf, sf_credits: sf };
      } else {
        const { pf, sf } = splitFor(C, C - newVal);
        patch = { pf_credits: pf, sf_credits: sf };
      }
      await save(row, patch, { label: 'Credits' });
    }

    const isInvalid = !creditsOk;

    return (
      <Tooltip
        isDisabled={creditsOk}
        label={`PF ${row.pf_credits} + SF ${row.sf_credits} ≠ ${C} credits`}
        hasArrow
      >
        <Box>
          <NumberInput
            size="xs"
            value={value ?? ''}
            onChange={handleChange}
            step={0.5}
            min={0.5}
            max={C}
            precision={1}
            isInvalid={isInvalid}
            w="70px"
          >
            <NumberInputField
              textAlign="right"
              borderColor={isInvalid ? 'red.400' : undefined}
              _invalid={{ borderColor: 'red.400' }}
            />
          </NumberInput>
        </Box>
      </Tooltip>
    );
  };
}
