import {
  Flex, ButtonGroup, Button, Select, Text, HStack, Icon, Tooltip, IconButton,
} from '@chakra-ui/react'
import {
  TableCellsIcon, ListBulletIcon, ArrowDownTrayIcon, ChevronLeftIcon, ChevronRightIcon,
} from '@heroicons/react/24/outline'
import { ColumnPicker } from '../ColumnPicker'
import { FilterBar } from '../FilterBar'
import { SECTION_COLUMNS } from './columns'

/**
 * Planning Grid toolbar: view toggle, search/filter bar, column picker, page size, export, pagination.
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
  page = 1,
  totalPages = 1,
  totalCount = 0,
  onPageChange,
  onExport,
  isExporting = false,
}) {
  return (
    <Flex direction="column" gap={3}>
      <Flex align="center" justify="space-between" gap={2} flexWrap="wrap">
        <HStack spacing={2} flexWrap="wrap">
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

          {/* Export button */}
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Icon as={ArrowDownTrayIcon} boxSize={4} />}
            onClick={onExport}
            isLoading={isExporting}
            loadingText="Exporting..."
            borderRadius="8px"
          >
            Export
          </Button>
        </HStack>

        {/* Top-right pagination */}
        <HStack spacing={2} ml="auto">
          <Text fontSize="xs" color="gray.600" whiteSpace="nowrap">
            Page <strong>{page}</strong> of <strong>{Math.max(1, totalPages)}</strong>
            {totalCount > 0 && <span style={{ color: '#94A3B8' }}> ({totalCount} total)</span>}
          </Text>
          <IconButton
            size="sm"
            variant="outline"
            icon={<Icon as={ChevronLeftIcon} boxSize={4} />}
            isDisabled={page <= 1}
            onClick={() => onPageChange?.(page - 1)}
            aria-label="Previous page"
            borderRadius="8px"
          />
          <IconButton
            size="sm"
            variant="outline"
            icon={<Icon as={ChevronRightIcon} boxSize={4} />}
            isDisabled={page >= totalPages}
            onClick={() => onPageChange?.(page + 1)}
            aria-label="Next page"
            borderRadius="8px"
          />
        </HStack>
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
