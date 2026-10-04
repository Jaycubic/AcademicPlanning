// src/components/annexureStudentCourses/FilterDrawer.jsx
import React, { useEffect, useState } from 'react';
import {
  Drawer, DrawerOverlay, DrawerContent, DrawerCloseButton, DrawerHeader,
  DrawerBody, DrawerFooter, Accordion, AccordionItem, AccordionButton,
  AccordionPanel, AccordionIcon, Box, Flex, Text, Input, Button, Checkbox,
  Badge, Divider,
} from '@chakra-ui/react';
import { Virtuoso } from 'react-virtuoso';
import { FILTERABLE_COLUMNS, COLUMN_LABELS, TOKENS } from './constants';
import { annexureStudentCoursesService } from '../../services/annexureStudentCoursesService';

function ColumnFilterPanel({ column, selected, onChange, labels = COLUMN_LABELS, getUnique = annexureStudentCoursesService.getUnique }) {
  const [filterText, setFilterText] = useState('');
  const [values, setValues] = useState([]);
  const [blanksMatch, setBlanksMatch] = useState(true);

  useEffect(() => {
    const lc = filterText.toLowerCase();
    setBlanksMatch(filterText === '' || '(blank)'.includes(lc));
    const timer = setTimeout(async () => {
      try {
        const vals = await getUnique(column, filterText);
        const sorted = [...vals].sort((a, b) => {
          const aStr = String(a), bStr = String(b);
          const aStarts = aStr.toLowerCase().startsWith(lc);
          const bStarts = bStr.toLowerCase().startsWith(lc);
          if (aStarts !== bStarts) return aStarts ? -1 : 1;
          return aStr.localeCompare(bStr);
        });
        setValues(sorted);
      } catch (error) {
        console.error(`Error fetching unique values for ${column}:`, error);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [filterText, column]);

  const toggle = (val, checked) => {
    const v = val || '';
    const next = checked
      ? [...new Set([...selected, v])]
      : selected.filter(s => s !== v);
    onChange(next);
  };

  const selectAll = () => {
    const all = values.map(v => String(v));
    if (blanksMatch) all.push('');
    onChange([...new Set(all)]);
  };

  const clearColumn = () => onChange([]);

  const rows = [...(blanksMatch ? ['__blank__'] : []), ...values];

  return (
    <Box>
      <Input
        placeholder={`Search ${COLUMN_LABELS[column] || column}...`}
        size="sm" mb={2} value={filterText}
        onChange={e => setFilterText(e.target.value)}
      />
      <Flex justify="space-between" align="center" mb={2}>
        <Button variant="link" size="xs" onClick={selectAll} color="blue.600">Select all</Button>
        <Button variant="link" size="xs" onClick={clearColumn} color="gray.500">Clear</Button>
        <Text fontSize="xs" color={TOKENS.textMuted}>{rows.length} value{rows.length !== 1 ? 's' : ''}</Text>
      </Flex>
      <Box border="1px solid" borderColor={TOKENS.cardBorder} borderRadius="6px">
        <Virtuoso
          style={{ height: '170px', width: '100%' }}
          data={rows}
          itemContent={(index, item) => {
            const isBlank = item === '__blank__';
            const val = isBlank ? '' : String(item);
            const label = isBlank ? '(Blank)' : String(item);
            return (
              <Flex key={index} align="center" px={3} py={1.5}>
                <Checkbox
                  size="sm"
                  isChecked={selected.includes(val)}
                  onChange={e => toggle(val, e.target.checked)}
                >
                  <Text fontSize="13px">{label}</Text>
                </Checkbox>
              </Flex>
            );
          }}
        />
      </Box>
    </Box>
  );
}

export default function FilterDrawer({
  isOpen,
  onClose,
  columnFilters,
  setColumnFilters,
  onClearAll,
  columns = FILTERABLE_COLUMNS,
  labels = COLUMN_LABELS,
  getUnique = annexureStudentCoursesService.getUnique,
}) {
  const activeCount = (col) => columnFilters[col]?.length || 0;
  const totalActive = columns.reduce((sum, c) => sum + activeCount(c), 0);

  return (
    <Drawer isOpen={isOpen} placement="right" onClose={onClose} size="sm">
      <DrawerOverlay />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader borderBottom="1px solid" borderColor={TOKENS.cardBorder}>
          <Text fontSize="17px" fontWeight={700} color={TOKENS.titleColor}>Build Filters</Text>
          <Text fontSize="13px" fontWeight={400} color={TOKENS.textMuted} mt={1}>
            Select values per field, like a list-view filter. Stats and the grid below update live.
          </Text>
        </DrawerHeader>
        <DrawerBody p={0}>
          <Accordion allowMultiple defaultIndex={[]}>
            {columns.map(column => (
              <AccordionItem key={column} borderColor={TOKENS.cardBorder}>
                <AccordionButton py={3}>
                  <Flex flex="1" align="center" gap={2} textAlign="left">
                    <Text fontSize="14px" fontWeight={600} color={TOKENS.titleColor}>
                      {labels[column] || column}
                    </Text>
                    {activeCount(column) > 0 && (
                      <Badge colorScheme="blue" borderRadius="full" fontSize="10px">
                        {activeCount(column)}
                      </Badge>
                    )}
                  </Flex>
                  <AccordionIcon />
                </AccordionButton>
                <AccordionPanel pb={4}>
                  <ColumnFilterPanel
                    column={column}
                    selected={columnFilters[column] || []}
                    onChange={(vals) => setColumnFilters(prev => ({ ...prev, [column]: vals }))}
                    labels={labels}
                    getUnique={getUnique}
                  />
                </AccordionPanel>
              </AccordionItem>
            ))}
          </Accordion>
        </DrawerBody>
        <Divider />
        <DrawerFooter gap={2}>
          <Button variant="outline" onClick={onClearAll} isDisabled={totalActive === 0}>
            Clear all ({totalActive})
          </Button>
          <Button colorScheme="blue" onClick={onClose}>Done</Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
