// Code/src/components/planning/workflow/crosslist/RuleTable.jsx
import React from 'react';
import {
  Box,
  Flex,
  HStack,
  Text,
  Badge,
  Input,
  Select,
  Button,
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  IconButton,
  Tooltip,
  Wrap,
  WrapItem,
} from '@chakra-ui/react';
import {
  EllipsisVerticalIcon,
  PencilSquareIcon,
  NoSymbolIcon,
  CheckCircleIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { DataTable } from '../../DataTable';
import { SourceBadge } from '../../SourceBadge';

export function RuleTable({
  rules = [],
  isLoading = false,
  scopeBatches = [],
  filters = {},
  onFilterChange,
  onEditRule,
  onSetStatus,
  selectedIds = new Set(),
  onSelectionChange,
  onBulkStatus,
}) {
  const columns = [
    { key: 'batch', label: 'Batch', width: 110, sortable: true },
    { key: 'major', label: 'Major', width: 160, sortable: true },
    { key: 'minor', label: 'Minor', width: 140, sortable: true },
    { key: 'course_code', label: 'Course', width: 120, sortable: true },
    { key: 'conflict_codes', label: 'Conflicting Courses', width: 260 },
    { key: 'source', label: 'Source', width: 100, align: 'center' },
    { key: 'status', label: 'Status', width: 110, align: 'center' },
    { key: 'actions', label: 'Actions', width: 90, align: 'center' },
  ];

  const renderCell = (row, col) => {
    switch (col.key) {
      case 'batch':
        return (
          <Text fontSize="xs" fontWeight="bold" color="gray.800">
            {row.batch}
          </Text>
        );

      case 'major':
        return (
          <Text fontSize="xs" color={row.major ? 'gray.700' : 'gray.400'}>
            {row.major || 'Batch-wide'}
          </Text>
        );

      case 'minor':
        return (
          <Text fontSize="xs" color={row.minor ? 'gray.700' : 'gray.400'}>
            {row.minor || '—'}
          </Text>
        );

      case 'course_code':
        return (
          <Text fontSize="xs" fontWeight="bold" color="blue.700">
            {row.course_code}
          </Text>
        );

      case 'conflict_codes':
        return (
          <Wrap spacing={1}>
            {(row.conflict_codes || []).map((code) => (
              <WrapItem key={code}>
                <Badge
                  colorScheme="purple"
                  variant="subtle"
                  fontSize="10px"
                  px={1.5}
                  py={0.5}
                  borderRadius="sm"
                >
                  {code}
                </Badge>
              </WrapItem>
            ))}
          </Wrap>
        );

      case 'source':
        return <SourceBadge source={row.source} />;

      case 'status': {
        const color =
          row.status === 'ACTIVE'
            ? 'green'
            : row.status === 'DISABLED'
            ? 'orange'
            : 'red';
        return (
          <Badge colorScheme={color} fontSize="11px" borderRadius="full" px={2}>
            {row.status}
          </Badge>
        );
      }

      case 'actions':
        return (
          <Menu isLazy size="sm">
            <MenuButton
              as={IconButton}
              icon={<EllipsisVerticalIcon className="h-4 w-4" />}
              variant="ghost"
              size="xs"
              aria-label="Actions"
            />
            <MenuList fontSize="xs">
              <MenuItem
                icon={<PencilSquareIcon className="h-4 w-4" />}
                onClick={() => onEditRule(row)}
              >
                Edit Rule
              </MenuItem>
              {row.status === 'ACTIVE' ? (
                <MenuItem
                  icon={<NoSymbolIcon className="h-4 w-4" />}
                  color="orange.600"
                  onClick={() => onSetStatus(row.id, 'DISABLED')}
                >
                  Disable Rule
                </MenuItem>
              ) : (
                <MenuItem
                  icon={<CheckCircleIcon className="h-4 w-4" />}
                  color="green.600"
                  onClick={() => onSetStatus(row.id, 'ACTIVE')}
                >
                  Activate Rule
                </MenuItem>
              )}
              {row.status !== 'REMOVED' && (
                <MenuItem
                  icon={<TrashIcon className="h-4 w-4" />}
                  color="red.600"
                  onClick={() => onSetStatus(row.id, 'REMOVED')}
                >
                  Remove Rule
                </MenuItem>
              )}
            </MenuList>
          </Menu>
        );

      default:
        return null;
    }
  };

  return (
    <Box bg="white" borderRadius="md" border="1px solid" borderColor="gray.200" overflow="hidden">
      {/* Filters Toolbar */}
      <Flex p={3} borderBottom="1px solid" borderColor="gray.100" justify="space-between" align="center" wrap="wrap" gap={3}>
        <HStack spacing={3} wrap="wrap">
          <Input
            size="xs"
            w="200px"
            placeholder="Search rules, codes..."
            value={filters.search || ''}
            onChange={(e) => onFilterChange?.({ ...filters, search: e.target.value })}
          />

          <Select
            size="xs"
            w="130px"
            value={filters.batch || ''}
            onChange={(e) => onFilterChange?.({ ...filters, batch: e.target.value })}
            placeholder="All Batches"
          >
            {scopeBatches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </Select>

          <Select
            size="xs"
            w="130px"
            value={filters.status || ''}
            onChange={(e) => onFilterChange?.({ ...filters, status: e.target.value })}
            placeholder="All Statuses"
          >
            <option value="ACTIVE">Active</option>
            <option value="DISABLED">Disabled</option>
            <option value="REMOVED">Removed</option>
          </Select>
        </HStack>

        {selectedIds.size > 0 && (
          <HStack spacing={2}>
            <Text fontSize="xs" color="gray.600">
              {selectedIds.size} selected
            </Text>
            <Button
              size="xs"
              colorScheme="orange"
              variant="outline"
              onClick={() => onBulkStatus(Array.from(selectedIds), 'DISABLED')}
            >
              Disable
            </Button>
            <Button
              size="xs"
              colorScheme="green"
              variant="outline"
              onClick={() => onBulkStatus(Array.from(selectedIds), 'ACTIVE')}
            >
              Activate
            </Button>
          </HStack>
        )}
      </Flex>

      {/* Virtual Table */}
      <DataTable
        columns={columns}
        rows={rules}
        isLoading={isLoading}
        renderCell={renderCell}
        rowKey="id"
        height="calc(100vh - 24rem)"
        selection={selectedIds}
        onSelectionChange={onSelectionChange}
        emptyMessage="No cross-listing rules found for this cycle"
      />
    </Box>
  );
}
