// src/components/annexureStudentCourses/ActiveFilterChips.jsx
import React from 'react';
import { Wrap, WrapItem, Tag, TagLabel, TagCloseButton, Button } from '@chakra-ui/react';
import { COLUMN_LABELS, FILTERABLE_COLUMNS } from '../../../../components/annexureStudentCourses/constants';

export default function ActiveFilterChips({
  columnFilters,
  setColumnFilters,
  onClearAll,
  columns = FILTERABLE_COLUMNS,
  labels = COLUMN_LABELS,
}) {
  const chips = [];
  columns.forEach(column => {
    (columnFilters[column] || []).forEach(value => {
      chips.push({ column, value });
    });
  });

  if (chips.length === 0) return null;

  const removeChip = (column, value) => {
    setColumnFilters(prev => ({
      ...prev,
      [column]: (prev[column] || []).filter(v => v !== value),
    }));
  };

  return (
    <Wrap spacing={2} mb={3} align="center">
      {chips.map(({ column, value }, idx) => (
        <WrapItem key={`${column}-${value}-${idx}`}>
          <Tag size="sm" borderRadius="full" variant="subtle" colorScheme="blue" py={1} pl={3}>
            <TagLabel fontWeight={600}>
              {labels[column] || column}: {value === '' ? '(Blank)' : value}
            </TagLabel>
            <TagCloseButton onClick={() => removeChip(column, value)} />
          </Tag>
        </WrapItem>
      ))}
      <WrapItem>
        <Button variant="link" size="xs" color="gray.500" onClick={onClearAll}>
          Clear all
        </Button>
      </WrapItem>
    </Wrap>
  );
}
