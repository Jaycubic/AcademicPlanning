// src/components/planning/workspace/cells/TypeCell.jsx
import { Select, Tooltip, Text } from '@chakra-ui/react';
import { LockClosedIcon } from '@heroicons/react/24/outline';
import { FACULTY_TYPES } from '../../../../utils/planning/facultyType';
import { useSectionEdit } from '../../../../hooks/planning/useSectionEdit';

/**
 * Factory that returns a TypeCell for PRIMARY or SECONDARY role.
 * Usage: cellRenderers = { pf_type: TypeCell('PRIMARY'), sf_type: TypeCell('SECONDARY') }
 */
export function TypeCell(role) {
  return function TypeCellRenderer({ row, value, disabled, disabledReason, patchRow, refetch, ctx }) {
    const { save } = useSectionEdit({ cycleId: ctx?.cycle?.id, patchRow, refetch, toast: ctx?.toast });

    const hasFaculty = role === 'PRIMARY' ? (row.pf_name && !row.pf_is_tbd) : !!row.sf_name;

    if (disabled) {
      return (
        <Tooltip label={disabledReason} hasArrow>
          <Text fontSize="sm" color="gray.500">{value || '—'}</Text>
        </Tooltip>
      );
    }

    async function handleChange(e) {
      const employment_type = e.target.value;
      if (role === 'PRIMARY') {
        await save(row, { primary: { faculty_id: row.pf_faculty_id, employment_type } }, { label: 'Faculty type' });
      } else {
        await save(row, { secondary: { faculty_id: row.sf_faculty_id, employment_type } }, { label: 'Faculty type' });
      }
    }

    return (
      <Select
        size="xs"
        value={value ?? ''}
        onChange={handleChange}
        isDisabled={!hasFaculty}
        borderRadius="md"
        fontSize="xs"
        w="140px"
      >
        <option value="">—</option>
        {FACULTY_TYPES.map((t) => (
          <option key={t} value={t}>{t}</option>
        ))}
      </Select>
    );
  };
}
