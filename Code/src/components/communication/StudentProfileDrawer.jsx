// components/communication/StudentProfileDrawer.jsx
// Full student profile — right-side wide drawer.
// Sections: A) Academic Details  B) Comm Intelligence  C) Risk Summary Card
import React from 'react';
import {
  Drawer, DrawerOverlay, DrawerContent, DrawerHeader, DrawerBody,
  DrawerCloseButton, Box, Flex, HStack, VStack, Text, Badge, Icon,
  SimpleGrid, Divider, Spinner, Tabs, TabList, Tab, TabPanels, TabPanel,
} from '@chakra-ui/react';
import {
  AcademicCapIcon, EnvelopeIcon, ShieldExclamationIcon,
  ExclamationTriangleIcon, CheckCircleIcon, ClockIcon,
} from '@heroicons/react/24/outline';
import StudentHistoryPanel from './StudentHistoryPanel';

// ── Small label-value pair ────────────────────────────────────────────────────
function DataPoint({ label, value, color }) {
  return (
    <Box>
      <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
        letterSpacing="0.05em" color="#9CA3AF" mb="2px">{label}</Text>
      <Text fontSize="13px" fontWeight={600} color={color || '#111827'}>
        {value ?? '—'}
      </Text>
    </Box>
  );
}

// ── Risk summary card ─────────────────────────────────────────────────────────
function RiskCard({ row }) {
  if (!row) return null;
  const cgpa = parseFloat(row.cgpa);
  const hasSF  = !!row.shortfall_comment;
  const cgpaRisk = !isNaN(cgpa) && cgpa < 5.0;
  const noMajorCredits = row.major && (!row.major_core_count || row.major_core_count === 0);

  const riskLevel = cgpaRisk && hasSF ? 'CRITICAL' : hasSF || cgpaRisk ? 'HIGH' : 'MODERATE';
  const riskColor = { CRITICAL: '#DC2626', HIGH: '#D97706', MODERATE: '#16A34A' };
  const recommended = cgpaRisk && hasSF ? 'Academic Probation (AP)'
    : hasSF ? 'Academic Warning (AW)'
    : cgpaRisk ? 'Academic Warning (AW)'
    : 'Monitor — no immediate action';

  return (
    <Box border={`2px solid ${riskColor[riskLevel]}30`} borderRadius="8px"
      bg={`${riskColor[riskLevel]}08`} p={4} mb={4}>
      <HStack justify="space-between" mb={3}>
        <HStack spacing={2}>
          <Icon as={ShieldExclamationIcon} boxSize={4} color={riskColor[riskLevel]} />
          <Text fontSize="12px" fontWeight={700} textTransform="uppercase"
            letterSpacing="0.05em" color={riskColor[riskLevel]}>
            Risk Assessment
          </Text>
        </HStack>
        <Badge
          bg={riskColor[riskLevel]} color="white"
          fontSize="10px" borderRadius="4px" px={2} fontWeight={700}>
          {riskLevel}
        </Badge>
      </HStack>

      <SimpleGrid columns={2} spacing={3} mb={3}>
        <HStack spacing={2}>
          {hasSF
            ? <Icon as={ExclamationTriangleIcon} boxSize={4} color="#EA580C" />
            : <Icon as={CheckCircleIcon} boxSize={4} color="#16A34A" />}
          <Box>
            <Text fontSize="11px" fontWeight={600} color="#374151">Shortfall</Text>
            <Text fontSize="11px" color={hasSF ? '#EA580C' : '#16A34A'}>{hasSF ? 'Present' : 'None'}</Text>
          </Box>
        </HStack>
        <HStack spacing={2}>
          {cgpaRisk
            ? <Icon as={ExclamationTriangleIcon} boxSize={4} color="#DC2626" />
            : <Icon as={CheckCircleIcon} boxSize={4} color="#16A34A" />}
          <Box>
            <Text fontSize="11px" fontWeight={600} color="#374151">CGPA Risk</Text>
            <Text fontSize="11px" color={cgpaRisk ? '#DC2626' : '#16A34A'}>
              {isNaN(cgpa) ? 'N/A' : cgpaRisk ? `${cgpa.toFixed(2)} — below 5.0` : `${cgpa.toFixed(2)} — OK`}
            </Text>
          </Box>
        </HStack>
        <HStack spacing={2}>
          {noMajorCredits
            ? <Icon as={ExclamationTriangleIcon} boxSize={4} color="#7C3AED" />
            : <Icon as={CheckCircleIcon} boxSize={4} color="#16A34A" />}
          <Box>
            <Text fontSize="11px" fontWeight={600} color="#374151">Major Credits</Text>
            <Text fontSize="11px" color={noMajorCredits ? '#7C3AED' : '#16A34A'}>
              {noMajorCredits ? 'Missing core credits' : 'Sufficient'}
            </Text>
          </Box>
        </HStack>
        <HStack spacing={2}>
          {(row.comm_total || 0) > 0
            ? <Icon as={CheckCircleIcon} boxSize={4} color="#0891B2" />
            : <Icon as={ClockIcon} boxSize={4} color="#D97706" />}
          <Box>
            <Text fontSize="11px" fontWeight={600} color="#374151">Outreach</Text>
            <Text fontSize="11px" color={(row.comm_total || 0) > 0 ? '#0891B2' : '#D97706'}>
              {(row.comm_total || 0) > 0 ? `${row.comm_total} email(s) sent` : 'Not contacted'}
            </Text>
          </Box>
        </HStack>
      </SimpleGrid>

      <Box p={3} bg="white" borderRadius="6px" border="1px solid #E2E8F0">
        <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
          letterSpacing="0.05em" color="#9CA3AF" mb={1}>Recommended Action</Text>
        <Text fontSize="13px" fontWeight={600} color={riskColor[riskLevel]}>
          {recommended}
        </Text>
      </Box>
    </Box>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function StudentProfileDrawer({
  isOpen, onClose, selectedRow, studentHistory, historyLoading, defaultTab = 0,
}) {
  if (!selectedRow) return null;
  const cgpa = parseFloat(selectedRow.cgpa);
  const cgpaColor = isNaN(cgpa) ? '#6B7280' : cgpa < 5 ? '#DC2626' : cgpa < 6.5 ? '#D97706' : '#16A34A';

  return (
    <Drawer isOpen={isOpen} onClose={onClose} placement="right" size="xl">
      <DrawerOverlay bg="rgba(0,0,0,0.2)" backdropFilter="blur(2px)" />
      <DrawerContent borderLeft="1px solid #E2E8F0">
        {/* Header */}
        <DrawerHeader borderBottom="1px solid #E2E8F0" pb={3} pt={4} bg="#F8FAFC">
          <Flex justify="space-between" align="flex-start">
            <Box>
              <HStack spacing={2} mb={1}>
                <Icon as={AcademicCapIcon} boxSize={4} color="#2563EB" />
                <Text fontSize="15px" fontWeight={700} color="#111827">Student Profile</Text>
              </HStack>
              <Text fontSize="20px" fontWeight={800} color="#0F172A">{selectedRow.student_name}</Text>
              <HStack spacing={2} mt={1} flexWrap="wrap">
                <Text fontSize="12px" color="#6B7280" fontFamily="mono">{selectedRow.student_id}</Text>
                <Badge colorScheme="purple" variant="subtle" fontSize="10px" borderRadius="4px">
                  {selectedRow.batch}
                </Badge>
                {selectedRow.comm_total > 0 && (
                  <Badge colorScheme="blue" variant="solid" fontSize="10px" borderRadius="4px">
                    {selectedRow.comm_total} email{selectedRow.comm_total > 1 ? 's' : ''} sent
                  </Badge>
                )}
              </HStack>
            </Box>
            <Box textAlign="right">
              <Text fontSize="28px" fontWeight={900} color={cgpaColor} lineHeight={1}>
                {selectedRow.cgpa || '—'}
              </Text>
              <Text fontSize="10px" color="#9CA3AF" textTransform="uppercase" letterSpacing="0.05em">CGPA</Text>
            </Box>
          </Flex>
          <DrawerCloseButton top={4} right={4} />
        </DrawerHeader>

        <DrawerBody p={0} overflowY="auto">
          <Tabs defaultIndex={defaultTab} isLazy>
            <TabList px={4} bg="white" borderBottom="1px solid #E2E8F0" position="sticky" top={0} zIndex={1}>
              {[
                { icon: AcademicCapIcon,      label: 'Academic Details' },
                { icon: EnvelopeIcon,         label: 'Comm. History' },
                { icon: ShieldExclamationIcon,label: 'Risk & Action' },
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
              {/* ── A: Academic Details ──────────────────────────────── */}
              <TabPanel p={4}>
                <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                  letterSpacing="0.05em" color="#9CA3AF" mb={3}>Core Metrics</Text>
                <SimpleGrid columns={3} spacing={4} mb={5}>
                  <DataPoint label="CGPA"       value={selectedRow.cgpa}                color={cgpaColor} />
                  <DataPoint label="Tot. Credits" value={selectedRow.total_earned_credits} />
                  <DataPoint label="Fn. Core"    value={selectedRow.foundation_core} />
                  <DataPoint label="Exp. Learn." value={selectedRow.experiential_learning} />
                  <DataPoint label="Sports"      value={selectedRow.sports} />
                  <DataPoint label="Val. Added"  value={selectedRow.value_added} />
                </SimpleGrid>

                <Divider mb={4} />
                <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                  letterSpacing="0.05em" color="#9CA3AF" mb={3}>Degree Program</Text>
                <SimpleGrid columns={2} spacing={4} mb={5}>
                  <DataPoint label="Major"            value={selectedRow.major} />
                  <DataPoint label="Major Credits"    value={selectedRow.major_earned_credits} />
                  <DataPoint label="Major Core Count" value={selectedRow.major_core_count} />
                  <DataPoint label="Minor"            value={selectedRow.minor} />
                  <DataPoint label="Minor Credits"    value={selectedRow.minor_earned_credits} />
                  <DataPoint label="Minor Core Count" value={selectedRow.minor_core_count} />
                </SimpleGrid>

                <Divider mb={4} />
                <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                  letterSpacing="0.05em" color="#9CA3AF" mb={3}>UoK Distribution</Text>
                <SimpleGrid columns={3} spacing={4} mb={4}>
                  <DataPoint label="Fine Arts"  value={selectedRow.uok_fine} />
                  <DataPoint label="Global"     value={selectedRow.uok_global} />
                  <DataPoint label="Humanities" value={selectedRow.uok_human} />
                  <DataPoint label="Physical"   value={selectedRow.uok_phys} />
                  <DataPoint label="Social Sci" value={selectedRow.uok_social} />
                </SimpleGrid>

                {selectedRow.shortfall_comment && (
                  <>
                    <Divider mb={4} />
                    <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                      letterSpacing="0.05em" color="#EA580C" mb={2}>Shortfall Details</Text>
                    <Box p={3} bg="#FFF7ED" border="1px solid #FED7AA" borderRadius="6px">
                      <Text fontSize="13px" color="#9A3412" whiteSpace="pre-wrap" lineHeight={1.6}>
                        {selectedRow.shortfall_comment}
                      </Text>
                    </Box>
                  </>
                )}
              </TabPanel>

              {/* ── B: Communication History ─────────────────────────── */}
              <TabPanel p={4}>
                {historyLoading
                  ? <HStack spacing={2}><Spinner size="sm" color="#3B82F6" />
                      <Text fontSize="13px" color="#6B7280">Loading history…</Text></HStack>
                  : studentHistory
                    ? <StudentHistoryPanel history={studentHistory.byType} logs={studentHistory.logs} />
                    : <Text fontSize="13px" color="#9CA3AF">No communication history found.</Text>
                }

                {studentHistory?.logs && studentHistory.logs.length > 4 && (
                  <Box mt={2}>
                    <Text fontSize="12px" color="#6B7280">
                      Showing latest 5 of {studentHistory.logs.length} total emails.
                    </Text>
                  </Box>
                )}
              </TabPanel>

              {/* ── C: Risk & Action ─────────────────────────────────── */}
              <TabPanel p={4}>
                <RiskCard row={selectedRow} />

                {selectedRow.shortfall_comment && (
                  <Box mt={2} p={3} bg="white" border="1px solid #E2E8F0" borderRadius="8px">
                    <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                      letterSpacing="0.05em" color="#9CA3AF" mb={2}>Shortfall Statement</Text>
                    <Text fontSize="13px" color="#374151" whiteSpace="pre-wrap" lineHeight={1.6}>
                      {selectedRow.shortfall_comment}
                    </Text>
                  </Box>
                )}
              </TabPanel>
            </TabPanels>
          </Tabs>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
