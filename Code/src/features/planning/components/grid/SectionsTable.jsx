// src/components/planning/grid/SectionsTable.jsx
import { useMemo, useCallback } from 'react'
import { TableVirtuoso } from 'react-virtuoso'
import {
  Box, Flex, Text, Skeleton, Icon, Checkbox, Tooltip, Tag,
  Badge, useBreakpointValue,
} from '@chakra-ui/react'
import { ChevronUpIcon, ChevronDownIcon, LockClosedIcon } from '@heroicons/react/24/outline'
import { SECTION_COLUMNS, CELL_RENDERERS } from './columns'
import { SourceBadge } from '../../../../components/planning/SourceBadge'
import { RowActionsMenu } from './RowActionsMenu'
import { TOKENS } from '../../../../components/planning/tokens'

const DEFAULT_HEIGHT = 'calc(100vh - 24rem)'

/**
 * Virtualised, controlled sections table.
 *
 * Props (frozen — P8 depends on these):
 *   rows, isLoading, sort, onSortChange,
 *   selection: Set<section_pk>, onSelectionChange,
 *   mode: 'ADMIN'|'FACULTY',
 *   visibleColumnKeys?,
 *   columnsOverride?,      // extra columns merged after base SECTION_COLUMNS
 *   cellRenderers?,        // merged with CELL_RENDERERS; signature frozen
 *   rowActions?,           // (row) => [{key,label,icon?,onClick,isDisabled?,tone?}]
 *   onRowClick?,
 *   disabledReason?,       // (row) => string|null
 *   ctx?,                  // opaque object passed to cell renderers
 *   height?,
 */
export function SectionsTable({
  rows = [],
  isLoading,
  sort,
  onSortChange,
  selection,
  onSelectionChange,
  mode = 'ADMIN',
  visibleColumnKeys,
  columnsOverride,
  cellRenderers: externalRenderers,
  rowActions,
  onRowClick,
  onResplit,
  onAddSection,
  onMerge,
  onUnmerge,
  onToggleLock,
  onCancelSection,
  onHardDelete,
  onViewHistory,
  onOpenOffering,
  disabledReason,
  ctx,
  height = DEFAULT_HEIGHT,
  patchRow,
  refetch,
}) {
  // Merge cell renderers: CELL_RENDERERS (P8 registers) + props
  const renderers = useMemo(
    () => ({ ...CELL_RENDERERS, ...externalRenderers }),
    [externalRenderers]
  )

  // Columns: use override if provided, else base, then filter by visibleColumnKeys
  const allColumns = useMemo(() => {
    const base = columnsOverride ?? SECTION_COLUMNS
    if (!visibleColumnKeys) return base
    const keySet = new Set(visibleColumnKeys)
    return base.filter((c) => c.locked || keySet.has(c.key))
  }, [columnsOverride, visibleColumnKeys])

  const isMobile = useBreakpointValue({ base: true, md: false })

  // Sticky offsets
  const stickyOffsets = useMemo(() => {
    let acc = mode === 'ADMIN' && selection ? 36 : 0 // checkbox col
    return allColumns.map((col) => {
      const offset = acc
      if (col.sticky) acc += col.width ?? 100
      return offset
    })
  }, [allColumns, mode, selection])

  const toggleRow = useCallback(
    (pk) => {
      if (!onSelectionChange) return
      const next = new Set(selection ?? [])
      if (next.has(pk)) next.delete(pk)
      else next.add(pk)
      onSelectionChange(next)
    },
    [selection, onSelectionChange]
  )

  // Default cell renderer
  const defaultRender = useCallback(
    (row, col) => {
      const value = row[col.key]
      const disabled = !!disabledReason?.(row)
      const reason = disabledReason?.(row)

      switch (col.key) {
        case 'section_id': {
          if (!value) return <Text color="red.400" fontSize="xs" fontStyle="italic">— no ID —</Text>
          const isLocked = row.locked
          const isMerged = row.is_merged
          return (
            <Flex align="center" gap={1}>
              <Text fontFamily="mono" fontSize="xs"
                textDecoration={row.status === 'CANCELLED' ? 'line-through' : undefined}>
                {value}
              </Text>
              {isLocked && <Icon as={LockClosedIcon} boxSize={3} color="blue.400" />}
              {isMerged && <Badge colorScheme="blue" variant="subtle" fontSize="10px" px={1}>MERGED</Badge>}
            </Flex>
          )
        }
        case 'pf_name': {
          const facultyName = value || row.pf?.name
          if (!facultyName) return <Text color="gray.300" fontSize="xs">—</Text>
          const isTbd = facultyName === 'TBD' || row.pf?.is_tbd
          return (
            <Tag
              size="sm"
              colorScheme={isTbd ? 'red' : 'gray'}
              variant={isTbd ? 'outline' : 'subtle'}
              borderRadius="6px"
              fontSize="xs"
            >
              {facultyName}
            </Tag>
          )
        }
        case 'pf_type':
          return <Text fontSize="xs">{value || row.pf?.type || '—'}</Text>
        case 'pf_credits':
          return <Text fontSize="xs" textAlign="right">{value != null ? value : (row.pf?.credits != null ? row.pf.credits : '—')}</Text>
        case 'sf_name':
          return <Text fontSize="xs">{value || row.sf?.name || '—'}</Text>
        case 'sf_type':
          return <Text fontSize="xs">{value || row.sf?.type || '—'}</Text>
        case 'sf_credits':
          return <Text fontSize="xs" textAlign="right">{value != null ? value : (row.sf?.credits != null ? row.sf.credits : '—')}</Text>
        case 'source':
          return <SourceBadge source={value} />
        case 'capacity':
          return (
            <Text title={`Enrolled: ${row.enrolled ?? '—'}`} fontSize="sm">
              {value ?? '—'}
            </Text>
          )
        case '_actions': {
          if (disabled && reason) {
            return (
              <Tooltip label={reason}>
                <Icon as={LockClosedIcon} boxSize={4} color="gray.300" />
              </Tooltip>
            )
          }
          const customActs = rowActions ? rowActions(row) : []
          return (
            <RowActionsMenu
              row={row}
              canStructEdit={mode === 'ADMIN' && !disabled}
              disabledReason={reason}
              onEdit={onRowClick}
              onResplit={onResplit}
              onAddSection={onAddSection}
              onMerge={onMerge}
              onUnmerge={onUnmerge}
              onToggleLock={onToggleLock}
              onCancelSection={onCancelSection}
              onHardDelete={onHardDelete}
              onViewHistory={onViewHistory}
              onOpenOffering={onOpenOffering}
              customActions={customActs}
            />
          )
        }
        default:
          return (
            <Text fontSize="sm" noOfLines={1} title={value != null ? String(value) : undefined}>
              {value ?? '—'}
            </Text>
          )
      }
    },
    [disabledReason]
  )

  if (isLoading) {
    return (
      <Box border="1px solid #E2E8F0" borderRadius="16px" overflow="hidden">
        {[...Array(10)].map((_, i) => (
          <Flex key={i} align="center" gap={4} py={3} px={4} borderBottom="1px solid #F1F5F9">
            {allColumns.slice(0, 6).map((col) => (
              <Skeleton key={col.key} height="14px" width={`${(col.width ?? 80) * 0.75}px`} borderRadius="4px" />
            ))}
          </Flex>
        ))}
      </Box>
    )
  }

  if (rows.length === 0) {
    return (
      <Box border="1px solid #E2E8F0" borderRadius="16px" bg="white" py={12} textAlign="center">
        <Text fontSize="sm" color="gray.400">No sections found</Text>
      </Box>
    )
  }

  // Mobile read-only card fallback
  if (isMobile && mode === 'FACULTY') {
    const visibleCols = allColumns.filter((c) => c.key !== '_actions')
    return (
      <Box>
        <Box bg="orange.50" border="1px solid" borderColor="orange.200" borderRadius="8px" p={3} mb={3} fontSize="xs" color="orange.700">
          Use a laptop to edit faculty assignments.
        </Box>
        {rows.map((row) => (
          <Box key={row.section_pk} bg="white" border="1px solid #E2E8F0" borderRadius="12px" p={3} mb={2}>
            {visibleCols.slice(0, 6).map((col) => (
              <Flex key={col.key} justify="space-between" py={0.5}>
                <Text fontSize="xs" color="gray.500">{col.label}</Text>
                <Text fontSize="xs">{defaultRender(row, col)}</Text>
              </Flex>
            ))}
          </Box>
        ))}
      </Box>
    )
  }

  const showCheckbox = mode === 'ADMIN' && onSelectionChange

  return (
    <Box border="1px solid #E2E8F0" borderRadius="16px" overflow="hidden" bg="white">
      <TableVirtuoso
        style={{ height, width: '100%' }}
        data={rows}
        overscan={300}
        fixedHeaderContent={() => (
          <tr style={{ background: '#F8FAFC' }}>
            {showCheckbox && (
              <th style={{ width: 36, padding: '10px 8px', borderBottom: '1px solid #E2E8F0', position: 'sticky', left: 0, background: '#F8FAFC', zIndex: 2 }}>
                <Checkbox
                  isChecked={selection?.size === rows.length && rows.length > 0}
                  isIndeterminate={selection?.size > 0 && selection?.size < rows.length}
                  onChange={() => {
                    if (selection?.size === rows.length) onSelectionChange(new Set())
                    else onSelectionChange(new Set(rows.map((r) => r.section_pk)))
                  }}
                  size="sm"
                  colorScheme="blue"
                />
              </th>
            )}
            {allColumns.map((col, i) => {
              const isSortable = col.sortable
              const sortKey = typeof col.sortable === 'string' ? col.sortable : col.key
              const isActive = sort?.field === sortKey
              return (
                <th
                  key={col.key}
                  style={{
                    width: col.width ?? 100,
                    minWidth: col.width ?? 100,
                    textAlign: col.align ?? 'left',
                    padding: '10px 12px',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#64748B',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    borderBottom: '1px solid #E2E8F0',
                    position: col.sticky ? 'sticky' : undefined,
                    left: col.sticky ? stickyOffsets[i] : undefined,
                    background: '#F8FAFC',
                    zIndex: col.sticky ? 1 : undefined,
                    cursor: isSortable ? 'pointer' : 'default',
                    userSelect: 'none',
                    whiteSpace: 'nowrap',
                  }}
                  onClick={() => isSortable && onSortChange?.(sortKey)}
                >
                  {col.label}
                  {isSortable && isActive && (
                    <Icon
                      as={sort.dir === 'ASC' ? ChevronUpIcon : ChevronDownIcon}
                      boxSize={3}
                      ml={1}
                      color="blue.500"
                    />
                  )}
                </th>
              )
            })}
          </tr>
        )}
        itemContent={(index, row) => {
          const pk = row.section_pk
          const isSelected = selection?.has(pk)
          const isDisabled = !!disabledReason?.(row)
          const isCancelled = row.status === 'CANCELLED'

          return (
            <>
              {showCheckbox && (
                <td
                  style={{
                    width: 36,
                    padding: '8px',
                    borderBottom: '1px solid #F1F5F9',
                    position: 'sticky',
                    left: 0,
                    background: isSelected ? '#EFF6FF' : 'white',
                    zIndex: 1,
                    opacity: isCancelled ? 0.5 : 1,
                  }}
                >
                  <Checkbox
                    isChecked={isSelected}
                    onChange={() => toggleRow(pk)}
                    size="sm"
                    colorScheme="blue"
                  />
                </td>
              )}
              {allColumns.map((col, i) => {
                const value = row[col.key]
                const RendererComponent = renderers[col.key]

                return (
                  <td
                    key={col.key}
                    style={{
                      width: col.width ?? 100,
                      minWidth: col.width ?? 100,
                      textAlign: col.align ?? 'left',
                      padding: '8px 12px',
                      fontSize: '13px',
                      color: '#1E293B',
                      borderBottom: '1px solid #F1F5F9',
                      position: col.sticky ? 'sticky' : undefined,
                      left: col.sticky ? stickyOffsets[i] : undefined,
                      background: isSelected ? '#EFF6FF' : (isCancelled ? '#FAFAFA' : 'white'),
                      zIndex: col.sticky ? 1 : undefined,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      opacity: isCancelled ? 0.5 : 1,
                      cursor: onRowClick ? 'pointer' : 'default',
                    }}
                    onDoubleClick={() => onRowClick?.(row)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      // rowActions handled by parent
                    }}
                  >
                    {RendererComponent ? (
                      <RendererComponent
                        row={row}
                        column={col}
                        value={value}
                        disabled={isDisabled}
                        disabledReason={disabledReason?.(row)}
                        patchRow={patchRow}
                        refetch={refetch}
                        ctx={ctx}
                      />
                    ) : (
                      defaultRender(row, col)
                    )}
                  </td>
                )
              })}
            </>
          )
        }}
      />
    </Box>
  )
}
