// components/communication/StudentProfileModal.jsx
// Full student profile — centered Modal (FacultyProfile-inspired design).
// Tabs: Academic Details | Communication History | Shortfall Detail Breakdown
import React, { useState } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalCloseButton,
  Box, Flex, HStack, VStack, Text, Badge, Icon, Avatar, SimpleGrid,
  Divider, Spinner, Tabs, TabList, Tab, TabPanels, TabPanel, Center,
} from '@chakra-ui/react';
import {
  AcademicCapIcon, EnvelopeIcon, ShieldExclamationIcon,
  ExclamationTriangleIcon, CheckCircleIcon, InformationCircleIcon,
} from '@heroicons/react/24/outline';
import StudentHistoryPanel from './StudentHistoryPanel';
import { communicationService } from '../../services/communicationService';

// ── Label–Value pair ──────────────────────────────────────────────────────────
function DataPoint({ label, value, color, mono }) {
  return (
    <Box>
      <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
        letterSpacing="0.06em" color="#9CA3AF" mb="3px">{label}</Text>
      <Text fontSize="13px" fontWeight={600}
        color={color || '#111827'}
        fontFamily={mono ? "'JetBrains Mono', monospace" : undefined}>
        {value ?? <Text as="span" color="#D1D5DB">—</Text>}
      </Text>
    </Box>
  );
}

// ── Section header ────────────────────────────────────────────────────────────
function SectionHead({ label, color = '#6B7280' }) {
  return (
    <HStack mb={3} mt={1}>
      <Box w="3px" h="14px" borderRadius="2px" bg={color} />
      <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
        letterSpacing="0.07em" color={color}>{label}</Text>
    </HStack>
  );
}

// ── Parse shortfall comment into named categories ─────────────────────────────
const SHORTFALL_PATTERNS = [
  { key: 'cgpa',    label: 'CGPA Shortfall',                   color: '#DC2626', bgColor: '#FEF2F2',
    pattern: /cgpa|grade point|gpa/i },
  { key: 'uok_fine',  label: 'UoK Fine & Performing Arts Shortfall', color: '#9333EA', bgColor: '#FDF4FF',
    pattern: /fine arts|performing arts|fine & performing/i },
  { key: 'uok_global',label: 'UoK Global Studies Shortfall',   color: '#2563EB', bgColor: '#EFF6FF',
    pattern: /global studies|global/i },
  { key: 'uok_human', label: 'UoK Humanities Shortfall',       color: '#0891B2', bgColor: '#ECFEFF',
    pattern: /humanities/i },
  { key: 'uok_phys',  label: 'UoK Physical & Natural Sciences Shortfall', color: '#059669', bgColor: '#ECFDF5',
    pattern: /physical.*natural|natural.*science|physical science/i },
  { key: 'uok_social',label: 'UoK Social Sciences Shortfall',  color: '#D97706', bgColor: '#FFFBEB',
    pattern: /social sciences|social sci/i },
  { key: 'uok',      label: 'UoK Category Shortfall',          color: '#7C3AED', bgColor: '#F5F3FF',
    pattern: /uok|university of knowledge/i },
  { key: 'major',    label: 'Major Program Credit Shortfall',   color: '#0891B2', bgColor: '#ECFEFF',
    pattern: /major|specialization/i },
  { key: 'minor',    label: 'Minor Program Credit Shortfall',   color: '#0891B2', bgColor: '#ECFEFF',
    pattern: /minor/i },
  { key: 'sports',   label: 'Sports Credit Shortfall',          color: '#16A34A', bgColor: '#F0FDF4',
    pattern: /sports/i },
  { key: 'foundation',label: 'Foundation Core Shortfall',       color: '#EA580C', bgColor: '#FFF7ED',
    pattern: /foundation core|foundation/i },
  { key: 'experiential',label: 'Experiential Learning Shortfall', color: '#7C3AED', bgColor: '#F5F3FF',
    pattern: /experiential learning|experiential/i },
  { key: 'credits',  label: 'Total Credit Shortfall',           color: '#DC2626', bgColor: '#FEF2F2',
    pattern: /total credits|earned credits|credit shortfall/i },
];

function parseShortfallItems(text) {
  if (!text) return [];
  // Try to split by newlines or semicolons as individual shortfall items
  const lines = text.split(/\n|;/).map(s => s.trim()).filter(Boolean);
  if (lines.length <= 1) {
    // Single sentence — match by keyword
    const matched = SHORTFALL_PATTERNS.filter(p => p.pattern.test(text));
    if (matched.length > 0) {
      return matched.map(p => ({ ...p, detail: text.trim() }));
    }
    return [{ key: 'general', label: 'Academic Shortfall', color: '#EA580C', bgColor: '#FFF7ED',
      detail: text.trim() }];
  }
  // Multiple lines — match each line
  return lines.map(line => {
    const matched = SHORTFALL_PATTERNS.find(p => p.pattern.test(line));
    if (matched) return { ...matched, detail: line };
    return { key: 'general', label: 'Academic Shortfall', color: '#EA580C', bgColor: '#FFF7ED', detail: line };
  });
}

// ── Shortfall Detail Breakdown tab ───────────────────────────────────────────
function ShortfallBreakdown({ row }) {
  if (!row) return null;
  const cgpa       = parseFloat(row.cgpa);
  const cgpaRisk   = !isNaN(cgpa) && cgpa < 5.0;
  const hasSF      = !!row.shortfall_comment;
  const noMajor    = row.major && (!row.major_core_count || row.major_core_count === 0);
  const sfItems    = parseShortfallItems(row.shortfall_comment);

  const recommended = cgpaRisk && hasSF ? 'Academic Probation (AP)'
    : hasSF || cgpaRisk ? 'Academic Warning (AW)'
    : 'Monitor — no immediate action required';
  const urgencyColor = (cgpaRisk && hasSF) ? '#DC2626' : (hasSF || cgpaRisk) ? '#D97706' : '#16A34A';

  if (!hasSF && !cgpaRisk && !noMajor) {
    return (
      <Center py={12} flexDirection="column" gap={3}>
        <Icon as={CheckCircleIcon} boxSize={10} color="#86EFAC" />
        <Text fontSize="14px" fontWeight={600} color="#16A34A">No shortfalls recorded</Text>
        <Text fontSize="12px" color="#9CA3AF">This student has no academic shortfalls in this snapshot.</Text>
      </Center>
    );
  }

  return (
    <VStack align="stretch" spacing={4}>
      {/* Recommended Action */}
      <Box p={4} bg={`${urgencyColor}10`} border={`2px solid ${urgencyColor}30`} borderRadius="8px">
        <HStack justify="space-between" mb={2}>
          <HStack spacing={2}>
            <Icon as={ShieldExclamationIcon} boxSize={4} color={urgencyColor} />
            <Text fontSize="11px" fontWeight={700} textTransform="uppercase"
              color={urgencyColor} letterSpacing="0.05em">Recommended Action</Text>
          </HStack>
        </HStack>
        <Text fontSize="15px" fontWeight={700} color={urgencyColor}>{recommended}</Text>
        <Text fontSize="11px" color="#6B7280" mt={1}>
          Based on: {[hasSF && 'active shortfall', cgpaRisk && `CGPA ${cgpa?.toFixed(2)} < 5.0`,
            noMajor && 'missing major core credits'].filter(Boolean).join(' · ')}
        </Text>
      </Box>

      {/* Shortfall cards */}
      {sfItems.length > 0 && (
        <>
          <SectionHead label="Identified Shortfalls" color="#EA580C" />
          <VStack align="stretch" spacing={3}>
            {sfItems.map((item, i) => (
              <Box key={i} p={4} bg={item.bgColor} borderLeft={`4px solid ${item.color}`}
                borderRadius="6px" border="1px solid" borderColor={`${item.color}30`}>
                <HStack mb={1}>
                  <Icon as={ExclamationTriangleIcon} boxSize={3} color={item.color} />
                  <Text fontSize="11px" fontWeight={700} textTransform="uppercase"
                    letterSpacing="0.05em" color={item.color}>{item.label}</Text>
                </HStack>
                <Text fontSize="13px" color="#374151" mt={1} lineHeight={1.6}
                  whiteSpace="pre-wrap">{item.detail}</Text>
              </Box>
            ))}
          </VStack>
        </>
      )}

      {/* CGPA risk (standalone if no shortfall text mentions it) */}
      {cgpaRisk && !sfItems.some(i => i.key === 'cgpa') && (
        <Box p={4} bg="#FEF2F2" borderLeft="4px solid #DC2626" borderRadius="6px"
          border="1px solid #FCA5A530">
          <HStack mb={1}>
            <Icon as={ExclamationTriangleIcon} boxSize={3} color="#DC2626" />
            <Text fontSize="11px" fontWeight={700} textTransform="uppercase"
              color="#DC2626" letterSpacing="0.05em">CGPA Below Intervention Threshold</Text>
          </HStack>
          <Text fontSize="13px" color="#374151" mt={1}>
            Current CGPA: <Text as="span" fontWeight={700} color="#DC2626">{row.cgpa}</Text>
            {' '} — below the minimum threshold of 5.0
          </Text>
        </Box>
      )}

      {/* Missing major credits */}
      {noMajor && (
        <Box p={4} bg="#F5F3FF" borderLeft="4px solid #7C3AED" borderRadius="6px"
          border="1px solid #C4B5FD30">
          <HStack mb={1}>
            <Icon as={InformationCircleIcon} boxSize={3} color="#7C3AED" />
            <Text fontSize="11px" fontWeight={700} textTransform="uppercase"
              color="#7C3AED" letterSpacing="0.05em">Major Program — Missing Core Credits</Text>
          </HStack>
          <Text fontSize="13px" color="#374151" mt={1}>
            {row.major} — core credit count: <Text as="span" fontWeight={700}>{row.major_core_count || 0}</Text>
          </Text>
        </Box>
      )}
    </VStack>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
export default function StudentProfileModal({
  isOpen, onClose, selectedRow, studentHistory, historyLoading, defaultTab = 0,
}) {
  if (!selectedRow) return null;

  const cgpa       = parseFloat(selectedRow.cgpa);
  const cgpaColor  = isNaN(cgpa) ? '#6B7280' : cgpa < 5 ? '#DC2626' : cgpa < 6.5 ? '#D97706' : '#16A34A';
  const photoUrl   = communicationService.getStudentPhotoUrl(selectedRow.student_id);

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="4xl" scrollBehavior="inside"
      motionPreset="slideInBottom" isCentered>
      <ModalOverlay bg="rgba(0,0,0,0.3)" backdropFilter="blur(3px)" />
      <ModalContent borderRadius="10px" overflow="hidden" maxH="90vh">

        {/* Hero header — FacultyProfile inspired */}
        <ModalHeader p={0}>
          <Box bgGradient="linear(135deg, #1E3A5F, #2563EB)" px={6} py={5}>
            <Flex align="flex-start" gap={4}>
              <Avatar
                size="xl"
                name={selectedRow.student_name}
                src={photoUrl}
                border="3px solid rgba(255,255,255,0.35)"
                boxShadow="xl"
              />
              <Box flex={1} minW={0}>
                <Text fontSize="22px" fontWeight={900} color="white" lineHeight={1.2}>
                  {selectedRow.student_name}
                </Text>
                <HStack spacing={2} mt={2} flexWrap="wrap">
                  <Text fontSize="12px" color="rgba(255,255,255,0.65)" fontFamily="mono">
                    {selectedRow.student_id}
                  </Text>
                  <Badge bg="rgba(255,255,255,0.2)" color="white" borderRadius="4px" fontSize="10px" px={2}>
                    Batch {selectedRow.batch}
                  </Badge>
                  {selectedRow.major && (
                    <Badge bg="rgba(255,255,255,0.12)" color="rgba(255,255,255,0.85)"
                      borderRadius="4px" fontSize="10px" px={2} maxW="240px" isTruncated>
                      {selectedRow.major}
                    </Badge>
                  )}
                </HStack>
                <HStack spacing={4} mt={3}>
                  {selectedRow.comm_total > 0 && (
                    <HStack spacing={1}>
                      <Icon as={EnvelopeIcon} boxSize={3} color="rgba(255,255,255,0.7)" />
                      <Text fontSize="11px" color="rgba(255,255,255,0.7)">
                        {selectedRow.comm_total} email{selectedRow.comm_total > 1 ? 's' : ''} sent
                      </Text>
                    </HStack>
                  )}
                </HStack>
              </Box>
              <Box textAlign="center" flexShrink={0}
                bg="rgba(0,0,0,0.2)" borderRadius="8px" px={4} py={2}>
                <Text fontSize="32px" fontWeight={900}
                  color={cgpa < 5 ? '#FCA5A5' : cgpa < 6.5 ? '#FDE68A' : '#86EFAC'}
                  lineHeight={1}>
                  {selectedRow.cgpa || '—'}
                </Text>
                <Text fontSize="10px" color="rgba(255,255,255,0.5)" textTransform="uppercase"
                  letterSpacing="0.08em">CGPA</Text>
              </Box>
            </Flex>
          </Box>
        </ModalHeader>
        <ModalCloseButton color="white" top={4} right={4} />

        <ModalBody p={0} overflowY="auto" maxH="calc(90vh - 180px)">
          <Tabs defaultIndex={defaultTab} isLazy>
            <TabList px={5} bg="white" borderBottom="1px solid #E2E8F0"
              position="sticky" top={0} zIndex={1}>
              {[
                { icon: AcademicCapIcon,      label: 'Academic Details' },
                { icon: EnvelopeIcon,         label: 'Communication History' },
                { icon: ShieldExclamationIcon,label: 'Shortfall Detail Breakdown' },
              ].map(({ icon, label }) => (
                <Tab key={label} fontSize="12px" fontWeight={600} color="#6B7280"
                  _selected={{ color: '#2563EB', borderBottomColor: '#2563EB' }}
                  py={3} px={4}>
                  <HStack spacing={1}>
                    <Icon as={icon} boxSize={3} />
                    <Text>{label}</Text>
                  </HStack>
                </Tab>
              ))}
            </TabList>

            <TabPanels>
              {/* ── Tab A: Academic Details ─────────────────────────────────── */}
              <TabPanel p={6}>
                <SectionHead label="Core Academic Metrics" color="#2563EB" />
                <SimpleGrid columns={{ base: 2, sm: 3, md: 4 }} spacing={5} mb={6}>
                  <DataPoint label="CGPA"                      value={selectedRow.cgpa} color={cgpaColor} />
                  <DataPoint label="Total Earned Credits"      value={selectedRow.total_earned_credits} />
                  <DataPoint label="Foundation Core Credits"   value={selectedRow.foundation_core} />
                  <DataPoint label="Experiential Learning"     value={selectedRow.experiential_learning} />
                  <DataPoint label="Sports Credits"            value={selectedRow.sports} />
                </SimpleGrid>

                <Divider mb={5} />
                <SectionHead label="UoK Category Distribution" color="#7C3AED" />
                <SimpleGrid columns={{ base: 2, sm: 3, md: 5 }} spacing={5} mb={6}>
                  <DataPoint label="UoK Fine & Performing Arts"     value={selectedRow.uok_fine} />
                  <DataPoint label="UoK Global Studies"             value={selectedRow.uok_global} />
                  <DataPoint label="UoK Humanities"                 value={selectedRow.uok_human} />
                  <DataPoint label="UoK Physical & Natural Sciences" value={selectedRow.uok_phys} />
                  <DataPoint label="UoK Social Sciences"            value={selectedRow.uok_social} />
                </SimpleGrid>

                <Divider mb={5} />
                <SectionHead label="Degree Program" color="#0891B2" />
                <SimpleGrid columns={{ base: 2, sm: 3 }} spacing={5} mb={6}>
                  <DataPoint label="Major Specialization"       value={selectedRow.major} />
                  <DataPoint label="Major Earned Credits"       value={selectedRow.major_earned_credits} />
                  <DataPoint label="Major Core Course Count"    value={selectedRow.major_core_count} mono />
                  <DataPoint label="Minor Specialization"       value={selectedRow.minor} />
                  <DataPoint label="Minor Earned Credits"       value={selectedRow.minor_earned_credits} />
                  <DataPoint label="Minor Core Course Count"    value={selectedRow.minor_core_count} mono />
                </SimpleGrid>

                {selectedRow.shortfall_comment && (
                  <>
                    <Divider mb={5} />
                    <SectionHead label="Shortfall Statement" color="#EA580C" />
                    <Box p={4} bg="#FFF7ED" border="1px solid #FED7AA" borderRadius="8px">
                      <Text fontSize="13px" color="#9A3412" whiteSpace="pre-wrap" lineHeight={1.7}>
                        {selectedRow.shortfall_comment}
                      </Text>
                    </Box>
                  </>
                )}
              </TabPanel>

              {/* ── Tab B: Communication History ────────────────────────────── */}
              <TabPanel p={6}>
                {historyLoading ? (
                  <HStack spacing={3} py={6}>
                    <Spinner size="sm" color="#3B82F6" />
                    <Text fontSize="13px" color="#6B7280">Loading communication history…</Text>
                  </HStack>
                ) : studentHistory?.logs?.length > 0 ? (
                  <StudentHistoryPanel history={studentHistory.byType} logs={studentHistory.logs} />
                ) : (
                  <Center py={14} flexDirection="column" gap={3}>
                    <Icon as={EnvelopeIcon} boxSize={10} color="#E2E8F0" />
                    <Text fontSize="15px" fontWeight={600} color="#9CA3AF">
                      No Communication History
                    </Text>
                    <Text fontSize="12px" color="#CBD5E1" textAlign="center" maxW="320px">
                      No emails have been sent to this student yet. Use "Send Communication" from the
                      right-click menu to initiate contact.
                    </Text>
                  </Center>
                )}
              </TabPanel>

              {/* ── Tab C: Shortfall Detail Breakdown ──────────────────────── */}
              <TabPanel p={6}>
                <ShortfallBreakdown row={selectedRow} />
              </TabPanel>
            </TabPanels>
          </Tabs>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
