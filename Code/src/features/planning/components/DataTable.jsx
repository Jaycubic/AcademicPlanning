// src/components/planning/DataTable.jsx
import { useMemo } from 'react'
import { TableVirtuoso } from 'react-virtuoso'
import {
  Box, Flex, Text, Skeleton, Icon, useBreakpointValue,
} from '@chakra-ui/react'
import { ChevronUpIcon, ChevronDownIcon } from '@heroicons/react/24/outline'
import { TOKENS } from '../../../components/planning/tokens'

/**
 * Virtualised data table wrapping TableVirtuoso.
 * Matches skeleton/empty patterns from StudentsTable.jsx.
 *
 * Props: {
 *   columns: [{key, label, width, align, sticky, sortable, mobile}],
 *   rows, isLoading, rowKey,
 *   onRowContextMenu, stickyLeftCount,
 *   rowProps(row), renderCell(row, col),
 *   height,
 *   sort: {field, dir}, onSortChange(field),
 *   selection: Set<pk>, onSelectionChange,
 *   emptyMessage,
 * }
 */
export function DataTable({
  columns = [],
  rows = [],
  isLoading,
  rowKey = 'id',
  onRowContextMenu,
  stickyLeftCount = 0,
  rowProps,
  renderCell,
  height = 'calc(100vh - 22rem)',
  sort,
  onSortChange,
  selection,
  onSelectionChange,
  emptyMessage = 'No data',
  mode,
}) {
  const isMobile = useBreakpointValue({ base: true, md: false })

  // Compute sticky left offsets
  const stickyOffsets = useMemo(() => {
    let acc = 0
    return columns.map((col, i) => {
      const offset = acc
      if (i < stickyLeftCount) acc += col.width ?? 100
      return offset
    })
  }, [columns, stickyLeftCount])

  if (isLoading) {
    return (
      <Box>
        {[...Array(8)].map((_, i) => (
          <Flex key={i} align="center" gap={4} py={3} px={4} borderBottom="1px solid #F1F5F9">
            {columns.slice(0, 5).map((col) => (
              <Skeleton key={col.key} height="14px" width={`${(col.width ?? 100) * 0.7}px`} borderRadius="4px" />
            ))}
          </Flex>
        ))}
      </Box>
    )
  }

  // Mobile card fallback
  if (isMobile) {
    const mobileColumns = columns.filter((c) => c.mobile)
    if (rows.length === 0) {
      return <Text fontSize="sm" color="gray.400" textAlign="center" py={8}>{emptyMessage}</Text>
    }
    return (
      <Box>
        {rows.map((row) => (
          <Box
            key={row[rowKey]}
            bg="white"
            border="1px solid #E2E8F0"
            borderRadius="12px"
            p={3}
            mb={2}
            {...(rowProps?.(row) ?? {})}
          >
            {mobileColumns.map((col) => (
              <Flex key={col.key} justify="space-between" py={1} borderBottom="1px solid #F8FAFC">
                <Text fontSize="xs" color="gray.500">{col.label}</Text>
                <Text fontSize="xs" fontWeight="500">
                  {renderCell ? renderCell(row, col) : (row[col.key] ?? '—')}
                </Text>
              </Flex>
            ))}
          </Box>
        ))}
      </Box>
    )
  }

  if (rows.length === 0) {
    return <Text fontSize="sm" color="gray.400" textAlign="center" py={8}>{emptyMessage}</Text>
  }

  function SortIcon({ colKey }) {
    if (!sort || sort.field !== colKey) return null
    return (
      <Icon
        as={sort.dir === 'ASC' ? ChevronUpIcon : ChevronDownIcon}
        boxSize={3}
        ml={1}
        color="blue.500"
      />
    )
  }

  return (
    <Box
      border="1px solid #E2E8F0"
      borderRadius="16px"
      overflow="hidden"
      bg="white"
    >
      <TableVirtuoso
        style={{ height, width: '100%' }}
        data={rows}
        overscan={200}
        components={{
          Table: ({ style, ...props }) => (
            <table
              {...props}
              style={{
                ...style,
                width: '100%',
                minWidth: '100%',
                borderCollapse: 'collapse',
              }}
            />
          ),
        }}
        fixedHeaderContent={() => (
          <tr style={{ background: '#F8FAFC' }}>
            {columns.map((col, i) => (
              <th
                key={col.key}
                style={{
                  width: col.width,
                  minWidth: col.minWidth ?? col.width ?? 70,
                  maxWidth: col.maxWidth,
                  textAlign: col.align ?? 'left',
                  padding: '8px 12px',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#64748B',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  borderBottom: '1px solid #E2E8F0',
                  position: i < stickyLeftCount ? 'sticky' : undefined,
                  left: i < stickyLeftCount ? stickyOffsets[i] : undefined,
                  background: '#F8FAFC',
                  zIndex: i < stickyLeftCount ? 1 : undefined,
                  cursor: col.sortable ? 'pointer' : 'default',
                  userSelect: 'none',
                  whiteSpace: 'nowrap',
                }}
                onClick={() => col.sortable && onSortChange?.(
                  typeof col.sortable === 'string' ? col.sortable : col.key
                )}
              >
                {col.label}
                {col.sortable && <SortIcon colKey={typeof col.sortable === 'string' ? col.sortable : col.key} />}
              </th>
            ))}
          </tr>
        )}
        itemContent={(index, row) => (
          <>
            {columns.map((col, i) => (
              <td
                key={col.key}
                style={{
                  width: col.width,
                  minWidth: col.minWidth ?? col.width ?? 70,
                  maxWidth: col.maxWidth,
                  textAlign: col.align ?? 'left',
                  padding: '7px 12px',
                  fontSize: '12px',
                  color: '#1E293B',
                  borderBottom: '1px solid #F1F5F9',
                  position: i < stickyLeftCount ? 'sticky' : undefined,
                  left: i < stickyLeftCount ? stickyOffsets[i] : undefined,
                  background: selection?.has(row[rowKey]) ? '#EFF6FF' : 'white',
                  zIndex: i < stickyLeftCount ? 1 : undefined,
                  whiteSpace: col.wrap ? 'normal' : 'nowrap',
                  overflow: col.wrap ? 'visible' : 'hidden',
                  textOverflow: col.wrap ? 'clip' : 'ellipsis',
                  ...(rowProps?.(row)?.style ?? {}),
                }}
                onContextMenu={(e) => onRowContextMenu?.(e, row)}
              >
                {renderCell ? renderCell(row, col) : (row[col.key] ?? '—')}
              </td>
            ))}
          </>
        )}
      />
    </Box>
  )
}
