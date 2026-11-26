// src/components/planning/grid/GridFilterDrawer.jsx
import {
  Drawer, DrawerOverlay, DrawerContent, DrawerHeader, DrawerBody, DrawerCloseButton,
  VStack, Text, Accordion, AccordionItem, AccordionButton, AccordionPanel, AccordionIcon,
  Flex, Badge, Button,
} from '@chakra-ui/react'
import { FILTERABLE_COLUMNS, COLUMN_LABELS } from '../../../../components/annexureStudentCourses/constants'
import FilterDrawer from '../../../../components/annexureStudentCourses/FilterDrawer'

// Grid-specific filterable columns for sections view
export const GRID_SECTION_FILTER_COLUMNS = [
  'batch', 'semester', 'department', 'area', 'source',
  'faculty_status', 'employment_type',
]

export const GRID_SECTION_FILTER_LABELS = {
  batch: 'Batch',
  semester: 'Semester',
  department: 'Department',
  area: 'Area',
  source: 'Source',
  faculty_status: 'Faculty Status',
  employment_type: 'Employment Type',
}

/**
 * Grid filter drawer — reuses FilterDrawer with planning-specific columns.
 * Props: { isOpen, onClose, columnFilters, setColumnFilters, onClearAll, columns?, labels?, getUnique? }
 */
export function GridFilterDrawer({
  isOpen,
  onClose,
  columnFilters,
  setColumnFilters,
  onClearAll,
  columns = GRID_SECTION_FILTER_COLUMNS,
  labels = GRID_SECTION_FILTER_LABELS,
  getUnique,
}) {
  return (
    <FilterDrawer
      isOpen={isOpen}
      onClose={onClose}
      columnFilters={columnFilters}
      setColumnFilters={setColumnFilters}
      onClearAll={onClearAll}
      columns={columns}
      labels={labels}
      getUnique={getUnique}
    />
  )
}
