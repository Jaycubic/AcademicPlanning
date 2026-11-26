// src/components/planning/workspace/DepartmentSwitcher.jsx
import { Select, HStack, Text } from '@chakra-ui/react';

/**
 * Dropdown to switch between departments the user has scope over.
 * Hidden when the user has exactly one department (auto-selected).
 */
export function DepartmentSwitcher({ departments = [], value, onChange, isAdmin }) {
  if (!isAdmin && departments.length <= 1) return null;

  return (
    <HStack spacing={2} mb={3}>
      <Text fontSize="sm" color="gray.600" flexShrink={0}>Department:</Text>
      <Select
        size="sm"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        maxW="280px"
        borderRadius="md"
      >
        {isAdmin && <option value="">All departments</option>}
        {departments.map((d) => (
          <option key={d.id} value={d.id}>{d.name}</option>
        ))}
      </Select>
    </HStack>
  );
}
