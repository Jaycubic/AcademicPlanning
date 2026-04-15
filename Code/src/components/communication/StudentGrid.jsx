// components/communication/StudentGrid.jsx
// Enterprise operations console.
// - No inline action column (removed) — use right-click context menu instead
// - Right-click row → context menu (View Profile | Send Comm | History | Copy ID | Column Settings)
// - Column visibility system with ColumnSettingsModal + localStorage persistence
// - Sticky header, sticky first 3 cols, zebra rows, priority left-borders, CSV export
import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  Box, Flex, HStack, Text, Badge, Button, Icon, IconButton,
  Input, InputGroup, InputLeftElement, Tooltip, useDisclosure,
} from '@chakra-ui/react';
import {
  useReactTable, getCoreRowModel, getPaginationRowModel,
  getSortedRowModel, flexRender, createColumnHelper,
} from '@tanstack/react-table';
import {
  MagnifyingGlassIcon, ArrowDownTrayIcon, ArrowPathIcon,
  ChevronLeftIcon, ChevronRightIcon, Cog8ToothIcon,
} from '@heroicons/react/24/outline';
import CommStatusBadge from './CommStatusBadge';
import ColumnSettingsModal, { loadSavedVisibility } from './ColumnSettingsModal';

// ── Row priority left border ──────────────────────────────────────────────────
function rowBorderColor(row) {
  const hasSF = !!row.shortfall_comment;
  const total = row.comm_total || 0;
  if (hasSF && total === 0) return '#DC2626'; // red — unreached, needs intervention
  if (hasSF)               return '#D97706'; // amber — shortfall, contacted
  if (total > 0)           return '#2563EB'; // blue — contacted, no issue
  return 'transparent';
}

// ── Shortfall inline cell ─────────────────────────────────────────────────────
function ShortfallCell({ value }) {
  const [exp, setExp] = React.useState(false);
  if (!value) return <Text fontSize="11px" color="#D1D5DB">—</Text>;
  const short = value.length > 55 ? value.slice(0, 55) + '…' : value;
  return (
    <Tooltip label={exp ? 'Collapse' : value} hasArrow placement="left" fontSize="xs">
      <Text fontSize="11px" color="#C2410C" cursor="pointer"
        onClick={e => { e.stopPropagation(); setExp(p => !p); }}
        whiteSpace={exp ? 'pre-wrap' : 'nowrap'}
        maxW={exp ? '220px' : '180px'}
        overflow={exp ? 'visible' : 'hidden'} textOverflow="ellipsis"
        _hover={{ color: '#9A3412' }}>
        {exp ? value : short}
      </Text>
    </Tooltip>
  );
}

// ── CSV export ────────────────────────────────────────────────────────────────
function exportCSV(rows) {
  const headers = ['Batch','Student ID','Student Name','CGPA','Total Credits','Major','Minor','Shortfall','Emails Sent'];
  const data = rows.map(r => [
    r.batch, r.student_id, r.student_name, r.cgpa, r.total_earned_credits,
    r.major, r.minor, (r.shortfall_comment || '').replace(/,/g, ';'), r.comm_total || 0,
  ]);
  const csv = [headers, ...data].map(row => row.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `comm-dashboard-${Date.now()}.csv`;
  link.click();
}

// ── Right-click context menu ──────────────────────────────────────────────────
function ContextMenu({ x, y, row, onClose, onEmail, onViewProfile, onViewHistory }) {
  const ref = useRef(null);

  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('contextmenu', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('contextmenu', handler);
    };
  }, [onClose]);

  const items = [
    { label: 'View Full Profile',         action: () => { onClose(); onViewProfile(row, 0); }, bold: true },
    { label: 'Send Communication',         action: () => { onClose(); onEmail(row); } },
    { label: 'View Communication History', action: () => { onClose(); onViewHistory(row); } },
    'divider',
    {
      label: 'Copy Student ID',
      action: () => {
        navigator.clipboard.writeText(String(row.student_id)).catch(() => {});
        onClose();
      },
    },
  ];

  return (
    <Box
      ref={ref}
      position="fixed"
      left={`${x}px`}
      top={`${y}px`}
      bg="white"
      border="1px solid #E2E8F0"
      borderRadius="8px"
      boxShadow="0 4px 20px rgba(0,0,0,0.12)"
      zIndex={9999}
      minW="220px"
      py={1}
      overflow="hidden"
    >
      {/* Student name header */}
      <Box px={3} py="6px" borderBottom="1px solid #F1F5F9" mb={1}>
        <Text fontSize="11px" fontWeight={700} color="#374151" isTruncated>{row.student_name}</Text>
        <Text fontSize="10px" color="#9CA3AF" fontFamily="mono">{row.student_id}</Text>
      </Box>

      {items.map((item, i) =>
        item === 'divider' ? (
          <Box key={i} h="1px" bg="#F1F5F9" my={1} />
        ) : (
          <Box
            key={item.label}
            as="button"
            w="full"
            textAlign="left"
            px={3}
            py="7px"
            fontSize="13px"
            fontWeight={item.bold ? 600 : 400}
            color={item.bold ? '#1D4ED8' : '#374151'}
            bg="transparent"
            _hover={{ bg: '#F0F9FF', color: item.bold ? '#1D4ED8' : '#111827' }}
            onClick={item.action}
            display="block"
          >
            {item.label}
          </Box>
        )
      )}
    </Box>
  );
}

// ── Sticky left offsets for first 3 columns (must match sizes below) ──────────
const STICKY_LEFT = [0, 94, 204]; // batch=90+border, student_id=110, name=160

// ═════════════════════════════════════════════════════════════════════════════
export default function StudentGrid({
  rows = [],
  onEmail,
  onViewProfile,
  onViewHistory,
  isLoading,
  onRefresh,
}) {
  const columnSettingsModal = useDisclosure();
  const [globalSearch,     setGlobalSearch]     = useState('');
  const [selectedRowId,    setSelectedRowId]    = useState(null);
  const [sorting,          setSorting]          = useState([]);
  const [columnVisibility, setColumnVisibility] = useState(loadSavedVisibility);
  const [ctxMenu, setCtxMenu] = useState({ visible: false, x: 0, y: 0, row: null });

  const columnHelper = createColumnHelper();

  const columns = useMemo(() => [
    columnHelper.accessor('batch', {
      id: 'batch', header: 'Batch', size: 90, enableHiding: false,
      cell: i => <Badge colorScheme="purple" variant="subtle" fontSize="10px" borderRadius="4px" px="6px">{i.getValue()}</Badge>,
    }),
    columnHelper.accessor('student_id', {
      id: 'student_id', header: 'Student ID', size: 110, enableHiding: false,
      cell: i => <Text fontSize="11px" fontWeight={600} color="#374151" fontFamily="mono">{i.getValue()}</Text>,
    }),
    columnHelper.accessor('student_name', {
      id: 'student_name', header: 'Student Name', size: 160, enableHiding: false,
      cell: i => <Text fontSize="12px" fontWeight={700} color="#111827">{i.getValue()}</Text>,
    }),
    columnHelper.accessor('cgpa', {
      id: 'cgpa', header: 'CGPA', size: 64,
      cell: i => {
        const v = parseFloat(i.getValue());
        const c = isNaN(v) ? '#9CA3AF' : v < 5 ? '#DC2626' : v < 6.5 ? '#D97706' : '#16A34A';
        return <Text fontSize="12px" fontWeight={700} color={c} textAlign="center">{i.getValue() || '—'}</Text>;
      },
    }),
    columnHelper.accessor('total_earned_credits', {
      id: 'total_earned_credits', header: 'Credits', size: 68,
      cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('foundation_core', {
      id: 'foundation_core', header: 'Fn. Core', size: 72,
      cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('experiential_learning', {
      id: 'experiential_learning', header: 'Exp. Learn', size: 80,
      cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('uok_fine',   { id: 'uok_fine',   header: 'UoK Fine',   size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_global', { id: 'uok_global', header: 'UoK Global', size: 78, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_human',  { id: 'uok_human',  header: 'UoK Hum',   size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_phys',   { id: 'uok_phys',   header: 'UoK Phys',  size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_social', { id: 'uok_social', header: 'UoK Soc',   size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('sports', { id: 'sports', header: 'Sports', size: 62, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('major', {
      id: 'major', header: 'Major', size: 140,
      cell: i => <Text fontSize="11px" isTruncated maxW="130px" title={i.getValue()} color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('major_earned_credits', { id: 'major_earned_credits', header: 'Maj. Cred', size: 80, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() ?? '—'}</Text> }),
    columnHelper.accessor('major_core_count',      { id: 'major_core_count',    header: 'Maj. Core', size: 78, cell: i => <Text fontSize="11px" textAlign="center" fontFamily="mono" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('minor', {
      id: 'minor', header: 'Minor', size: 140,
      cell: i => <Text fontSize="11px" isTruncated maxW="130px" title={i.getValue()} color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('minor_earned_credits', { id: 'minor_earned_credits', header: 'Min. Cred', size: 80, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() ?? '—'}</Text> }),
    columnHelper.accessor('minor_core_count',      { id: 'minor_core_count',    header: 'Min. Core', size: 78, cell: i => <Text fontSize="11px" textAlign="center" fontFamily="mono" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('shortfall_comment', {
      id: 'shortfall_comment', header: 'Shortfall', size: 200,
      cell: i => <ShortfallCell value={i.getValue()} />,
    }),
    columnHelper.display({
      id: 'comm_status', header: 'Comm. Status', size: 130,
      cell: i => <CommStatusBadge history={i.row.original.comm_history} />,
    }),
  ], []);

  // Global search
  const filtered = useMemo(() => {
    if (!globalSearch.trim()) return rows;
    const q = globalSearch.toLowerCase();
    return rows.filter(r =>
      String(r.student_id).toLowerCase().includes(q) ||
      (r.student_name || '').toLowerCase().includes(q) ||
      (r.batch || '').toLowerCase().includes(q) ||
      (r.major || '').toLowerCase().includes(q)
    );
  }, [rows, globalSearch]);

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    initialState: { pagination: { pageSize: 30 } },
  });

  // Right-click handler
  const handleContextMenu = useCallback((e, row) => {
    e.preventDefault();
    // Keep menu inside viewport
    const menuW = 230, menuH = 200;
    const x = Math.min(e.clientX, window.innerWidth  - menuW - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
    setCtxMenu({ visible: true, x, y, row: row.original });
  }, []);

  const closeCtxMenu = useCallback(() => setCtxMenu(p => ({ ...p, visible: false })), []);

  // Determine visible cols — first 3 are always sticky
  const visibleHeaders = table.getHeaderGroups()[0]?.headers ?? [];

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="8px" overflow="hidden">

      {/* ── Operations toolbar ─────────────────────────────────────────────── */}
      <Flex px={4} py="10px" align="center" gap={2} flexWrap="wrap"
        borderBottom="1px solid #E2E8F0" bg="#FAFAFA">
        <InputGroup size="sm" maxW="240px">
          <InputLeftElement>
            <Icon as={MagnifyingGlassIcon} boxSize={4} color="#9CA3AF" />
          </InputLeftElement>
          <Input
            borderRadius="6px" placeholder="Search ID, name, major…"
            value={globalSearch} onChange={e => setGlobalSearch(e.target.value)}
            bg="white" fontSize="13px" border="1px solid #CBD5E1"
            _focus={{ borderColor: '#3B82F6', boxShadow: '0 0 0 2px #BFDBFE' }}
          />
        </InputGroup>

        <Text fontSize="12px" color="#9CA3AF">
          {filtered.length} student{filtered.length !== 1 ? 's' : ''}
        </Text>

        <Box flex={1} />

        <Tooltip label="Export current view as CSV" hasArrow>
          <Button size="sm" leftIcon={<Icon as={ArrowDownTrayIcon} boxSize={4} />}
            variant="outline" borderRadius="6px" fontSize="12px" borderColor="#CBD5E1"
            onClick={() => exportCSV(filtered)}>
            Export CSV
          </Button>
        </Tooltip>

        <Tooltip label="Column settings" hasArrow>
          <IconButton
            icon={<Icon as={Cog8ToothIcon} boxSize={4} />}
            size="sm" variant="outline" borderRadius="6px" borderColor="#CBD5E1"
            onClick={columnSettingsModal.onOpen} aria-label="Column settings"
          />
        </Tooltip>

        <Tooltip label="Refresh data" hasArrow>
          <IconButton
            icon={<Icon as={ArrowPathIcon} boxSize={4} />}
            size="sm" variant="outline" borderRadius="6px" borderColor="#CBD5E1"
            onClick={onRefresh} aria-label="Refresh"
          />
        </Tooltip>
      </Flex>

      {/* ── Table ─────────────────────────────────────────────────────────── */}
      <Box
        overflowX="auto" overflowY="auto" maxH="calc(100vh - 260px)"
        css={{
          '&::-webkit-scrollbar': { height: '6px', width: '5px' },
          '&::-webkit-scrollbar-thumb': { background: '#CBD5E1', borderRadius: '4px' },
          '&::-webkit-scrollbar-track': { background: '#F1F5F9' },
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
          <thead>
            {table.getHeaderGroups().map(hg => (
              <tr key={hg.id}>
                {hg.headers.map((header, ci) => {
                  const isSticky = ci < 3;
                  return (
                    <th key={header.id}
                      onClick={header.column.getToggleSortingHandler()}
                      style={{
                        padding: '9px 10px',
                        textAlign: ci > 2 ? 'center' : 'left',
                        fontSize: '10px', fontWeight: 700,
                        color: '#64748B', textTransform: 'uppercase',
                        letterSpacing: '0.05em', whiteSpace: 'nowrap',
                        cursor: 'pointer', userSelect: 'none',
                        background: '#F1F5F9',
                        borderBottom: '2px solid #CBD5E1',
                        position: 'sticky', top: 0,
                        left: isSticky ? `${STICKY_LEFT[ci]}px` : undefined,
                        zIndex: isSticky ? 6 : 5,
                        minWidth: header.column.columnDef.size,
                      }}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {header.column.getIsSorted() === 'asc' ? ' ↑'
                        : header.column.getIsSorted() === 'desc' ? ' ↓' : ''}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length}
                  style={{ textAlign: 'center', padding: '40px', color: '#9CA3AF', fontSize: '13px' }}>
                  No students match the current filters.{' '}
                  <span style={{ color: '#3B82F6', cursor: 'pointer' }}
                    onClick={() => setGlobalSearch('')}>
                    Clear search
                  </span>
                </td>
              </tr>
            ) : table.getRowModel().rows.map((row, idx) => {
              const isSelected = selectedRowId === row.id;
              const zebraBg    = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
              const rowBg      = isSelected ? '#EFF6FF' : zebraBg;
              const border     = rowBorderColor(row.original);

              return (
                <tr key={row.id}
                  onClick={() => setSelectedRowId(isSelected ? null : row.id)}
                  onContextMenu={e => handleContextMenu(e, row)}
                  style={{
                    background: rowBg,
                    borderBottom: '1px solid #F1F5F9',
                    borderLeft: `4px solid ${border}`,
                    cursor: 'context-menu',
                    transition: 'background 0.08s',
                  }}
                  onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = '#F0F9FF'; }}
                  onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = rowBg; }}
                >
                  {row.getVisibleCells().map((cell, ci) => {
                    const isSticky = ci < 3;
                    return (
                      <td key={cell.id}
                        style={{
                          padding: '8px 10px',
                          verticalAlign: 'middle',
                          position: isSticky ? 'sticky' : undefined,
                          left: isSticky ? `${STICKY_LEFT[ci] + 4}px` : undefined,
                          zIndex: isSticky ? 2 : undefined,
                          background: rowBg,
                        }}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Box>

      {/* ── Pagination ─────────────────────────────────────────────────────── */}
      <Flex justify="space-between" align="center" px={4} py="8px"
        borderTop="1px solid #E2E8F0" bg="#FAFAFA">
        <HStack spacing={4}>
          <Text fontSize="12px" color="#6B7280">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount() || 1}
            {' · '}<strong>{filtered.length}</strong> students
          </Text>
          {/* Legend */}
          <HStack spacing={3} display={{ base: 'none', lg: 'flex' }}>
            {[['#DC2626','Unreached shortfall'],['#D97706','Shortfall, contacted'],['#2563EB','Contacted']].map(([c,l]) => (
              <HStack key={l} spacing={1}>
                <Box w="8px" h="8px" borderRadius="2px" bg={c} />
                <Text fontSize="10px" color="#9CA3AF">{l}</Text>
              </HStack>
            ))}
          </HStack>
        </HStack>
        <HStack spacing={1}>
          <Text fontSize="11px" color="#9CA3AF">
            Right-click any row for actions
          </Text>
          <Box w="1px" h="14px" bg="#E2E8F0" mx={1} />
          <IconButton icon={<Icon as={ChevronLeftIcon} boxSize={4} />}
            size="xs" variant="outline" borderRadius="5px"
            onClick={() => table.previousPage()} isDisabled={!table.getCanPreviousPage()}
            aria-label="Previous page" />
          <Text fontSize="12px" color="#374151" px={1}>
            {table.getState().pagination.pageIndex + 1}
          </Text>
          <IconButton icon={<Icon as={ChevronRightIcon} boxSize={4} />}
            size="xs" variant="outline" borderRadius="5px"
            onClick={() => table.nextPage()} isDisabled={!table.getCanNextPage()}
            aria-label="Next page" />
        </HStack>
      </Flex>

      {/* ── Column settings modal ───────────────────────────────────────────── */}
      <ColumnSettingsModal
        isOpen={columnSettingsModal.isOpen}
        onClose={columnSettingsModal.onClose}
        visibility={columnVisibility}
        onApply={setColumnVisibility}
      />

      {/* ── Right-click context menu ────────────────────────────────────────── */}
      {ctxMenu.visible && ctxMenu.row && (
        <ContextMenu
          x={ctxMenu.x} y={ctxMenu.y} row={ctxMenu.row}
          onClose={closeCtxMenu}
          onEmail={onEmail}
          onViewProfile={(row, tab) => onViewProfile(row, tab)}
          onViewHistory={(row) => onViewHistory(row)}
        />
      )}
    </Box>
  );
}
