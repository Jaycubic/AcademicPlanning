// src/components/planning/workspace/FacultyTypeChip.jsx
import { Badge } from '@chakra-ui/react';
import { FACULTY_TYPE_COLORS } from '../../../../components/planning/tokens';

/**
 * Small badge showing faculty employment type (Regular, Visiting, Adjunct, etc.)
 */
export function FacultyTypeChip({ type, size = 'sm' }) {
  if (!type) return null;
  const colorScheme = FACULTY_TYPE_COLORS[type] ?? 'gray';
  return (
    <Badge colorScheme={colorScheme} variant="subtle" fontSize="2xs" px={1.5} py={0.5}>
      {type}
    </Badge>
  );
}
