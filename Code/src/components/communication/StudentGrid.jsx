// components/communication/StudentGrid.jsx
// Enterprise operations console table.
// Features: sticky header, sticky first 3 cols, zebra rows,
//           row priority left-borders, operations toolbar.
import React, { useState, useMemo, useCallback } from 'react';
import {
  Box, Flex, HStack, Text, Badge, Button, Icon, IconButton,
  Input, InputGroup, InputLeftElement, Select, Tooltip,
  Menu, MenuButton, MenuList, MenuItem, Spinner,
} from '@chakra-ui/react';
import {
  useReactTable, getCoreRowModel, getPaginationRowModel,
  getSortedRowModel, getFilteredRowModel, flexRender, createColumnHelper,
} from '@tanstack/react-table';
import {
  MagnifyingGlassIcon, EnvelopeIcon, ArrowDownTrayIcon,
  ArrowPathIcon, FunnelIcon, ChevronLeftIcon, ChevronRightIcon,
  ChevronUpDownIcon,
} from '@heroicons/react/24/outline';
import CommStatusBadge from './CommStatusBadge';

const COL = { textSecondary: '#6B7280', border: '#E2E8F0', headBg: '#F1F5F9' };

// ── Row left-border priority ──────────────────────────────────────────────────
function rowPriority(row) {
  const hasSF  = !!row.shortfall_comment;
  const total  = row.comm_total || 0;
  if (hasSF && total === 0) return '#DC2626';  // red — shortfall, never reached
  if (hasSF)                return '#D97706';  // amber — shortfall, contacted
  if (total > 0)            return '#2563EB';  // blue — contacted, clean
  return 'transparent';
}

// ── Shortfall preview cell ────────────────────────────────────────────────────
function ShortfallCell({ value }) {
  const [exp, setExp] = useState(false);
  if (!value) return <Text fontSize="11px" color="#D1D5DB">—</Text>;
  const short = value.length > 55 ? value.slice(0, 55) + '…' : value;
  return (
    <Tooltip label={exp ? 'Collapse' : value} hasArrow placement="left" fontSize="xs">
      <Text
        fontSize="11px"
        color="#C2410C"
        cursor="pointer"
        onClick={() => setExp(p => !p)}
        whiteSpace={exp ? 'pre-wrap' : 'nowrap'}
        maxW={exp ? '240px' : '180px'}
        overflow={exp ? 'visible' : 'hidden'}
        textOverflow="ellipsis"
        _hover={{ color: '#9A3412' }}
      >
        {exp ? value : short}
      </Text>
    </Tooltip>
  );
}

// ── Export to CSV ─────────────────────────────────────────────────────────────
function exportCSV(rows) {
  const headers = [
    'Batch','Student ID','Student Name','CGPA','Total Credits',
    'Major','Minor','Foundation Core','Sports','Shortfall','Emails Sent',
  ];
  const data = rows.map(r => [
    r.batch, r.student_id, r.student_name, r.cgpa, r.total_earned_credits,
    r.major, r.minor, r.foundation_core, r.sports,
    (r.shortfall_comment || '').replace(/,/g, ';'),
    r.comm_total || 0,
  ]);
  const csv = [headers, ...data].map(row => row.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url;
  a.download = `comm-dashboard-${Date.now()}.csv`; a.click();
  URL.revokeObjectURL(url);
}

// ── Main component ────────────────────────────────────────────────────────────
export default function StudentGrid({ rows = [], onEmail, isLoading, onRefresh, loadedSnaps }) {
  const [globalSearch, setGlobalSearch] = useState('');
  const [selectedRowId, setSelectedRowId] = useState(null);
  const [sorting, setSorting] = useState([]);

  const columnHelper = createColumnHelper();

  // Sticky: first 3 columns have explicit left offsets
  const stickyBase = {
    position: 'sticky', zIndex: 3,
    background: 'inherit',   // inherits row bg (zebra / selected)
  };

  const columns = useMemo(() => [
    columnHelper.accessor('batch', {
      header: 'Batch', size: 90,
      cell: i => (
        <Badge colorScheme="purple" variant="subtle" fontSize="10px" borderRadius="4px" px="6px">
          {i.getValue()}
        </Badge>
      ),
    }),
    columnHelper.accessor('student_id', {
      header: 'Student ID', size: 110,
      cell: i => <Text fontSize="11px" fontWeight={600} color="#374151" fontFamily="mono">{i.getValue()}</Text>,
    }),
    columnHelper.accessor('student_name', {
      header: 'Student Name', size: 160,
      cell: i => <Text fontSize="12px" fontWeight={700} color="#111827">{i.getValue()}</Text>,
    }),
    columnHelper.accessor('cgpa', {
      header: 'CGPA', size: 64,
      cell: i => {
        const v = parseFloat(i.getValue());
        const c = isNaN(v) ? '#9CA3AF' : v < 5 ? '#DC2626' : v < 6.5 ? '#D97706' : '#16A34A';
        return <Text fontSize="12px" fontWeight={700} color={c} textAlign="center">{i.getValue() || '—'}</Text>;
      },
    }),
    columnHelper.accessor('total_earned_credits', {
      header: 'Credits', size: 68,
      cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('foundation_core', {
      header: 'Fn. Core', size: 72,
      cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('experiential_learning', {
      header: 'Exp. Learn', size: 80,
      cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('uok_fine',   { header: 'UoK Fine', size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_global', { header: 'UoK Global', size: 78, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_human',  { header: 'UoK Hum', size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_phys',   { header: 'UoK Phys', size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_social', { header: 'UoK Soc', size: 68, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('sports', { header: 'Sports', size: 62, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('major', {
      header: 'Major', size: 140,
      cell: i => <Text fontSize="11px" isTruncated maxW="130px" title={i.getValue()} color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('major_earned_credits', { header: 'Maj. Cred', size: 80, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() ?? '—'}</Text> }),
    columnHelper.accessor('major_core_count', { header: 'Maj. Core', size: 78, cell: i => <Text fontSize="11px" textAlign="center" fontFamily="mono" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('minor', {
      header: 'Minor', size: 140,
      cell: i => <Text fontSize="11px" isTruncated maxW="130px" title={i.getValue()} color="#4B5563">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('minor_earned_credits', { header: 'Min. Cred', size: 80, cell: i => <Text fontSize="11px" textAlign="center" color="#4B5563">{i.getValue() ?? '—'}</Text> }),
    columnHelper.accessor('minor_core_count', { header: 'Min. Core', size: 78, cell: i => <Text fontSize="11px" textAlign="center" fontFamily="mono" color="#4B5563">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('shortfall_comment', {
      header: 'Shortfall', size: 200,
      cell: i => <ShortfallCell value={i.getValue()} />,
    }),
    columnHelper.display({
      id: 'comm_status', header: 'Comm. Status', size: 130,
      cell: i => <CommStatusBadge history={i.row.original.comm_history} />,
    }),
    columnHelper.display({
      id: 'action', header: '', size: 76,
      cell: i => (
        <Button
          size="xs"
          leftIcon={<Icon as={EnvelopeIcon} boxSize={3} />}
          colorScheme="blue"
          variant={i.row.original.comm_total > 0 ? 'outline' : 'solid'}
          borderRadius="5px"
          fontSize="11px"
          onClick={(e) => { e.stopPropagation(); onEmail(i.row.original); }}
        >
          Email
        </Button>
      ),
    }),
  ], [onEmail]);

  // Global search filter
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
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    initialState: { pagination: { pageSize: 30 } },
  });

  // Sticky left offsets for first 3 columns
  const STICKY_LEFT = [0, 90, 200]; // must match column sizes

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="8px" overflow="hidden">
      {/* Operations toolbar */}
      <Flex
        px={4} py="10px"
        align="center"
        gap={2}
        flexWrap="wrap"
        borderBottom="1px solid #E2E8F0"
        bg="#FAFAFA"
      >
        <InputGroup size="sm" maxW="240px">
          <InputLeftElement>
            <Icon as={MagnifyingGlassIcon} boxSize={4} color="#9CA3AF" />
          </InputLeftElement>
          <Input
            borderRadius="6px"
            placeholder="Search ID, name, major…"
            value={globalSearch}
            onChange={e => setGlobalSearch(e.target.value)}
            bg="white"
            fontSize="13px"
            border="1px solid #CBD5E1"
            _focus={{ borderColor: '#3B82F6', boxShadow: '0 0 0 2px #BFDBFE' }}
          />
        </InputGroup>

        <Text fontSize="12px" color="#9CA3AF" ml={1}>
          {filtered.length} student{filtered.length !== 1 ? 's' : ''}
        </Text>

        <Box flex={1} />

        <Tooltip label="Export visible rows as CSV" hasArrow>
          <Button
            size="sm"
            leftIcon={<Icon as={ArrowDownTrayIcon} boxSize={4} />}
            variant="outline"
            borderRadius="6px"
            fontSize="12px"
            borderColor="#CBD5E1"
            onClick={() => exportCSV(filtered)}
          >
            Export CSV
          </Button>
        </Tooltip>

        <Tooltip label="Refresh data" hasArrow>
          <IconButton
            icon={<Icon as={ArrowPathIcon} boxSize={4} />}
            size="sm"
            variant="outline"
            borderRadius="6px"
            borderColor="#CBD5E1"
            onClick={onRefresh}
            aria-label="Refresh"
          />
        </Tooltip>
      </Flex>

      {/* Table */}
      <Box
        overflowX="auto"
        overflowY="auto"
        maxH="calc(100vh - 260px)"
        css={{
          '&::-webkit-scrollbar': { height: '6px', width: '5px' },
          '&::-webkit-scrollbar-thumb': { background: '#CBD5E1', borderRadius: '4px' },
          '&::-webkit-scrollbar-track': { background: '#F1F5F9' },
        }}
      >
        {isLoading ? (
          <Flex justify="center" align="center" h="200px">
            <Spinner color="#3B82F6" size="lg" />
          </Flex>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
            <thead>
              {table.getHeaderGroups().map(hg => (
                <tr key={hg.id}>
                  {hg.headers.map((header, colIdx) => (
                    <th
                      key={header.id}
                      onClick={header.column.getToggleSortingHandler()}
                      style={{
                        padding: '9px 10px',
                        textAlign: colIdx > 2 ? 'center' : 'left',
                        fontSize: '10px',
                        fontWeight: 700,
                        color: '#64748B',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        background: COL.headBg,
                        borderBottom: '2px solid #CBD5E1',
                        position: colIdx < 3 ? 'sticky' : 'sticky',
                        top: 0,
                        left: colIdx < 3 ? `${STICKY_LEFT[colIdx]}px` : undefined,
                        zIndex: colIdx < 3 ? 6 : 5,
                        minWidth: header.column.columnDef.size,
                        userSelect: 'none',
                      }}
                    >
                      <HStack spacing={1} justify={colIdx > 2 ? 'center' : 'flex-start'}>
                        <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
                        {header.column.getIsSorted() === 'asc'
                          ? <span style={{ color: '#3B82F6' }}>↑</span>
                          : header.column.getIsSorted() === 'desc'
                            ? <span style={{ color: '#3B82F6' }}>↓</span>
                            : null}
                      </HStack>
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length}
                    style={{ textAlign: 'center', padding: '40px', color: '#9CA3AF', fontSize: '13px' }}>
                    No students match the current filters.
                  </td>
                </tr>
              ) : table.getRowModel().rows.map((row, idx) => {
                const isSelected = selectedRowId === row.id;
                const priorityColor = rowPriority(row.original);
                const zebraBg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
                const rowBg = isSelected ? '#EFF6FF' : zebraBg;

                return (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedRowId(isSelected ? null : row.id)}
                    style={{
                      background: rowBg,
                      borderBottom: '1px solid #F1F5F9',
                      borderLeft: `4px solid ${priorityColor}`,
                      cursor: 'pointer',
                      transition: 'background 0.1s',
                    }}
                    onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = '#F0F9FF'; }}
                    onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = rowBg; }}
                  >
                    {row.getVisibleCells().map((cell, colIdx) => (
                      <td
                        key={cell.id}
                        style={{
                          padding: '8px 10px',
                          verticalAlign: 'middle',
                          // Sticky first 3 cols
                          position: colIdx < 3 ? 'sticky' : undefined,
                          left: colIdx < 3 ? `${STICKY_LEFT[colIdx] + 4}px` : undefined, // +4 for border-left
                          zIndex: colIdx < 3 ? 2 : undefined,
                          background: rowBg,
                        }}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Box>

      {/* Pagination */}
      <Flex
        justify="space-between"
        align="center"
        px={4}
        py="8px"
        borderTop="1px solid #E2E8F0"
        bg="#FAFAFA"
      >
        <HStack spacing={3}>
          <Text fontSize="12px" color="#6B7280">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount() || 1}
            {' · '}
            <strong>{filtered.length}</strong> students
          </Text>
          {/* Priority legend */}
          <HStack spacing={2} display={{ base: 'none', lg: 'flex' }}>
            {[['#DC2626','Unreached shortfall'],['#D97706','Has shortfall'],['#2563EB','Contacted']].map(([c, l]) => (
              <HStack key={l} spacing={1}>
                <Box w="8px" h="8px" borderRadius="2px" bg={c} />
                <Text fontSize="10px" color="#9CA3AF">{l}</Text>
              </HStack>
            ))}
          </HStack>
        </HStack>
        <HStack spacing={1}>
          <IconButton
            icon={<Icon as={ChevronLeftIcon} boxSize={4} />}
            size="xs"
            variant="outline"
            borderRadius="5px"
            onClick={() => table.previousPage()}
            isDisabled={!table.getCanPreviousPage()}
            aria-label="Previous page"
          />
          <Text fontSize="12px" color="#374151" px={1}>
            {table.getState().pagination.pageIndex + 1}
          </Text>
          <IconButton
            icon={<Icon as={ChevronRightIcon} boxSize={4} />}
            size="xs"
            variant="outline"
            borderRadius="5px"
            onClick={() => table.nextPage()}
            isDisabled={!table.getCanNextPage()}
            aria-label="Next page"
          />
        </HStack>
      </Flex>
    </Box>
  );
}
