// src/components/planning/grid/GridToolbar.jsx
import {
  Flex, ButtonGroup, Button, Select, Text, HStack, Icon, Tooltip,
} from '@chakra-ui/react'
import { TableCellsIcon, ListBulletIcon, ArrowDownTrayIcon } from '@heroicons/react/24/outline'
import { ColumnPicker } from '../ColumnPicker'
import { FilterBar } from '../FilterBar'
import { SECTION_COLUMNS } from './columns'

/**
 * Planning Grid toolbar: view toggle, search/filter bar, column picker, page size, export.
 */
export function GridToolbar({
  view,
  onViewChange,
  search,
  onSearch,
  filterCount,
  onFiltersOpen,
  onClearAll,
  quickFilters,
  pageSize,
  onPageSizeChange,
  visibleColumnKeys,
  onColumnsChange,
  isSelectMode,
  onSelectToggle,
}) {
  return (
    <Flex direction="column" gap={3}>
      <Flex align="center" gap={2} flexWrap="wrap">
        {/* View toggle */}
        <ButtonGroup isAttached size="sm">
          <Button
            variant={view === 'sections' ? 'solid' : 'outline'}
            colorScheme={view === 'sections' ? 'blue' : 'gray'}
            leftIcon={<Icon as={ListBulletIcon} boxSize={4} />}
            onClick={() => onViewChange('sections')}
            borderRadius="8px 0 0 8px"
          >
            Sections
          </Button>
          <Button
            variant={view === 'offerings' ? 'solid' : 'outline'}
            colorScheme={view === 'offerings' ? 'blue' : 'gray'}
            leftIcon={<Icon as={TableCellsIcon} boxSize={4} />}
            onClick={() => onViewChange('offerings')}
            borderRadius="0 8px 8px 0"
          >
            Offerings
          </Button>
        </ButtonGroup>

        {/* Column picker (sections only) */}
        {view === 'sections' && (
          <ColumnPicker
            columns={SECTION_COLUMNS.filter((c) => !c.locked)}
            storageKey="planning_grid_columns"
            visibleKeys={visibleColumnKeys}
            onChange={onColumnsChange}
          />
        )}

        {/* Page size */}
        <Select
          size="sm"
          w="90px"
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          borderRadius="8px"
          border="1px solid #E2E8F0"
        >
          <option value={100}>100</option>
          <option value={200}>200</option>
          <option value={500}>500</option>
        </Select>

        {/* Select mode */}
        <Button
          size="sm"
          variant={isSelectMode ? 'solid' : 'outline'}
          colorScheme={isSelectMode ? 'blue' : 'gray'}
          onClick={onSelectToggle}
          borderRadius="8px"
        >
          Select
        </Button>

        {/* Export (disabled - P9) */}
        <Tooltip label="Available in Reports & Export">
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Icon as={ArrowDownTrayIcon} boxSize={4} />}
            isDisabled
            borderRadius="8px"
          >
            Export
          </Button>
        </Tooltip>
      </Flex>

      {/* Search / Filter bar with quick chips */}
      <FilterBar
        search={search}
        onSearch={onSearch}
        filterCount={filterCount}
        onFiltersOpen={onFiltersOpen}
        onClearAll={onClearAll}
        quickFilters={quickFilters}
      />
    </Flex>
  )
}
