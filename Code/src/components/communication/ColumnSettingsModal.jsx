// components/communication/ColumnSettingsModal.jsx
// Salesforce-style column personalization modal.
// Saves preferences to localStorage per browser session.
import React, { useState, useMemo } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter,
  ModalCloseButton, Box, Flex, HStack, VStack, Text, Input, Icon,
  Checkbox, Button, Badge, Divider, Tooltip,
} from '@chakra-ui/react';
import { MagnifyingGlassIcon, ArrowPathIcon } from '@heroicons/react/24/outline';

const LS_KEY = 'comm_dashboard_columns_v1';

// Full ordered column definition catalogue
export const ALL_COLUMNS = [
  { id: 'batch',                  label: 'Batch',           group: 'Identity',  defaultOn: true },
  { id: 'student_id',             label: 'Student ID',      group: 'Identity',  defaultOn: true },
  { id: 'student_name',           label: 'Student Name',    group: 'Identity',  defaultOn: true },
  { id: 'cgpa',                   label: 'CGPA',            group: 'Academic',  defaultOn: true },
  { id: 'total_earned_credits',   label: 'Total Credits',   group: 'Academic',  defaultOn: true },
  { id: 'foundation_core',        label: 'Foundation Core', group: 'Academic',  defaultOn: true },
  { id: 'experiential_learning',  label: 'Exp. Learning',   group: 'Academic',  defaultOn: false },
  { id: 'uok_fine',               label: 'UoK Fine Arts',   group: 'UoK',       defaultOn: false },
  { id: 'uok_global',             label: 'UoK Global',      group: 'UoK',       defaultOn: false },
  { id: 'uok_human',              label: 'UoK Humanities',  group: 'UoK',       defaultOn: false },
  { id: 'uok_phys',               label: 'UoK Physical',    group: 'UoK',       defaultOn: false },
  { id: 'uok_social',             label: 'UoK Social Sci.', group: 'UoK',       defaultOn: false },
  { id: 'sports',                 label: 'Sports',          group: 'Academic',  defaultOn: false },
  { id: 'major',                  label: 'Major',           group: 'Degree',    defaultOn: true },
  { id: 'major_earned_credits',   label: 'Major Credits',   group: 'Degree',    defaultOn: false },
  { id: 'major_core_count',       label: 'Major Core',      group: 'Degree',    defaultOn: false },
  { id: 'minor',                  label: 'Minor',           group: 'Degree',    defaultOn: false },
  { id: 'minor_earned_credits',   label: 'Minor Credits',   group: 'Degree',    defaultOn: false },
  { id: 'minor_core_count',       label: 'Minor Core',      group: 'Degree',    defaultOn: false },
  { id: 'shortfall_comment',      label: 'Shortfall',       group: 'Risk',      defaultOn: true },
  { id: 'comm_status',            label: 'Comm. Status',    group: 'Risk',      defaultOn: true },
];

export const DEFAULT_VISIBILITY = Object.fromEntries(
  ALL_COLUMNS.map(c => [c.id, c.defaultOn])
);

export function loadSavedVisibility() {
  try {
    const saved = localStorage.getItem(LS_KEY);
    if (saved) return { ...DEFAULT_VISIBILITY, ...JSON.parse(saved) };
  } catch {}
  return { ...DEFAULT_VISIBILITY };
}

export function saveVisibility(vis) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(vis)); } catch {}
}

const GROUP_ORDER = ['Identity', 'Academic', 'UoK', 'Degree', 'Risk'];
const GROUP_COLOR = {
  Identity: '#2563EB', Academic: '#16A34A', UoK: '#7C3AED', Degree: '#0891B2', Risk: '#EA580C',
};

export default function ColumnSettingsModal({ isOpen, onClose, visibility, onApply }) {
  const [draft, setDraft] = useState(() => ({ ...visibility }));
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    if (!search.trim()) return ALL_COLUMNS;
    const q = search.toLowerCase();
    return ALL_COLUMNS.filter(c => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q));
  }, [search]);

  const grouped = useMemo(() => {
    const g = {};
    GROUP_ORDER.forEach(grp => { g[grp] = []; });
    filtered.forEach(c => { if (g[c.group]) g[c.group].push(c); });
    return g;
  }, [filtered]);

  const handleToggle = (id) => setDraft(p => ({ ...p, [id]: !p[id] }));

  const handleSelectAll    = () => setDraft(Object.fromEntries(ALL_COLUMNS.map(c => [c.id, true])));
  const handleResetDefault = () => setDraft({ ...DEFAULT_VISIBILITY });

  const handleApply = () => {
    // Identity columns (first 3) are always visible — enforce it
    const safe = { ...draft, batch: true, student_id: true, student_name: true };
    saveVisibility(safe);
    onApply(safe);
    onClose();
  };

  const visibleCount = Object.values(draft).filter(Boolean).length;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="md" scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent borderRadius="8px" maxH="85vh">
        <ModalHeader borderBottom="1px solid #E2E8F0" pb={3} pt={4}>
          <Text fontSize="15px" fontWeight={700} color="#111827">Column Settings</Text>
          <Text fontSize="12px" color="#6B7280" fontWeight={400} mt={1}>
            Choose which columns to display. Identity columns are always visible.
          </Text>
        </ModalHeader>
        <ModalCloseButton top={4} right={4} />

        <ModalBody pt={3} pb={2}>
          {/* Search */}
          <HStack mb={3} spacing={2}>
            <Box position="relative" flex={1}>
              <Input
                size="sm" borderRadius="6px" pl={8} fontSize="13px"
                placeholder="Search columns…" value={search}
                onChange={e => setSearch(e.target.value)}
                border="1px solid #CBD5E1"
              />
              <Icon as={MagnifyingGlassIcon} boxSize={4} color="#9CA3AF"
                position="absolute" left={2} top="50%" transform="translateY(-50%)" />
            </Box>
            <Button size="xs" variant="ghost" onClick={handleSelectAll}
              fontSize="11px" color="#2563EB">Select All</Button>
            <Button size="xs" variant="ghost" onClick={handleResetDefault}
              leftIcon={<Icon as={ArrowPathIcon} boxSize={3} />}
              fontSize="11px" color="#6B7280">Reset</Button>
          </HStack>

          <Text fontSize="11px" color="#9CA3AF" mb={3}>
            {visibleCount} of {ALL_COLUMNS.length} columns visible
          </Text>

          {/* Grouped column list */}
          <VStack align="stretch" spacing={3}>
            {GROUP_ORDER.map(grp => {
              const cols = grouped[grp];
              if (!cols || cols.length === 0) return null;
              return (
                <Box key={grp}>
                  <HStack mb={2}>
                    <Box w="4px" h="12px" borderRadius="2px" bg={GROUP_COLOR[grp]} />
                    <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                      letterSpacing="0.05em" color={GROUP_COLOR[grp]}>
                      {grp}
                    </Text>
                  </HStack>
                  <VStack align="stretch" spacing={0} pl={3}>
                    {cols.map(col => {
                      const locked = ['batch', 'student_id', 'student_name'].includes(col.id);
                      return (
                        <HStack key={col.id} py="5px" justify="space-between"
                          borderBottom="1px solid #F8FAFC">
                          <Checkbox
                            isChecked={!!draft[col.id]}
                            isDisabled={locked}
                            onChange={() => !locked && handleToggle(col.id)}
                            colorScheme="blue"
                            size="sm"
                          >
                            <Text fontSize="13px" color={locked ? '#9CA3AF' : '#374151'}>
                              {col.label}
                            </Text>
                          </Checkbox>
                          {locked && (
                            <Badge fontSize="9px" colorScheme="gray" variant="subtle" borderRadius="3px">
                              locked
                            </Badge>
                          )}
                        </HStack>
                      );
                    })}
                  </VStack>
                </Box>
              );
            })}
          </VStack>
        </ModalBody>

        <ModalFooter borderTop="1px solid #E2E8F0" gap={2}>
          <Button variant="ghost" size="sm" onClick={onClose} borderRadius="6px" color="#6B7280">
            Cancel
          </Button>
          <Button size="sm" colorScheme="blue" borderRadius="6px" onClick={handleApply} fontWeight={700}>
            Apply Columns
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
