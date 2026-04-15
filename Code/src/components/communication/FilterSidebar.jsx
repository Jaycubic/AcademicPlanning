// components/communication/FilterSidebar.jsx
// Left-rail filter panel — CRM/ServiceNow style.
// Groups: Batches | Communication Status | Academic Risk
import React from 'react';
import { Box, VStack, Text, HStack, Badge } from '@chakra-ui/react';

const SECTION_LABEL = {
  fontSize: '10px',
  fontWeight: 700,
  color: '#9CA3AF',
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  px: 3,
  mb: 1,
  mt: 3,
};

const COMM_STATUS_OPTIONS = [
  { value: 'ALL',      label: 'All students' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'NOT_CONTACTED', label: 'Not contacted' },
  { value: 'MULTIPLE', label: 'Multiple follow-ups' },
];

const RISK_OPTIONS = [
  { value: 'ALL',           label: 'All risk levels' },
  { value: 'HAS_SHORTFALL', label: 'Has shortfall' },
  { value: 'CGPA_SEVERE',   label: 'CGPA < 5.0' },
  { value: 'CGPA_WARNING',  label: 'CGPA < 6.5' },
  { value: 'NO_MAJOR',      label: 'Missing major credits' },
];

function FilterItem({ label, active, count, onClick, color }) {
  return (
    <HStack
      as="button"
      w="full"
      px={3}
      py="6px"
      borderRadius="6px"
      justify="space-between"
      onClick={onClick}
      bg={active ? '#EFF6FF' : 'transparent'}
      border={active ? '1px solid #BFDBFE' : '1px solid transparent'}
      _hover={{ bg: active ? '#EFF6FF' : '#F8FAFC' }}
      transition="all 0.1s"
      cursor="pointer"
    >
      <HStack spacing={2}>
        {color && (
          <Box w="3px" h="12px" borderRadius="2px" bg={color} flexShrink={0} />
        )}
        <Text
          fontSize="13px"
          fontWeight={active ? 600 : 400}
          color={active ? '#1D4ED8' : '#374151'}
          textAlign="left"
        >
          {label}
        </Text>
      </HStack>
      {count != null && (
        <Badge
          fontSize="10px"
          bg={active ? '#DBEAFE' : '#F3F4F6'}
          color={active ? '#1D4ED8' : '#6B7280'}
          borderRadius="4px"
          px="6px"
          py="1px"
          fontWeight={600}
        >
          {count}
        </Badge>
      )}
    </HStack>
  );
}

export default function FilterSidebar({
  batches = [],          // ['ALL', 'UGLE2023', 'UGLE2024']
  batchCounts = {},      // { ALL: 145, UGLE2023: 82 }
  filters,               // { batch, commStatus, risk }
  onFilterChange,
  rows = [],             // raw rows for computing comm/risk counts
}) {
  const set = (key, value) => onFilterChange({ ...filters, [key]: value });

  // Compute comm status counts
  const csCounts = {
    ALL:          rows.length,
    CONTACTED:    rows.filter(r => (r.comm_total || 0) > 0).length,
    NOT_CONTACTED:rows.filter(r => (r.comm_total || 0) === 0).length,
    MULTIPLE:     rows.filter(r => (r.comm_total || 0) > 1).length,
  };

  // Compute risk counts
  const rCounts = {
    ALL:           rows.length,
    HAS_SHORTFALL: rows.filter(r => r.shortfall_comment).length,
    CGPA_SEVERE:   rows.filter(r => parseFloat(r.cgpa) < 5.0).length,
    CGPA_WARNING:  rows.filter(r => { const v = parseFloat(r.cgpa); return v >= 5.0 && v < 6.5; }).length,
    NO_MAJOR:      rows.filter(r => r.major && (!r.major_core_count || r.major_core_count === 0)).length,
  };

  return (
    <Box
      w="220px"
      minW="220px"
      bg="white"
      border="1px solid #E2E8F0"
      borderRadius="8px"
      py={2}
      flexShrink={0}
      alignSelf="flex-start"
      position="sticky"
      top="0"
    >
      {/* Batches */}
      <Text {...SECTION_LABEL}>Batches</Text>
      <VStack align="stretch" spacing={0} px={2}>
        {batches.map(batch => (
          <FilterItem
            key={batch}
            label={batch === 'ALL' ? 'All Batches' : batch}
            active={filters.batch === batch}
            count={batchCounts[batch] || 0}
            color={batch !== 'ALL' ? '#7C3AED' : null}
            onClick={() => set('batch', batch)}
          />
        ))}
      </VStack>

      {/* Communication Status */}
      <Text {...SECTION_LABEL}>Comm. Status</Text>
      <VStack align="stretch" spacing={0} px={2}>
        {COMM_STATUS_OPTIONS.map(opt => (
          <FilterItem
            key={opt.value}
            label={opt.label}
            active={filters.commStatus === opt.value}
            count={csCounts[opt.value]}
            color={
              opt.value === 'CONTACTED'     ? '#16A34A' :
              opt.value === 'NOT_CONTACTED' ? '#DC2626' :
              opt.value === 'MULTIPLE'      ? '#2563EB' : null
            }
            onClick={() => set('commStatus', opt.value)}
          />
        ))}
      </VStack>

      {/* Academic Risk */}
      <Text {...SECTION_LABEL}>Academic Risk</Text>
      <VStack align="stretch" spacing={0} px={2} pb={2}>
        {RISK_OPTIONS.map(opt => (
          <FilterItem
            key={opt.value}
            label={opt.label}
            active={filters.risk === opt.value}
            count={rCounts[opt.value]}
            color={
              opt.value === 'HAS_SHORTFALL' ? '#EA580C' :
              opt.value === 'CGPA_SEVERE'   ? '#DC2626' :
              opt.value === 'CGPA_WARNING'  ? '#D97706' :
              opt.value === 'NO_MAJOR'      ? '#7C3AED' : null
            }
            onClick={() => set('risk', opt.value)}
          />
        ))}
      </VStack>
    </Box>
  );
}
