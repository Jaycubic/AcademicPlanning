// components/communication/StudentGrid.jsx
// Enterprise operations console.
// v3: Portal-based context menu (escapes overflow clipping), flexible shortfall column,
//     center-aligned shortfall text, column visibility system.
import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Box, Flex, HStack, Text, Badge, Icon, IconButton,
  Input, InputGroup, InputLeftElement, Tooltip, useDisclosure,
  Button,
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
  if (hasSF && total === 0) return '#DC2626';
  if (hasSF)               return '#D97706';
  if (total > 0)           return '#2563EB';
  return 'transparent';
}

// ── Shortfall cell — center-aligned, auto-expands with column ────────────────
function ShortfallCell({ value }) {
  const [exp, setExp] = React.useState(false);
  if (!value) return <Text fontSize="11px" color="#D1D5DB" textAlign="center">—</Text>;

  const short = value.length > 70 ? value.slice(0, 70) + '…' : value;
  return (
    <Tooltip label={exp ? 'Click to collapse' : value} hasArrow placement="left" fontSize="xs" maxW="360px">
      <Text
        fontSize="11px"
        color="#C2410C"
        cursor="pointer"
        onClick={e => { e.stopPropagation(); setExp(p => !p); }}
        whiteSpace={exp ? 'pre-wrap' : 'normal'}
        wordBreak="break-word"
        textAlign="center"
        lineHeight={1.5}
        _hover={{ color: '#9A3412' }}
      >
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

// ── Right-click context menu — rendered via portal at document.body ───────────
// This guarantees it's never clipped by any overflow or transform ancestor.
function ContextMenu({ x, y, row, onClose, onEmail, onViewProfile, onViewHistory }) {
  const ref = useRef(null);

  useEffect(() => {
    // Only mousedown closes the menu — not contextmenu (prevents race condition on re-right-click)
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    // Slight delay so the opening click itself doesn't immediately close
    const tid = setTimeout(() => document.addEventListener('mousedown', handler), 50);
    return () => {
      clearTimeout(tid);
      document.removeEventListener('mousedown', handler);
    };
  }, [onClose]);

  const menuItems = [
    { label: 'View Full Profile',         bold: true,  dividerBefore: false,
      action: () => { onClose(); onViewProfile(row, 0); } },
    { label: 'Send Communication',        bold: false,
      action: () => { onClose(); onEmail(row); } },
    { label: 'View Communication History',bold: false,
      action: () => { onClose(); onViewHistory(row); } },
    { divider: true },
    { label: 'Copy Student ID',           bold: false,
      action: () => { navigator.clipboard.writeText(String(row.student_id)).catch(() => {}); onClose(); } },
  ];

  const menu = (
    <Box
      ref={ref}
      position="fixed"
      left={`${x}px`}
      top={`${y}px`}
      bg="white"
      border="1px solid #E2E8F0"
      borderRadius="8px"
      boxShadow="0 8px 32px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.08)"
      zIndex={99999}
      minW="220px"
      py={1}
      overflow="hidden"
    >
      {/* Row identity header */}
      <Box px={3} py="7px" borderBottom="1px solid #F1F5F9" mb={1} bg="#F8FAFC">
        <Text fontSize="12px" fontWeight={700} color="#111827" isTruncated>{row.student_name}</Text>
        <HStack spacing={2} mt="2px">
          <Text fontSize="10px" color="#9CA3AF" fontFamily="mono">{row.student_id}</Text>
          <Badge colorScheme="purple" variant="subtle" fontSize="9px" borderRadius="3px">{row.batch}</Badge>
        </HStack>
      </Box>

      {menuItems.map((item, i) =>
        item.divider ? (
          <Box key={i} h="1px" bg="#F1F5F9" my={1} />
        ) : (
          <Box
            key={item.label}
            as="button"
            w="full"
            textAlign="left"
            px={3}
            py="8px"
            fontSize="13px"
            fontWeight={item.bold ? 600 : 400}
            color={item.bold ? '#1D4ED8' : '#374151'}
            bg="transparent"
            transition="background 0.1s"
            _hover={{ bg: '#F0F9FF' }}
            onClick={item.action}
            display="block"
          >
            {item.label}
          </Box>
        )
      )}
    </Box>
  );

  return createPortal(menu, document.body);
}

// ── Sticky left offsets (must match column sizes: batch=90+4px border, id=110, name=160) ─
const STICKY_LEFT = [0, 94, 208];

// ═════════════════════════════════════════════════════════════════════════════
export default function StudentGrid({
  rows = [], onEmail, onViewProfile, onViewHistory,
  isLoading, onRefresh,
}) {
  const colModal = useDisclosure();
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
      cell: i => <Text fontSize="11px" fontWeight={600} color="#374151" fontFamily="mono" whiteSpace="nowrap">{i.getValue()}</Text>,
    }),
    columnHelper.accessor('student_name', {
      id: 'student_name', header: 'Student Name', size: 160, enableHiding: false,
      cell: i => <Text fontSize="12px" fontWeight={700} color="#111827" whiteSpace="nowrap">{i.getValue()}</Text>,
    }),
    columnHelper.accessor('cgpa', {
      id: 'cgpa', header: 'CGPA', size: 64,
      cell: i => {
        const v = parseFloat(i.getValue());
        const c = isNaN(v) ? '#9CA3AF' : v < 5 ? '#DC2626' : v < 6.5 ? '#D97706' : '#16A34A';
        return <Text fontSize="12px" fontWeight={700} color={c} textAlign="center" whiteSpace="nowrap">{i.getValue() || '—'}</Text>;
      },
    }),
    columnHelper.accessor('total_earned_credits', {
      id: 'total_earned_credits', header: 'Credits', size: 68,
      cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('foundation_core',       { id: 'foundation_core',       header: 'Fn. Core',   size: 72, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('experiential_learning', { id: 'experiential_learning', header: 'Exp. Learn', size: 80, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_fine',   { id: 'uok_fine',   header: 'UoK Fine',   size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_global', { id: 'uok_global', header: 'UoK Global', size: 78, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_human',  { id: 'uok_human',  header: 'UoK Hum',    size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_phys',   { id: 'uok_phys',   header: 'UoK Phys',   size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_social', { id: 'uok_social', header: 'UoK Soc',    size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('sports',     { id: 'sports',     header: 'Sports',      size: 62, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563" whiteSpace="nowrap">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('major', {
      id: 'major', header: 'Major', size: 140,
      cell: i => <Text fontSize="11px" color="#4B5563" whiteSpace="nowrap" title={i.getValue()}>{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('major_earned_credits', { id: 'major_earned_credits', header: 'Maj. Cred', size: 80, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() ?? '—'}</Text> }),
    columnHelper.accessor('major_core_count',      { id: 'major_core_count',    header: 'Maj. Core', size: 78, cell: i => <Text fontSize="11px" textAlign="center" fontFamily="mono" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('minor', {
      id: 'minor', header: 'Minor', size: 140,
      cell: i => <Text fontSize="11px" color="#4B5563" whiteSpace="nowrap" title={i.getValue()}>{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('minor_earned_credits', { id: 'minor_earned_credits', header: 'Min. Cred', size: 80, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() ?? '—'}</Text> }),
    columnHelper.accessor('minor_core_count',      { id: 'minor_core_count',    header: 'Min. Core', size: 78, cell: i => <Text fontSize="11px" textAlign="center" fontFamily="mono" color="#4B5563">{i.getValue() || '—'}</Text> }),
    // FLEXIBLE column — absorbs remaining horizontal space
    columnHelper.accessor('shortfall_comment', {
      id: 'shortfall_comment', header: 'Shortfall', size: 180, // minWidth only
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
    data: filtered, columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    initialState: { pagination: { pageSize: 30 } },
  });

  // Right-click: store mouse position and target row; stopPropagation prevents
  // the event reaching document before the menu mounts
  const handleContextMenu = useCallback((e, row) => {
    e.preventDefault();
    e.stopPropagation();
    const menuW = 230, menuH = 220;
    const x = Math.min(e.clientX + 2, window.innerWidth  - menuW - 8);
    const y = Math.min(e.clientY + 2, window.innerHeight - menuH - 8);
    setCtxMenu({ visible: true, x, y, row: row.original });
  }, []);

  const closeCtxMenu = useCallback(() => setCtxMenu(p => ({ ...p, visible: false })), []);

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="8px" overflow="hidden">

      {/* ── Toolbar ────────────────────────────────────────────────────────── */}
      <Flex px={4} py="10px" align="center" gap={2} flexWrap="wrap"
        borderBottom="1px solid #E2E8F0" bg="#FAFAFA">
        <InputGroup size="sm" maxW="240px">
          <InputLeftElement>
            <Icon as={MagnifyingGlassIcon} boxSize={4} color="#9CA3AF" />
          </InputLeftElement>
          <Input borderRadius="6px" placeholder="Search ID, name, major…"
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
        <Tooltip label="Personalise columns" hasArrow>
          <IconButton icon={<Icon as={Cog8ToothIcon} boxSize={4} />}
            size="sm" variant="outline" borderRadius="6px" borderColor="#CBD5E1"
            onClick={colModal.onOpen} aria-label="Column settings" />
        </Tooltip>
        <Tooltip label="Refresh data" hasArrow>
          <IconButton icon={<Icon as={ArrowPathIcon} boxSize={4} />}
            size="sm" variant="outline" borderRadius="6px" borderColor="#CBD5E1"
            onClick={onRefresh} aria-label="Refresh" />
        </Tooltip>
      </Flex>

      {/* ── Table ─────────────────────────────────────────────────────────── */}
      <Box overflowX="auto" overflowY="auto" maxH="calc(100vh - 260px)"
        css={{
          '&::-webkit-scrollbar': { height: '6px', width: '5px' },
          '&::-webkit-scrollbar-thumb': { background: '#CBD5E1', borderRadius: '4px' },
          '&::-webkit-scrollbar-track': { background: '#F1F5F9' },
        }}
      >
        {/* tableLayout:auto + width:100% lets the browser distribute remaining space */}
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
          <thead>
            {table.getHeaderGroups().map(hg => (
              <tr key={hg.id}>
                {hg.headers.map((header, ci) => {
                  const isSticky  = ci < 3;
                  const isFlexCol = header.id === 'shortfall_comment';
                  return (
                    <th key={header.id}
                      onClick={header.column.getToggleSortingHandler()}
                      style={{
                        padding: '9px 10px',
                        textAlign: (ci > 2 || isFlexCol) ? 'center' : 'left',
                        fontSize: '10px', fontWeight: 700,
                        color: '#64748B', textTransform: 'uppercase',
                        letterSpacing: '0.05em', whiteSpace: 'nowrap',
                        cursor: 'pointer', userSelect: 'none',
                        background: '#F1F5F9',
                        borderBottom: '2px solid #CBD5E1',
                        position: 'sticky', top: 0,
                        left: isSticky ? `${STICKY_LEFT[ci]}px` : undefined,
                        zIndex: isSticky ? 6 : 5,
                        // Flexible column absorbs leftover space
                        width: isFlexCol ? '100%' : undefined,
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
                  style={{ textAlign: 'center', padding: '48px', color: '#9CA3AF', fontSize: '13px' }}>
                  No students match the current filters.{' '}
                  {globalSearch && (
                    <span style={{ color: '#3B82F6', cursor: 'pointer' }}
                      onClick={() => setGlobalSearch('')}>Clear search</span>
                  )}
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
                    const isSticky  = ci < 3;
                    const isFlexCol = cell.column.id === 'shortfall_comment';
                    return (
                      <td key={cell.id}
                        style={{
                          padding: '8px 10px',
                          verticalAlign: 'middle',
                          position: isSticky ? 'sticky' : undefined,
                          left: isSticky ? `${STICKY_LEFT[ci] + 4}px` : undefined,
                          zIndex: isSticky ? 2 : undefined,
                          background: rowBg,
                          // Allow flex col to use all available space
                          width: isFlexCol ? '100%' : undefined,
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
          <HStack spacing={3} display={{ base: 'none', xl: 'flex' }}>
            {[['#DC2626','Unreached shortfall'],['#D97706','Shortfall, contacted'],['#2563EB','Contacted']].map(([c,l]) => (
              <HStack key={l} spacing={1}>
                <Box w="8px" h="8px" borderRadius="2px" bg={c} />
                <Text fontSize="10px" color="#9CA3AF">{l}</Text>
              </HStack>
            ))}
          </HStack>
        </HStack>
        <HStack spacing={1}>
          <Text fontSize="11px" color="#9CA3AF" mr={2}>Right-click row for actions</Text>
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

      {/* Column settings modal */}
      <ColumnSettingsModal
        isOpen={colModal.isOpen}
        onClose={colModal.onClose}
        visibility={columnVisibility}
        onApply={setColumnVisibility}
      />

      {/* Portal context menu — renders at document.body, never clipped */}
      {ctxMenu.visible && ctxMenu.row && (
        <ContextMenu
          x={ctxMenu.x} y={ctxMenu.y} row={ctxMenu.row}
          onClose={closeCtxMenu}
          onEmail={onEmail}
          onViewProfile={onViewProfile}
          onViewHistory={onViewHistory}
        />
      )}
    </Box>
  );
}
