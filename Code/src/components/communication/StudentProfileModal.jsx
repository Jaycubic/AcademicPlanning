// components/communication/StudentProfileModal.jsx
// v2 — Premium Salesforce-grade student profile modal.
// Design: CGPA hero, card sections, progress bars, pill segmented control,
//         actionable shortfall cards, micro-animations, sticky header.
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Modal, ModalOverlay, ModalContent, ModalCloseButton,
  Box, Flex, HStack, VStack, Text, Badge, Icon, Avatar,
  CircularProgress, CircularProgressLabel, Progress, Tooltip,
  Divider, Spinner, Center, SimpleGrid,
} from '@chakra-ui/react';
import {
  AcademicCapIcon, EnvelopeIcon, ShieldExclamationIcon,
  ExclamationTriangleIcon, CheckCircleIcon, InformationCircleIcon,
  BookOpenIcon, BeakerIcon, GlobeAltIcon, MusicalNoteIcon,
  UserGroupIcon, TrophyIcon, ClipboardDocumentListIcon,
  ArrowTrendingUpIcon, XCircleIcon, ArrowPathIcon,
} from '@heroicons/react/24/outline';
import StudentHistoryPanel from './StudentHistoryPanel';
import { communicationService } from '../../services/communicationService';

// ─── Design tokens ────────────────────────────────────────────────────────────
const CARD = {
  bg: 'white', borderRadius: '12px',
  boxShadow: '0 1px 4px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)',
  border: '1px solid #F1F5F9',
};

// ─── Animated count-up ────────────────────────────────────────────────────────
function CountUp({ value, duration = 700 }) {
  const num = parseFloat(value);
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (isNaN(num)) { setDisplay(value); return; }
    const start = Date.now();
    const tick = () => {
      const p = Math.min((Date.now() - start) / duration, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      setDisplay((num * ease).toFixed(num % 1 === 0 ? 0 : 2));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [num]);
  return <>{display}</>;
}

// ─── Metric card with optional progress bar ───────────────────────────────────
function MetricCard({ icon, label, value, max, color = '#2563EB', tooltip, sub }) {
  const pct = max ? Math.min(((parseFloat(value) || 0) / max) * 100, 100) : null;
  return (
    <Box {...CARD} p={4}
      _hover={{ boxShadow: '0 4px 16px rgba(0,0,0,0.10)', transform: 'translateY(-2px)' }}
      transition="all 0.18s ease">
      <Flex align="center" gap={2} mb={pct != null ? 3 : 1}>
        <Box p="5px" bg={`${color}15`} borderRadius="8px">
          <Icon as={icon} boxSize={4} color={color} />
        </Box>
        <Tooltip label={tooltip} hasArrow fontSize="xs" isDisabled={!tooltip}>
          <Text fontSize="10px" fontWeight={600} color="#9CA3AF"
            textTransform="uppercase" letterSpacing="0.05em" cursor={tooltip ? 'help' : 'default'}>
            {label}
          </Text>
        </Tooltip>
      </Flex>
      <Text fontSize="22px" fontWeight={800} color={color === '#2563EB' ? '#111827' : color}
        lineHeight={1} mb={pct != null ? 2 : 0}>
        {value != null ? <CountUp value={value} /> : <Text as="span" color="#D1D5DB">—</Text>}
      </Text>
      {sub && <Text fontSize="11px" color="#9CA3AF" mt={1}>{sub}</Text>}
      {pct != null && (
        <Progress value={pct} size="xs" colorScheme={
          pct < 50 ? 'red' : pct < 80 ? 'yellow' : 'green'
        } borderRadius="full" mt={2} bg="#F1F5F9" />
      )}
    </Box>
  );
}

// ─── Pill segmented control ───────────────────────────────────────────────────
const TABS = [
  { label: 'Academic Details',          icon: AcademicCapIcon },
  { label: 'Communication History',     icon: EnvelopeIcon },
  { label: 'Shortfall Analysis',        icon: ShieldExclamationIcon },
];

function SegmentedControl({ activeTab, onChange }) {
  return (
    <Box px={5} py={3} bg="#F8FAFC" borderBottom="1px solid #E2E8F0"
      position="sticky" top={0} zIndex={5}>
      <Flex bg="#EEF2F7" borderRadius="30px" p="3px" w="fit-content" gap={0}>
        {TABS.map((tab, i) => {
          const active = activeTab === i;
          return (
            <Box key={tab.label} as="button" position="relative" borderRadius="24px"
              px={4} py="7px" onClick={() => onChange(i)} flexShrink={0}
              zIndex={1} overflow="hidden">
              {active && (
                <motion.div
                  layoutId="pill-bg"
                  style={{
                    position: 'absolute', inset: 0,
                    background: 'white', borderRadius: '24px',
                    boxShadow: '0 1px 6px rgba(0,0,0,0.10)',
                  }}
                  transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                />
              )}
              <HStack spacing={1.5} position="relative" zIndex={1}>
                <Icon as={tab.icon} boxSize={3}
                  color={active ? '#2563EB' : '#9CA3AF'} />
                <Text fontSize="12px" fontWeight={active ? 700 : 500}
                  color={active ? '#1D4ED8' : '#6B7280'}
                  transition="color 0.15s">
                  {tab.label}
                </Text>
              </HStack>
            </Box>
          );
        })}
      </Flex>
    </Box>
  );
}

// ─── UoK row item ─────────────────────────────────────────────────────────────
function UokRow({ icon, label, value, max = 3, color }) {
  const num = parseFloat(value) || 0;
  const pct = Math.min((num / max) * 100, 100);
  const met = num >= max;
  return (
    <Box {...CARD} px={4} py={3}
      borderLeft={`3px solid ${met ? '#16A34A' : '#EA580C'}`}>
      <Flex justify="space-between" align="center" mb={2}>
        <HStack spacing={2}>
          <Icon as={icon} boxSize={4} color={met ? '#16A34A' : '#9CA3AF'} />
          <Text fontSize="12px" fontWeight={600} color="#374151">{label}</Text>
        </HStack>
        <HStack spacing={1}>
          <Text fontSize="14px" fontWeight={800}
            color={met ? '#16A34A' : num > 0 ? '#D97706' : '#DC2626'}>
            {value ?? '—'}
          </Text>
          <Text fontSize="10px" color="#9CA3AF">/ {max}</Text>
        </HStack>
      </Flex>
      <Progress value={pct} size="xs" colorScheme={met ? 'green' : num > 0 ? 'yellow' : 'red'}
        borderRadius="full" bg="#F1F5F9" />
    </Box>
  );
}

// ─── Shortfall card ───────────────────────────────────────────────────────────
// Parses lines like "For CSIT301: Failed: CSIT201 (R)" into structured cards.
const COURSE_RE  = /([A-Z]{2,6}\d{3,4})/g;
const FAILED_RE  = /failed|not met|prerequisite/i;
const REPEAT_RE  = /\bR\b|\(R\)|repeat/i;
const MISSING_RE = /missing|shortfall|below|insufficient/i;

function parseShortfallLines(text) {
  if (!text) return [];
  const lines = text.split(/\r?\n|;|\.\s+/).map(s => s.trim()).filter(Boolean);
  return lines.map(line => {
    const courses = line.match(COURSE_RE) || [];
    const isFailed  = FAILED_RE.test(line);
    const isRepeat  = REPEAT_RE.test(line);
    const isMissing = MISSING_RE.test(line);

    let type = 'info';
    let color = '#64748B'; let bg = '#F8FAFC'; let border = '#CBD5E1';
    let statusIcon = InformationCircleIcon; let statusLabel = 'Note';

    if (isFailed && isRepeat) {
      type = 'repeat'; color = '#D97706'; bg = '#FFFBEB'; border = '#FDE68A';
      statusIcon = ArrowPathIcon; statusLabel = 'Repeat Required';
    } else if (isFailed) {
      type = 'failed'; color = '#DC2626'; bg = '#FEF2F2'; border = '#FCA5A5';
      statusIcon = XCircleIcon; statusLabel = 'Failed / Not Met';
    } else {
      type = 'missing'; color = '#EA580C'; bg = '#FFF7ED'; border = '#FED7AA';
      statusIcon = ExclamationTriangleIcon; statusLabel = 'Shortfall';
    }

    // Humanise the line
    let detail = line
      .replace(/^For\s+/i, '')
      .replace(/\(R\)/gi, '')
      .trim();
    const primaryCourse = courses[0] || null;
    const affectedBy    = courses.slice(1);

    return { type, color, bg, border, statusIcon, statusLabel,
             primaryCourse, affectedBy, detail, raw: line };
  });
}

function ShortfallCard({ item }) {
  const [exp, setExp] = useState(false);
  return (
    <Box px={4} py={3} bg={item.bg} border={`1px solid ${item.border}`}
      borderLeft={`4px solid ${item.color}`} borderRadius="10px"
      _hover={{ boxShadow: '0 2px 8px rgba(0,0,0,0.08)' }}
      transition="box-shadow 0.15s">
      <Flex align="flex-start" gap={3}>
        <Box p="5px" bg={`${item.color}20`} borderRadius="6px" mt="1px" flexShrink={0}>
          <Icon as={item.statusIcon} boxSize={4} color={item.color} />
        </Box>
        <Box flex={1}>
          <Flex justify="space-between" align="center" mb={1}>
            {item.primaryCourse ? (
              <HStack spacing={2}>
                <Text fontSize="14px" fontWeight={700} color={item.color}
                  fontFamily="'JetBrains Mono', monospace">
                  {item.primaryCourse}
                </Text>
                <Badge fontSize="9px" bg={item.color} color="white"
                  borderRadius="4px" px={2} fontWeight={600}>
                  {item.statusLabel}
                </Badge>
              </HStack>
            ) : (
              <Badge fontSize="10px" bg={item.color} color="white"
                borderRadius="4px" px={2} fontWeight={600} py={1}>
                {item.statusLabel}
              </Badge>
            )}
          </Flex>
          <Text fontSize="12px" color="#374151" lineHeight={1.6}
            noOfLines={exp ? undefined : 3}>{item.detail}</Text>
          {item.affectedBy.length > 0 && (
            <HStack mt={2} flexWrap="wrap" gap={1}>
              <Text fontSize="10px" color="#9CA3AF">Prerequisite:</Text>
              {item.affectedBy.map(c => (
                <Badge key={c} fontSize="9px" colorScheme="gray" borderRadius="3px"
                  fontFamily="monospace">{c}</Badge>
              ))}
            </HStack>
          )}
          {item.detail.length > 120 && (
            <Text fontSize="11px" color="#3B82F6" cursor="pointer" mt={1}
              onClick={() => setExp(p => !p)}>
              {exp ? 'Show less' : 'Show more'}
            </Text>
          )}
        </Box>
      </Flex>
    </Box>
  );
}

// ─── Category shortfall detector ──────────────────────────────────────────────
const CATEGORY_PATTERNS = [
  { re: /cgpa|grade point/i, label: 'CGPA Below Threshold', icon: AcademicCapIcon, color: '#DC2626', bg: '#FEF2F2' },
  { re: /uok fine|performing arts/i, label: 'UoK Fine & Performing Arts', icon: MusicalNoteIcon, color: '#9333EA', bg: '#FDF4FF' },
  { re: /uok global|global studies/i, label: 'UoK Global Studies', icon: GlobeAltIcon, color: '#2563EB', bg: '#EFF6FF' },
  { re: /humanities/i, label: 'UoK Humanities', icon: BookOpenIcon, color: '#0891B2', bg: '#ECFEFF' },
  { re: /physical.*natural|natural.*science|physical science/i, label: 'UoK Physical & Natural Sciences', icon: BeakerIcon, color: '#059669', bg: '#ECFDF5' },
  { re: /social sci/i, label: 'UoK Social Sciences', icon: UserGroupIcon, color: '#D97706', bg: '#FFFBEB' },
  { re: /uok/i, label: 'UoK Category', icon: BookOpenIcon, color: '#7C3AED', bg: '#F5F3FF' },
  { re: /major/i, label: 'Major Program Credit', icon: ClipboardDocumentListIcon, color: '#0891B2', bg: '#ECFEFF' },
  { re: /minor/i, label: 'Minor Program Credit', icon: ClipboardDocumentListIcon, color: '#0891B2', bg: '#ECFEFF' },
  { re: /sports/i, label: 'Sports Credit', icon: TrophyIcon, color: '#16A34A', bg: '#F0FDF4' },
  { re: /foundation core/i, label: 'Foundation Core', icon: BookOpenIcon, color: '#EA580C', bg: '#FFF7ED' },
  { re: /experiential/i, label: 'Experiential Learning', icon: BeakerIcon, color: '#7C3AED', bg: '#F5F3FF' },
];

// ═══════════════════════════════════════════════════════════════════════════════
export default function StudentProfileModal({
  isOpen, onClose, selectedRow, studentHistory, historyLoading, defaultTab = 0,
}) {
  const [activeTab, setActiveTab] = useState(defaultTab);
  useEffect(() => { if (isOpen) setActiveTab(defaultTab); }, [isOpen, defaultTab]);

  if (!selectedRow) return null;

  const cgpa     = parseFloat(selectedRow.cgpa);
  const cgpaOk   = !isNaN(cgpa) && cgpa >= 5.0;
  const cgpaColor = isNaN(cgpa) ? '#6B7280' : cgpa < 5 ? '#DC2626' : cgpa < 6.5 ? '#D97706' : '#16A34A';
  const cgpaPct   = isNaN(cgpa) ? 0 : Math.min((cgpa / 10) * 100, 100);
  const photoUrl  = communicationService.getStudentPhotoUrl(selectedRow.student_id);
  const hasSF     = !!selectedRow.shortfall_comment;
  const sfItems   = parseShortfallLines(selectedRow.shortfall_comment || '');

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="4xl" scrollBehavior="inside"
      motionPreset="slideInBottom" isCentered>
      <ModalOverlay bg="rgba(15,23,42,0.4)" backdropFilter="blur(4px)" />
      <ModalContent borderRadius="16px" overflow="hidden" maxH="92vh" bg="#F8FAFC">

        {/* ── Hero Banner ────────────────────────────────────────────────────── */}
        <Box bgGradient="linear(135deg, #0F172A 0%, #1E3A5F 50%, #2563EB 100%)"
          px={6} py={6} position="relative">
          <ModalCloseButton color="rgba(255,255,255,0.7)" top={4} right={4}
            _hover={{ color: 'white', bg: 'rgba(255,255,255,0.1)' }} borderRadius="6px" />
          <Flex align="flex-start" gap={5} flexWrap="wrap">
            {/* Photo */}
            <Avatar size="xl" name={selectedRow.student_name} src={photoUrl}
              border="3px solid rgba(255,255,255,0.3)"
              boxShadow="0 4px 20px rgba(0,0,0,0.3)" flexShrink={0} />

            {/* Identity */}
            <Box flex={1} minW={0}>
              <Text fontSize="22px" fontWeight={900} color="white" lineHeight={1.2} mb={1}>
                {selectedRow.student_name}
              </Text>
              <HStack spacing={2} flexWrap="wrap" mb={3}>
                <Text fontSize="12px" color="rgba(255,255,255,0.6)" fontFamily="mono">
                  {selectedRow.student_id}
                </Text>
                <Badge bg="rgba(255,255,255,0.15)" color="white" borderRadius="6px"
                  fontSize="11px" px={2} py="2px" fontWeight={600}>
                  Batch {selectedRow.batch}
                </Badge>
                {selectedRow.comm_total > 0 && (
                  <Badge bg="rgba(99,179,237,0.25)" color="#93C5FD" borderRadius="6px"
                    fontSize="11px" px={2} py="2px">
                    {selectedRow.comm_total} email{selectedRow.comm_total > 1 ? 's' : ''} sent
                  </Badge>
                )}
                {hasSF && (
                  <Badge bg="rgba(252,165,165,0.2)" color="#FCA5A5" borderRadius="6px"
                    fontSize="11px" px={2} py="2px">
                    Has shortfall
                  </Badge>
                )}
              </HStack>
              {selectedRow.major && (
                <Text fontSize="12px" color="rgba(255,255,255,0.55)"
                  fontWeight={500} isTruncated maxW="360px">
                  {selectedRow.major}
                  {selectedRow.minor ? ` · Minor: ${selectedRow.minor}` : ''}
                </Text>
              )}
            </Box>

            {/* CGPA hero */}
            <Box flexShrink={0} textAlign="center">
              <CircularProgress
                value={cgpaPct} size="108px" thickness={8} trackColor="rgba(255,255,255,0.1)"
                color={cgpa < 5 ? '#F87171' : cgpa < 6.5 ? '#FDE68A' : '#86EFAC'}>
                <CircularProgressLabel>
                  <VStack spacing={0}>
                    <Text fontSize="22px" fontWeight={900} color="white" lineHeight={1}>
                      {isNaN(cgpa) ? '—' : cgpa.toFixed(2)}
                    </Text>
                    <Text fontSize="9px" color="rgba(255,255,255,0.5)"
                      textTransform="uppercase" letterSpacing="0.08em">CGPA</Text>
                  </VStack>
                </CircularProgressLabel>
              </CircularProgress>
              <Text fontSize="11px" color={cgpaOk ? '#86EFAC' : '#FCA5A5'}
                fontWeight={600} mt={1}>
                {isNaN(cgpa) ? '' : cgpaOk ? '✓ On track' : '⚠ Below 5.0'}
              </Text>
            </Box>
          </Flex>
        </Box>

        {/* ── Pill segmented control ─────────────────────────────────────────── */}
        <SegmentedControl activeTab={activeTab} onChange={setActiveTab} />

        {/* ── Tab content ────────────────────────────────────────────────────── */}
        <Box overflowY="auto" maxH="calc(92vh - 280px)" bg="#F8FAFC">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
            >

              {/* ── ACADEMIC DETAILS ────────────────────────────────────────── */}
              {activeTab === 0 && (
                <Box p={5}>
                  {/* Key metrics row */}
                  <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                    letterSpacing="0.08em" color="#9CA3AF" mb={3}>Core Metrics</Text>
                  <SimpleGrid columns={{ base: 2, sm: 3, md: 5 }} spacing={3} mb={5}>
                    <MetricCard icon={AcademicCapIcon} label="Total Earned Credits"
                      value={selectedRow.total_earned_credits} max={180} color="#2563EB"
                      tooltip="Credits earned toward graduation (typical max: 180)" />
                    <MetricCard icon={BookOpenIcon} label="Foundation Core"
                      value={selectedRow.foundation_core} max={24} color="#7C3AED"
                      tooltip="Required university foundation courses" />
                    <MetricCard icon={BeakerIcon} label="Experiential Learning"
                      value={selectedRow.experiential_learning} max={6} color="#0891B2"
                      tooltip="Internships, projects, field work" />
                    <MetricCard icon={TrophyIcon} label="Sports Credits"
                      value={selectedRow.sports} max={4} color="#16A34A"
                      tooltip="Physical education & sports activities" />
                    <MetricCard icon={ArrowTrendingUpIcon} label="Emails Sent"
                      value={selectedRow.comm_total || 0} color="#EA580C" />
                  </SimpleGrid>

                  {/* Degree program */}
                  <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                    letterSpacing="0.08em" color="#9CA3AF" mb={3}>Degree Program</Text>
                  <SimpleGrid columns={{ base: 1, md: 2 }} spacing={3} mb={5}>
                    {/* Major */}
                    <Box {...CARD} p={4} _hover={{ boxShadow: '0 4px 16px rgba(0,0,0,0.1)', transform: 'translateY(-2px)' }}
                      transition="all 0.18s">
                      <Text fontSize="10px" fontWeight={600} color="#9CA3AF" textTransform="uppercase"
                        letterSpacing="0.05em" mb={1}>Major Specialization</Text>
                      <Text fontSize="14px" fontWeight={700} color="#111827" mb={3}>
                        {selectedRow.major || <Text as="span" color="#D1D5DB">Not declared</Text>}
                      </Text>
                      <Flex justify="space-between" mb={1}>
                        <Text fontSize="11px" color="#6B7280">Earned credits</Text>
                        <Text fontSize="11px" fontWeight={700} color="#374151">
                          {selectedRow.major_earned_credits ?? '—'}
                        </Text>
                      </Flex>
                      <Progress value={Math.min(((parseFloat(selectedRow.major_earned_credits)||0)/30)*100,100)}
                        size="xs" colorScheme="blue" borderRadius="full" bg="#F1F5F9" />
                      <Flex justify="space-between" mt={3} mb={1}>
                        <Text fontSize="11px" color="#6B7280">Core courses completed</Text>
                        <Text fontSize="11px" fontWeight={700}
                          color={(selectedRow.major_core_count||0) > 0 ? '#16A34A' : '#DC2626'}>
                          {selectedRow.major_core_count ?? '—'}
                        </Text>
                      </Flex>
                    </Box>

                    {/* Minor */}
                    <Box {...CARD} p={4} _hover={{ boxShadow: '0 4px 16px rgba(0,0,0,0.1)', transform: 'translateY(-2px)' }}
                      transition="all 0.18s">
                      <Text fontSize="10px" fontWeight={600} color="#9CA3AF" textTransform="uppercase"
                        letterSpacing="0.05em" mb={1}>Minor Specialization</Text>
                      <Text fontSize="14px" fontWeight={700} color="#111827" mb={3}>
                        {selectedRow.minor || <Text as="span" color="#D1D5DB">Not declared</Text>}
                      </Text>
                      <Flex justify="space-between" mb={1}>
                        <Text fontSize="11px" color="#6B7280">Earned credits</Text>
                        <Text fontSize="11px" fontWeight={700} color="#374151">
                          {selectedRow.minor_earned_credits ?? '—'}
                        </Text>
                      </Flex>
                      <Progress value={Math.min(((parseFloat(selectedRow.minor_earned_credits)||0)/18)*100,100)}
                        size="xs" colorScheme="cyan" borderRadius="full" bg="#F1F5F9" />
                      <Flex justify="space-between" mt={3} mb={1}>
                        <Text fontSize="11px" color="#6B7280">Core courses completed</Text>
                        <Text fontSize="11px" fontWeight={700}
                          color={(selectedRow.minor_core_count||0) > 0 ? '#16A34A' : '#9CA3AF'}>
                          {selectedRow.minor_core_count ?? '—'}
                        </Text>
                      </Flex>
                    </Box>
                  </SimpleGrid>

                  {/* UoK distribution */}
                  <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                    letterSpacing="0.08em" color="#9CA3AF" mb={3}>
                    University of Knowledge (UoK) Category Distribution
                  </Text>
                  <SimpleGrid columns={{ base: 1, sm: 2, md: 3 }} spacing={2} mb={4}>
                    <UokRow icon={MusicalNoteIcon} label="Fine & Performing Arts"
                      value={selectedRow.uok_fine}    max={3} color="#9333EA" />
                    <UokRow icon={GlobeAltIcon}   label="Global Studies"
                      value={selectedRow.uok_global}  max={3} color="#2563EB" />
                    <UokRow icon={BookOpenIcon}   label="Humanities"
                      value={selectedRow.uok_human}   max={3} color="#0891B2" />
                    <UokRow icon={BeakerIcon}     label="Physical & Natural Sciences"
                      value={selectedRow.uok_phys}    max={3} color="#059669" />
                    <UokRow icon={UserGroupIcon}  label="Social Sciences"
                      value={selectedRow.uok_social}  max={3} color="#D97706" />
                  </SimpleGrid>

                  {/* Shortfall full text */}
                  {selectedRow.shortfall_comment && (
                    <Box {...CARD} p={4} borderLeft="3px solid #EA580C">
                      <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                        letterSpacing="0.08em" color="#EA580C" mb={2}>Shortfall Statement</Text>
                      <Text fontSize="12px" color="#374151" whiteSpace="pre-wrap" lineHeight={1.8}
                        fontFamily="'JetBrains Mono', monospace">
                        {selectedRow.shortfall_comment}
                      </Text>
                    </Box>
                  )}
                </Box>
              )}

              {/* ── COMMUNICATION HISTORY ────────────────────────────────────── */}
              {activeTab === 1 && (
                <Box p={5}>
                  {historyLoading ? (
                    <Center py={14} flexDirection="column" gap={3}>
                      <Spinner size="lg" color="#3B82F6" />
                      <Text fontSize="13px" color="#9CA3AF">Loading communication history…</Text>
                    </Center>
                  ) : studentHistory?.logs?.length > 0 ? (
                    <StudentHistoryPanel history={studentHistory.byType} logs={studentHistory.logs} />
                  ) : (
                    <Center py={16} flexDirection="column" gap={4}>
                      <Box p={4} bg="#F1F5F9" borderRadius="50%">
                        <Icon as={EnvelopeIcon} boxSize={10} color="#CBD5E1" />
                      </Box>
                      <Box textAlign="center">
                        <Text fontSize="16px" fontWeight={700} color="#374151" mb={1}>
                          No communication history
                        </Text>
                        <Text fontSize="13px" color="#9CA3AF" maxW="320px" lineHeight={1.6}>
                          No emails have been sent to this student yet. Right-click their row
                          and choose "Send Communication" to initiate outreach.
                        </Text>
                      </Box>
                    </Center>
                  )}
                </Box>
              )}

              {/* ── SHORTFALL ANALYSIS ───────────────────────────────────────── */}
              {activeTab === 2 && (
                <Box p={5}>
                  {/* No shortfall state */}
                  {!hasSF && !(parseFloat(selectedRow.cgpa) < 5.0) ? (
                    <Center py={16} flexDirection="column" gap={4}>
                      <Box p={4} bg="#F0FDF4" borderRadius="50%">
                        <Icon as={CheckCircleIcon} boxSize={10} color="#86EFAC" />
                      </Box>
                      <Box textAlign="center">
                        <Text fontSize="16px" fontWeight={700} color="#16A34A" mb={1}>
                          No shortfalls recorded
                        </Text>
                        <Text fontSize="13px" color="#9CA3AF" maxW="320px" lineHeight={1.6}>
                          This student has no academic shortfalls in the current snapshot.
                        </Text>
                      </Box>
                    </Center>
                  ) : (
                    <VStack align="stretch" spacing={5}>
                      {/* Recommended action */}
                      {(() => {
                        const cgpaRisk = !isNaN(cgpa) && cgpa < 5.0;
                        const recommended = cgpaRisk && hasSF ? 'Academic Probation (AP)'
                          : hasSF || cgpaRisk ? 'Academic Warning (AW)'
                          : 'Monitor — no immediate action';
                        const urgencyColor = (cgpaRisk && hasSF) ? '#DC2626'
                          : (hasSF || cgpaRisk) ? '#D97706' : '#16A34A';
                        return (
                          <Box {...CARD} p={4} borderLeft={`4px solid ${urgencyColor}`}>
                            <Flex justify="space-between" align="center">
                              <VStack align="start" spacing={0}>
                                <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                                  color="#9CA3AF" letterSpacing="0.08em">Recommended Intervention</Text>
                                <Text fontSize="18px" fontWeight={800} color={urgencyColor}>
                                  {recommended}
                                </Text>
                              </VStack>
                              <Icon as={ShieldExclamationIcon} boxSize={8}
                                color={urgencyColor} opacity={0.3} />
                            </Flex>
                          </Box>
                        );
                      })()}

                      {/* CGPA card if risk */}
                      {!isNaN(cgpa) && cgpa < 5.0 && (
                        <Box>
                          <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                            letterSpacing="0.08em" color="#DC2626" mb={2}>CGPA Risk</Text>
                          <Box {...CARD} p={4} bg="#FEF2F2" borderLeft="4px solid #DC2626">
                            <HStack justify="space-between" mb={2}>
                              <HStack>
                                <Icon as={AcademicCapIcon} boxSize={4} color="#DC2626" />
                                <Text fontSize="13px" fontWeight={600} color="#7F1D1D">
                                  CGPA Below Intervention Threshold (5.0)
                                </Text>
                              </HStack>
                              <Text fontSize="20px" fontWeight={900} color="#DC2626">
                                {selectedRow.cgpa}
                              </Text>
                            </HStack>
                            <Progress value={cgpaPct} size="sm" colorScheme="red"
                              borderRadius="full" bg="#FEE2E2" />
                            <Text fontSize="11px" color="#B91C1C" mt={2}>
                              {(10 - cgpa).toFixed(2)} points below the 10.0 scale · {(5.0 - cgpa).toFixed(2)} below intervention threshold
                            </Text>
                          </Box>
                        </Box>
                      )}

                      {/* Parsed shortfall items */}
                      {sfItems.length > 0 && (
                        <Box>
                          <Flex justify="space-between" align="center" mb={2}>
                            <Text fontSize="10px" fontWeight={700} textTransform="uppercase"
                              letterSpacing="0.08em" color="#EA580C">
                              Identified Shortfalls
                            </Text>
                            <HStack spacing={2}>
                              {['failed', 'repeat', 'missing'].map(type => {
                                const count = sfItems.filter(i => i.type === type).length;
                                if (!count) return null;
                                const colors = { failed: 'red', repeat: 'yellow', missing: 'orange' };
                                const labels = { failed: 'Failed', repeat: 'Repeat', missing: 'Shortfall' };
                                return (
                                  <Badge key={type} colorScheme={colors[type]} borderRadius="4px"
                                    fontSize="9px" variant="solid">
                                    {count} {labels[type]}
                                  </Badge>
                                );
                              })}
                            </HStack>
                          </Flex>
                          <VStack align="stretch" spacing={2}>
                            {sfItems.map((item, i) => (
                              <ShortfallCard key={i} item={item} />
                            ))}
                          </VStack>
                        </Box>
                      )}
                    </VStack>
                  )}
                </Box>
              )}

            </motion.div>
          </AnimatePresence>
        </Box>
      </ModalContent>
    </Modal>
  );
}
