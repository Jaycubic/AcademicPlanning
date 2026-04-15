// src/pages/AuditCommunicationDashboard.jsx
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Box, Flex, Text, Grid, GridItem, Button, Card, CardBody, CardHeader,
  Badge, Icon, VStack, HStack, Input, InputGroup, InputLeftElement,
  Select, Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody,
  ModalCloseButton, ModalFooter, Textarea, SimpleGrid, Spinner, Divider,
  Tooltip, IconButton, Tag, TagLabel, TagCloseButton, Wrap, WrapItem,
  Stat, StatLabel, StatNumber, StatHelpText, Skeleton, useToast,
  useColorModeValue, useDisclosure, Table, Thead, Tbody, Tr, Th, Td,
  FormControl, FormLabel, FormHelperText, Switch, NumberInput, NumberInputField,
  Alert, AlertIcon, AlertDescription, Heading,
} from '@chakra-ui/react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  useReactTable, getCoreRowModel, getPaginationRowModel,
  getSortedRowModel, getFilteredRowModel, flexRender, createColumnHelper,
} from '@tanstack/react-table';
import {
  EnvelopeIcon, MagnifyingGlassIcon, Cog6ToothIcon, PlusIcon,
  TrashIcon, CheckCircleIcon, ExclamationTriangleIcon,
  ClipboardDocumentListIcon, UserGroupIcon, ArrowPathIcon,
  ChevronLeftIcon, ChevronRightIcon, InboxArrowDownIcon,
  BoltIcon, XMarkIcon, EyeIcon,
} from '@heroicons/react/24/outline';
import PageHeader from '../components/layout/PageHeader';
import { communicationService } from '../services/communicationService';

const MotionBox  = motion(Box);
const MotionCard = motion(Card);

// ─── colour palette (mirrors Dashboard.jsx) ───────────────────────────────────
const COLORS = {
  primary:   '#2563eb',
  secondary: '#10b981',
  accent:    '#8b5cf6',
  amber:     '#f59e0b',
  orange:    '#f97316',
  red:       '#ef4444',
  border:    '#e5e7eb',
  white:     '#ffffff',
  textPrimary:   '#111827',
  textSecondary: '#6b7280',
};

// ─── Comm-status badge helper ─────────────────────────────────────────────────
function CommStatusBadge({ history }) {
  if (!history || Object.keys(history).length === 0) {
    return <Badge variant="subtle" colorScheme="gray" fontSize="xs" borderRadius="full">No History</Badge>;
  }
  return (
    <HStack spacing={1} flexWrap="wrap">
      {Object.entries(history).map(([code, info]) => {
        const scheme = code === 'AW' ? 'orange' : code === 'AP' ? 'red' : 'blue';
        return (
          <Tooltip key={code} label={`${info.label}: ${info.count} email(s)`} hasArrow>
            <Badge colorScheme={scheme} variant="solid" fontSize="xs" borderRadius="full" px={2}>
              {code} ×{info.count}
            </Badge>
          </Tooltip>
        );
      })}
    </HStack>
  );
}

// ─── Shortfall cell ───────────────────────────────────────────────────────────
function ShortfallCell({ value }) {
  const { isOpen, onOpen, onClose } = useDisclosure();
  if (!value) return <Text fontSize="xs" color="gray.400">—</Text>;
  const preview = value.length > 60 ? value.slice(0, 60) + '…' : value;
  return (
    <>
      <Tooltip label="Click to view full shortfall" hasArrow>
        <Text fontSize="xs" cursor="pointer" color="orange.600" onClick={onOpen}
          _hover={{ textDecor: 'underline' }} whiteSpace="pre-wrap" maxW="200px"
          overflow="hidden" textOverflow="ellipsis">
          {preview}
        </Text>
      </Tooltip>
      <Modal isOpen={isOpen} onClose={onClose} size="lg">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader fontSize="md" color="orange.600">Shortfall Details</ModalHeader>
          <ModalCloseButton />
          <ModalBody pb={6}>
            <Box bg="orange.50" p={4} borderRadius="lg" border="1px solid" borderColor="orange.200">
              <Text fontSize="sm" whiteSpace="pre-wrap" color="gray.800" lineHeight={1.7}>{value}</Text>
            </Box>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}

// ─── History timeline inside email modal ──────────────────────────────────────
function HistoryDashboard({ history, logs }) {
  if (!history || Object.keys(history).length === 0) return null;
  return (
    <Box mb={5} p={4} bg="blue.50" borderRadius="xl" border="1px solid" borderColor="blue.200">
      <HStack mb={3}>
        <Icon as={InboxArrowDownIcon} boxSize={5} color="blue.500" />
        <Text fontWeight="semibold" fontSize="sm" color="blue.700">Communication History</Text>
      </HStack>
      <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={3} mb={4}>
        {Object.entries(history).map(([code, info]) => {
          const scheme = code === 'AW' ? 'orange' : code === 'AP' ? 'red' : 'blue';
          const lastDate = info.dates && info.dates.length > 0
            ? new Date(info.dates[0]).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
            : 'N/A';
          return (
            <Box key={code} bg="white" p={3} borderRadius="lg" border="1px solid" borderColor={`${scheme}.200`}>
              <HStack justify="space-between" mb={1}>
                <Badge colorScheme={scheme} variant="solid" borderRadius="full">{code}</Badge>
                <Text fontSize="xl" fontWeight="bold" color={`${scheme}.600`}>{info.count}</Text>
              </HStack>
              <Text fontSize="xs" color="gray.500" fontWeight="medium">{info.label}</Text>
              <Text fontSize="xs" color="gray.400">Last: {lastDate}</Text>
            </Box>
          );
        })}
      </SimpleGrid>
      {logs && logs.slice(0, 4).map(log => (
        <HStack key={log.id} py={1} borderBottom="1px solid" borderColor="blue.100" fontSize="xs" color="gray.600">
          <Badge colorScheme={log.message_type_code === 'AW' ? 'orange' : log.message_type_code === 'AP' ? 'red' : 'blue'}
            variant="outline" fontSize="xs">{log.message_type_code}</Badge>
          <Text flex={1} isTruncated>{log.email_subject}</Text>
          <Badge colorScheme={log.delivery_status === 'sent' ? 'green' : 'red'} variant="subtle" fontSize="xs">
            {log.delivery_status}
          </Badge>
          <Text color="gray.400">{log.sent_at ? new Date(log.sent_at).toLocaleDateString('en-IN') : '—'}</Text>
        </HStack>
      ))}
    </Box>
  );
}

// ─── Email Config Modal ───────────────────────────────────────────────────────
function EmailConfigModal({ isOpen, onClose }) {
  const toast = useToast();
  const [configs, setConfigs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [testingId, setTestingId] = useState(null);
  const [form, setForm] = useState({ label: '', email_user: '', email_pass: '', from_name: '', is_default: false });
  const [saving, setSaving] = useState(false);

  const loadConfigs = useCallback(async () => {
    setLoading(true);
    try { setConfigs(await communicationService.getEmailConfigs()); }
    catch { toast({ title: 'Failed to load configs', status: 'error', duration: 3000 }); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { if (isOpen) loadConfigs(); }, [isOpen, loadConfigs]);

  const handleSave = async () => {
    if (!form.label || !form.email_user || !form.email_pass) {
      toast({ title: 'Label, Email, and Password are required', status: 'warning', duration: 3000 }); return;
    }
    setSaving(true);
    try {
      await communicationService.createEmailConfig(form);
      toast({ title: 'Configuration saved & verified ✓', status: 'success', duration: 3000 });
      setForm({ label: '', email_user: '', email_pass: '', from_name: '', is_default: false });
      loadConfigs();
    } catch (err) {
      toast({ title: err.response?.data?.message || 'Save failed', status: 'error', duration: 5000 });
    } finally { setSaving(false); }
  };

  const handleTest = async (id) => {
    setTestingId(id);
    try {
      await communicationService.testEmailConfig(id);
      toast({ title: 'SMTP verified ✓', status: 'success', duration: 3000 });
    } catch (err) {
      toast({ title: err.response?.data?.message || 'Test failed', status: 'error', duration: 5000 });
    } finally { setTestingId(null); }
  };

  const handleSetDefault = async (id) => {
    try {
      await communicationService.setDefaultConfig(id);
      toast({ title: 'Default sender updated', status: 'success', duration: 2000 });
      loadConfigs();
    } catch { toast({ title: 'Failed to set default', status: 'error', duration: 3000 }); }
  };

  const handleDelete = async (id) => {
    try {
      await communicationService.deleteEmailConfig(id);
      toast({ title: 'Deleted', status: 'info', duration: 2000 });
      loadConfigs();
    } catch { toast({ title: 'Failed to delete', status: 'error', duration: 3000 }); }
  };

  const cardBg = useColorModeValue('white', 'gray.800');

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>
          <HStack><Icon as={Cog6ToothIcon} boxSize={5} color="gray.500" /><Text>Email Sender Configuration</Text></HStack>
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={6}>
          {/* Existing Configs */}
          {loading ? <Spinner /> : (
            <VStack align="stretch" spacing={2} mb={6}>
              {configs.length === 0 && (
                <Alert status="info" borderRadius="lg"><AlertIcon /><AlertDescription>No sender accounts configured yet.</AlertDescription></Alert>
              )}
              {configs.map(cfg => (
                <Box key={cfg.id} p={3} border="1px solid" borderColor={cfg.is_default ? 'green.300' : 'gray.200'}
                  borderRadius="lg" bg={cfg.is_default ? 'green.50' : cardBg}>
                  <Flex justify="space-between" align="center">
                    <VStack align="start" spacing={0}>
                      <HStack>
                        <Text fontWeight="semibold" fontSize="sm">{cfg.label}</Text>
                        {cfg.is_default && <Badge colorScheme="green" variant="solid" fontSize="xs">Default</Badge>}
                      </HStack>
                      <Text fontSize="xs" color="gray.500">{cfg.email_user}</Text>
                      {cfg.from_name && <Text fontSize="xs" color="gray.400">From: {cfg.from_name}</Text>}
                    </VStack>
                    <HStack spacing={1}>
                      <Tooltip label="Test SMTP connection">
                        <IconButton icon={testingId === cfg.id ? <Spinner size="xs" /> : <Icon as={BoltIcon} boxSize={4} />}
                          size="xs" colorScheme="purple" variant="outline"
                          onClick={() => handleTest(cfg.id)} isLoading={testingId === cfg.id} />
                      </Tooltip>
                      {!cfg.is_default && (
                        <Tooltip label="Set as default">
                          <IconButton icon={<Icon as={CheckCircleIcon} boxSize={4} />}
                            size="xs" colorScheme="green" variant="outline"
                            onClick={() => handleSetDefault(cfg.id)} />
                        </Tooltip>
                      )}
                      <Tooltip label="Delete">
                        <IconButton icon={<Icon as={TrashIcon} boxSize={4} />}
                          size="xs" colorScheme="red" variant="outline"
                          onClick={() => handleDelete(cfg.id)} />
                      </Tooltip>
                    </HStack>
                  </Flex>
                </Box>
              ))}
            </VStack>
          )}

          <Divider mb={4} />
          <Text fontWeight="semibold" fontSize="sm" mb={3} color="gray.700">Add New Sender Account</Text>
          <Alert status="info" borderRadius="lg" mb={4} fontSize="xs">
            <AlertIcon />
            <AlertDescription>
              Use a Gmail App Password (not your regular Gmail password).
              Enable 2FA → Google Account → Security → App Passwords.
            </AlertDescription>
          </Alert>
          <VStack spacing={3}>
            <FormControl isRequired>
              <FormLabel fontSize="sm">Label</FormLabel>
              <Input size="sm" placeholder="e.g. Academic Office" value={form.label}
                onChange={e => setForm(p => ({ ...p, label: e.target.value }))} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="sm">Gmail Address</FormLabel>
              <Input size="sm" placeholder="youroffice@gmail.com" value={form.email_user}
                onChange={e => setForm(p => ({ ...p, email_user: e.target.value }))} />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="sm">App Password</FormLabel>
              <Input size="sm" type="password" placeholder="xxxx xxxx xxxx xxxx" value={form.email_pass}
                onChange={e => setForm(p => ({ ...p, email_pass: e.target.value }))} />
              <FormHelperText fontSize="xs">16-character Gmail App Password</FormHelperText>
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm">Display Name (From)</FormLabel>
              <Input size="sm" placeholder="Academic Planning Office" value={form.from_name}
                onChange={e => setForm(p => ({ ...p, from_name: e.target.value }))} />
            </FormControl>
            <FormControl display="flex" alignItems="center">
              <FormLabel fontSize="sm" mb={0}>Set as Default</FormLabel>
              <Switch isChecked={form.is_default} onChange={e => setForm(p => ({ ...p, is_default: e.target.checked }))} />
            </FormControl>
            <Button leftIcon={<Icon as={PlusIcon} boxSize={4} />} colorScheme="blue" size="sm" w="full"
              onClick={handleSave} isLoading={saving} loadingText="Verifying & Saving…">
              Save Configuration
            </Button>
          </VStack>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════
export default function AuditCommunicationDashboard() {
  const toast = useToast();
  const cardBg    = useColorModeValue('white', 'gray.800');
  const pageBg    = useColorModeValue('gray.50', 'gray.900');
  const borderCol = useColorModeValue('gray.200', 'gray.700');
  const tableHead = useColorModeValue('gray.50', 'gray.700');

  // ── Snapshot selection ─────────────────────────────────────────────────────
  const [allSnapshots, setAllSnapshots]       = useState([]);
  const [selectedSnapshots, setSelectedSnapshots] = useState([]); // [{id, name, batch}]
  const [pickValue, setPickValue]             = useState('');

  // ── Table state ────────────────────────────────────────────────────────────
  const [tableRows, setTableRows]   = useState([]);
  const [loadedSnaps, setLoadedSnaps] = useState([]);
  const [activeBatch, setActiveBatch] = useState('ALL');
  const [globalSearch, setGlobalSearch] = useState('');
  const [isLoading, setIsLoading]   = useState(false);

  // ── Email modal state ──────────────────────────────────────────────────────
  const emailModal  = useDisclosure();
  const configModal = useDisclosure();
  const [selectedRow, setSelectedRow]     = useState(null);
  const [studentHistory, setStudentHistory] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [messageTypes, setMessageTypes]   = useState([]);
  const [emailConfigs, setEmailConfigs]   = useState([]);
  const [emailForm, setEmailForm] = useState({
    messageTypeCode: '',
    recipientEmail: '',
    emailConfigId: '',
    subject: '',
    body: '',
  });
  const [sending, setSending] = useState(false);

  // ── Load initial data ──────────────────────────────────────────────────────
  useEffect(() => {
    communicationService.getAllSnapshots()
      .then(setAllSnapshots)
      .catch(() => toast({ title: 'Could not load snapshots', status: 'error', duration: 3000 }));
    communicationService.getMessageTypes()
      .then(setMessageTypes)
      .catch(console.error);
    communicationService.getEmailConfigs()
      .then(setEmailConfigs)
      .catch(console.error);
  }, []);

  // ── Snapshot selection handlers ────────────────────────────────────────────
  const handleAddSnapshot = () => {
    if (!pickValue) return;
    const snap = allSnapshots.find(s => s.id === pickValue);
    if (!snap) return;
    if (selectedSnapshots.find(s => s.id === snap.id)) {
      toast({ title: 'Already selected', status: 'warning', duration: 2000 }); return;
    }
    setSelectedSnapshots(prev => [...prev, { id: snap.id, name: snap.name, batch: snap.batch }]);
    setPickValue('');
  };

  const handleRemoveSnapshot = (id) => setSelectedSnapshots(prev => prev.filter(s => s.id !== id));

  const handleLoadDashboard = async () => {
    if (selectedSnapshots.length === 0) {
      toast({ title: 'Please select at least one snapshot', status: 'warning', duration: 3000 }); return;
    }
    setIsLoading(true);
    setTableRows([]);
    setActiveBatch('ALL');
    setGlobalSearch('');
    try {
      const { rows, snapshots } = await communicationService.getTableData(selectedSnapshots.map(s => s.id));
      setTableRows(rows);
      setLoadedSnaps(snapshots);
      toast({ title: `Dashboard loaded — ${rows.length} students`, status: 'success', duration: 3000 });
    } catch (err) {
      toast({ title: 'Failed to load dashboard data', description: err.response?.data?.message || err.message, status: 'error', duration: 5000 });
    } finally { setIsLoading(false); }
  };

  // ── Batch tabs ─────────────────────────────────────────────────────────────
  const batchTabs = useMemo(() => {
    const batches = [...new Set(tableRows.map(r => r.batch))].sort();
    return ['ALL', ...batches];
  }, [tableRows]);

  const batchCounts = useMemo(() => {
    const counts = { ALL: tableRows.length };
    tableRows.forEach(r => { counts[r.batch] = (counts[r.batch] || 0) + 1; });
    return counts;
  }, [tableRows]);

  const filteredRows = useMemo(() => {
    let rows = activeBatch === 'ALL' ? tableRows : tableRows.filter(r => r.batch === activeBatch);
    if (globalSearch.trim()) {
      const q = globalSearch.toLowerCase();
      rows = rows.filter(r =>
        String(r.student_id).toLowerCase().includes(q) ||
        (r.student_name || '').toLowerCase().includes(q) ||
        (r.batch || '').toLowerCase().includes(q) ||
        (r.major || '').toLowerCase().includes(q) ||
        (r.minor || '').toLowerCase().includes(q)
      );
    }
    return rows;
  }, [tableRows, activeBatch, globalSearch]);

  // ── Open email modal ───────────────────────────────────────────────────────
  const handleOpenEmail = async (row) => {
    setSelectedRow(row);
    setEmailForm({ messageTypeCode: '', recipientEmail: '', emailConfigId: emailConfigs.find(c => c.is_default)?.id || '', subject: '', body: '' });
    setStudentHistory(null);
    emailModal.onOpen();

    setHistoryLoading(true);
    try {
      const hist = await communicationService.getStudentHistory(row.student_id);
      setStudentHistory(hist);
    } catch { setStudentHistory(null); }
    finally { setHistoryLoading(false); }
  };

  // ── Message type selection → auto-fill template ────────────────────────────
  const handleMessageTypeChange = (code) => {
    const mt = messageTypes.find(m => m.code === code);
    if (!mt || !selectedRow) { setEmailForm(p => ({ ...p, messageTypeCode: code })); return; }

    const vars = {
      student_name:     selectedRow.student_name || '',
      batch:            selectedRow.batch || '',
      shortfall_details: selectedRow.shortfall_comment || '(No shortfall details recorded)',
      sender_name:      JSON.parse(localStorage.getItem('user') || '{}')?.username || 'Academic Planning Office',
    };

    const render = (tpl) => {
      if (!tpl) return '';
      return tpl
        .replace(/\{\{student_name\}\}/g, vars.student_name)
        .replace(/\{\{batch\}\}/g, vars.batch)
        .replace(/\{\{shortfall_details\}\}/g, vars.shortfall_details)
        .replace(/\{\{sender_name\}\}/g, vars.sender_name);
    };

    setEmailForm(p => ({
      ...p,
      messageTypeCode: code,
      subject: render(mt.default_subject),
      body: render(mt.default_body),
    }));
  };

  // ── Send email ─────────────────────────────────────────────────────────────
  const handleSendEmail = async () => {
    if (!emailForm.recipientEmail || !emailForm.subject || !emailForm.body || !emailForm.messageTypeCode) {
      toast({ title: 'Please fill all required fields', status: 'warning', duration: 3000 }); return;
    }

    setSending(true);
    const mt = messageTypes.find(m => m.code === emailForm.messageTypeCode);
    const user  = JSON.parse(localStorage.getItem('user') || '{}');
    const snap  = selectedRow?._snapshot_id || loadedSnaps[0]?.id;

    try {
      const result = await communicationService.sendEmail({
        studentId:       String(selectedRow.student_id),
        studentName:     selectedRow.student_name,
        batch:           selectedRow.batch,
        snapshotId:      snap,
        messageTypeCode: emailForm.messageTypeCode,
        messageTypeLabel: mt?.label || emailForm.messageTypeCode,
        emailSubject:    emailForm.subject,
        emailBody:       emailForm.body,
        shortfallIncluded: !!(selectedRow.shortfall_comment),
        shortfallText:   selectedRow.shortfall_comment || '',
        recipientEmail:  emailForm.recipientEmail,
        emailConfigId:   emailForm.emailConfigId || undefined,
        sender:          user?.username || 'System',
      });

      if (result.delivery_status === 'sent') {
        toast({ title: '✅ Email sent successfully', status: 'success', duration: 4000 });
        // Refresh the row's comm_history inline
        setTableRows(prev => prev.map(r =>
          String(r.student_id) === String(selectedRow.student_id)
            ? {
                ...r,
                comm_total: (r.comm_total || 0) + 1,
                comm_history: {
                  ...r.comm_history,
                  [emailForm.messageTypeCode]: {
                    count: ((r.comm_history?.[emailForm.messageTypeCode]?.count) || 0) + 1,
                    label: mt?.label || emailForm.messageTypeCode,
                    dates: [new Date().toISOString(), ...(r.comm_history?.[emailForm.messageTypeCode]?.dates || [])],
                  },
                },
              }
            : r
        ));
        emailModal.onClose();
      } else {
        toast({ title: '⚠️ Email delivery failed', description: result.error, status: 'error', duration: 6000 });
      }
    } catch (err) {
      toast({ title: 'Send error', description: err.response?.data?.error || err.message, status: 'error', duration: 6000 });
    } finally { setSending(false); }
  };

  // ── TanStack table columns ─────────────────────────────────────────────────
  const columnHelper = createColumnHelper();

  const columns = useMemo(() => [
    columnHelper.accessor('batch', {
      header: 'Batch',
      cell: i => <Badge colorScheme="purple" variant="subtle" fontSize="xs" borderRadius="full">{i.getValue()}</Badge>,
      size: 90,
    }),
    columnHelper.accessor('student_id', {
      header: 'Student ID',
      cell: i => <Text fontSize="xs" fontWeight="semibold" color="gray.600">{i.getValue()}</Text>,
      size: 100,
    }),
    columnHelper.accessor('student_name', {
      header: 'Student Name',
      cell: i => <Text fontSize="xs" fontWeight="bold">{i.getValue()}</Text>,
      size: 160,
    }),
    columnHelper.accessor('foundation_core', {
      header: 'Fn. Core', size: 70,
      cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('experiential_learning', {
      header: 'Exp. Learn', size: 80,
      cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('uok_fine',   { header: 'UoK Fine', size: 70, cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_global', { header: 'UoK Global', size: 80, cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_human',  { header: 'UoK Hum', size: 70, cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_phys',   { header: 'UoK Phys', size: 70, cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('uok_social', { header: 'UoK Soc', size: 70, cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text> }),
    columnHelper.accessor('sports', {
      header: 'Sports', size: 65,
      cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('value_added', {
      header: 'Val. Added', size: 75,
      cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('major', {
      header: 'Major', size: 130,
      cell: i => <Text fontSize="xs" isTruncated maxW="120px" title={i.getValue()}>{i.getValue()}</Text>,
    }),
    columnHelper.accessor('major_earned_credits', {
      header: 'Maj. Credits', size: 90,
      cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() ?? '—'}</Text>,
    }),
    columnHelper.accessor('major_core_count', {
      header: 'Maj. Core', size: 80,
      cell: i => <Text fontSize="xs" textAlign="center" fontFamily="mono">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('minor', {
      header: 'Minor', size: 130,
      cell: i => <Text fontSize="xs" isTruncated maxW="120px" title={i.getValue()}>{i.getValue()}</Text>,
    }),
    columnHelper.accessor('minor_earned_credits', {
      header: 'Min. Credits', size: 90,
      cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() ?? '—'}</Text>,
    }),
    columnHelper.accessor('minor_core_count', {
      header: 'Min. Core', size: 80,
      cell: i => <Text fontSize="xs" textAlign="center" fontFamily="mono">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('cgpa', {
      header: 'CGPA', size: 70,
      cell: i => {
        const v = parseFloat(i.getValue());
        const color = isNaN(v) ? 'gray.400' : v < 5 ? 'red.500' : v < 6.5 ? 'orange.500' : 'green.600';
        return <Text fontSize="xs" textAlign="center" fontWeight="semibold" color={color}>{i.getValue() || '—'}</Text>;
      },
    }),
    columnHelper.accessor('total_earned_credits', {
      header: 'Total Credits', size: 90,
      cell: i => <Text fontSize="xs" textAlign="center">{i.getValue() || '—'}</Text>,
    }),
    columnHelper.accessor('shortfall_comment', {
      header: 'Shortfall Comment', size: 200,
      cell: i => <ShortfallCell value={i.getValue()} />,
    }),
    // ── Communication Status
    columnHelper.display({
      id: 'comm_status',
      header: 'Comm. Status',
      size: 130,
      cell: i => <CommStatusBadge history={i.row.original.comm_history} />,
    }),
    // ── Action
    columnHelper.display({
      id: 'action',
      header: 'Action',
      size: 90,
      cell: i => (
        <Button size="xs" leftIcon={<Icon as={EnvelopeIcon} boxSize={3} />}
          colorScheme="blue" variant="solid" borderRadius="full"
          onClick={() => handleOpenEmail(i.row.original)}>
          Email
        </Button>
      ),
    }),
  ], [messageTypes, emailConfigs, loadedSnaps]);

  const table = useReactTable({
    data: filteredRows,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    initialState: { pagination: { pageSize: 25 } },
  });

  const hasData = tableRows.length > 0;

  // ─── RENDER ────────────────────────────────────────────────────────────────
  return (
    <Box p={[3, 4, 6]} pt={[2, 3]} minH="100vh" bg={pageBg}>
      <Flex justify="space-between" align="flex-start" mb={5} flexWrap="wrap" gap={2}>
        <Box>
          <PageHeader
            title="Communication Dashboard"
            description="Select audit snapshots to load the student communication workspace"
          />
        </Box>
        <Tooltip label="Configure sender email accounts">
          <IconButton icon={<Icon as={Cog6ToothIcon} boxSize={5} />}
            variant="outline" borderRadius="xl" onClick={configModal.onOpen}
            aria-label="Email Settings" />
        </Tooltip>
      </Flex>

      {/* ── Snapshot Selector Card ─────────────────────────────────────────── */}
      <MotionCard bg={cardBg} border="1px solid" borderColor={borderCol}
        borderRadius="2xl" shadow="md" mb={6}
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
        <CardHeader pb={2}>
          <HStack>
            <Icon as={ClipboardDocumentListIcon} boxSize={5} color={COLORS.primary} />
            <Text fontWeight="semibold" color="gray.700">Select Audit Snapshots</Text>
          </HStack>
        </CardHeader>
        <CardBody>
          <Flex gap={3} flexWrap="wrap" align="flex-end">
            <Box flex="1" minW="260px">
              <Text fontSize="xs" color="gray.500" mb={1} fontWeight="medium">Snapshot (ID + Name)</Text>
              <Select size="sm" borderRadius="lg" value={pickValue}
                onChange={e => setPickValue(e.target.value)} placeholder="— choose snapshot —">
                {allSnapshots.map(s => (
                  <option key={s.id} value={s.id}>
                    [{s.batch}] {s.name} — {s.academic_year}
                  </option>
                ))}
              </Select>
            </Box>
            <Button size="sm" leftIcon={<Icon as={PlusIcon} boxSize={4} />}
              onClick={handleAddSnapshot} colorScheme="gray" variant="outline" borderRadius="lg">
              Add
            </Button>
            <Button size="sm" leftIcon={<Icon as={ArrowPathIcon} boxSize={4} />}
              onClick={handleLoadDashboard} colorScheme="blue" borderRadius="lg"
              isLoading={isLoading} loadingText="Loading…"
              isDisabled={selectedSnapshots.length === 0}>
              Load Dashboard
            </Button>
          </Flex>

          {/* Selected chips */}
          {selectedSnapshots.length > 0 && (
            <Wrap mt={3} spacing={2}>
              {selectedSnapshots.map(s => (
                <WrapItem key={s.id}>
                  <Tag size="sm" colorScheme="blue" borderRadius="full" variant="subtle">
                    <TagLabel>[{s.batch}] {s.name}</TagLabel>
                    <TagCloseButton onClick={() => handleRemoveSnapshot(s.id)} />
                  </Tag>
                </WrapItem>
              ))}
            </Wrap>
          )}
        </CardBody>
      </MotionCard>

      {/* ── After-load section ───────────────────────────────────────────────── */}
      <AnimatePresence>
        {hasData && (
          <MotionBox key="main-content"
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>

            {/* Summary stat cards */}
            <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4} mb={5}>
              {[
                { label: 'Total Students', value: tableRows.length, color: COLORS.primary, icon: UserGroupIcon },
                { label: 'Batches Loaded', value: batchTabs.length - 1, color: COLORS.accent, icon: ClipboardDocumentListIcon },
                { label: 'Emails Sent', value: tableRows.reduce((a, r) => a + (r.comm_total || 0), 0), color: COLORS.secondary, icon: EnvelopeIcon },
                { label: 'With Shortfalls', value: tableRows.filter(r => r.shortfall_comment).length, color: COLORS.orange, icon: ExclamationTriangleIcon },
              ].map(({ label, value, color, icon }) => (
                <MotionCard key={label} bg={cardBg} border="1px solid" borderColor={borderCol}
                  borderRadius="xl" whileHover={{ y: -3 }} transition={{ duration: 0.15 }}>
                  <CardBody py={4}>
                    <HStack spacing={3}>
                      <Box p={2} bg={`${color}18`} borderRadius="lg">
                        <Icon as={icon} boxSize={5} color={color} />
                      </Box>
                      <Box>
                        <Text fontSize="xs" color="gray.500">{label}</Text>
                        <Text fontSize="xl" fontWeight="bold" color={color}>{value}</Text>
                      </Box>
                    </HStack>
                  </CardBody>
                </MotionCard>
              ))}
            </SimpleGrid>

            {/* Batch filter tabs */}
            <Box mb={4} overflowX="auto">
              <HStack spacing={2} pb={1}>
                {batchTabs.map(batch => (
                  <Button key={batch} size="sm" borderRadius="full"
                    variant={activeBatch === batch ? 'solid' : 'outline'}
                    colorScheme={activeBatch === batch ? 'blue' : 'gray'}
                    onClick={() => setActiveBatch(batch)}
                    rightIcon={<Badge ml={1} colorScheme={activeBatch === batch ? 'whiteAlpha' : 'blue'}
                      variant={activeBatch === batch ? 'solid' : 'subtle'} borderRadius="full" fontSize="9px">
                      {batchCounts[batch] || 0}
                    </Badge>}
                    flexShrink={0}>
                    {batch === 'ALL' ? 'All Batches' : batch}
                  </Button>
                ))}
              </HStack>
            </Box>

            {/* Table card */}
            <Card bg={cardBg} border="1px solid" borderColor={borderCol} borderRadius="2xl" shadow="md">
              <CardHeader pb={2}>
                <Flex justify="space-between" align="center" flexWrap="wrap" gap={2}>
                  <Text fontWeight="semibold" color="gray.700">
                    Student Records
                    <Badge ml={2} colorScheme="blue" variant="subtle" borderRadius="full">{filteredRows.length}</Badge>
                  </Text>
                  <InputGroup size="sm" maxW="280px">
                    <InputLeftElement>
                      <Icon as={MagnifyingGlassIcon} boxSize={4} color="gray.400" />
                    </InputLeftElement>
                    <Input borderRadius="full" placeholder="Search ID, name, major…"
                      value={globalSearch} onChange={e => setGlobalSearch(e.target.value)} />
                  </InputGroup>
                </Flex>
              </CardHeader>
              <CardBody p={0}>
                {isLoading ? (
                  <Box p={6}><Spinner color="blue.500" /></Box>
                ) : (
                  <Box overflowX="auto" maxH="62vh" overflowY="auto"
                    css={{ '&::-webkit-scrollbar': { height: '6px', width: '4px' }, '&::-webkit-scrollbar-thumb': { background: '#CBD5E0', borderRadius: '4px' } }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
                      <thead>
                        {table.getHeaderGroups().map(hg => (
                          <tr key={hg.id}>
                            {hg.headers.map(header => (
                              <th key={header.id}
                                onClick={header.column.getToggleSortingHandler()}
                                style={{
                                  padding: '10px 12px', textAlign: 'left', fontSize: '11px', fontWeight: 700,
                                  color: COLORS.textSecondary, whiteSpace: 'nowrap', cursor: 'pointer',
                                  borderBottom: `2px solid ${COLORS.border}`,
                                  background: tableHead,
                                  position: 'sticky', top: 0, zIndex: 5,
                                  minWidth: header.column.columnDef.size,
                                }}>
                                {flexRender(header.column.columnDef.header, header.getContext())}
                                {header.column.getIsSorted() === 'asc' ? ' ↑' : header.column.getIsSorted() === 'desc' ? ' ↓' : ''}
                              </th>
                            ))}
                          </tr>
                        ))}
                      </thead>
                      <tbody>
                        {table.getRowModel().rows.length === 0 ? (
                          <tr>
                            <td colSpan={columns.length} style={{ textAlign: 'center', padding: '32px', color: COLORS.textSecondary, fontSize: '13px' }}>
                              No students found for the current filter.
                            </td>
                          </tr>
                        ) : table.getRowModel().rows.map((row, idx) => (
                          <motion.tr key={row.id}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: Math.min(idx * 0.01, 0.3) }}
                            style={{ borderBottom: `1px solid ${COLORS.border}`, background: row.original.comm_total > 0 ? 'rgba(59,130,246,0.03)' : 'transparent' }}>
                            {row.getVisibleCells().map(cell => (
                              <td key={cell.id} style={{ padding: '9px 12px', verticalAlign: 'middle' }}>
                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                              </td>
                            ))}
                          </motion.tr>
                        ))}
                      </tbody>
                    </table>
                  </Box>
                )}

                {/* Pagination */}
                {hasData && (
                  <Flex justify="space-between" align="center" px={4} py={3} borderTop="1px solid" borderColor={borderCol}>
                    <Text fontSize="xs" color="gray.500">
                      Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()} · {filteredRows.length} students
                    </Text>
                    <HStack spacing={1}>
                      <IconButton icon={<Icon as={ChevronLeftIcon} boxSize={4} />} size="xs" variant="outline"
                        onClick={() => table.previousPage()} isDisabled={!table.getCanPreviousPage()} aria-label="Prev" />
                      <IconButton icon={<Icon as={ChevronRightIcon} boxSize={4} />} size="xs" variant="outline"
                        onClick={() => table.nextPage()} isDisabled={!table.getCanNextPage()} aria-label="Next" />
                    </HStack>
                  </Flex>
                )}
              </CardBody>
            </Card>
          </MotionBox>
        )}
      </AnimatePresence>

      {/* ── Email Modal ──────────────────────────────────────────────────────── */}
      <Modal isOpen={emailModal.isOpen} onClose={emailModal.onClose} size="2xl" scrollBehavior="inside">
        <ModalOverlay backdropFilter="blur(4px)" />
        <ModalContent borderRadius="2xl">
          <ModalHeader borderBottom="1px solid" borderColor={borderCol} pb={3}>
            <VStack align="start" spacing={0}>
              <HStack>
                <Icon as={EnvelopeIcon} boxSize={5} color={COLORS.primary} />
                <Text fontSize="lg" fontWeight="bold">Compose Email</Text>
              </HStack>
              {selectedRow && (
                <HStack mt={1} spacing={2} flexWrap="wrap">
                  <Text fontSize="sm" color="gray.600" fontWeight="medium">{selectedRow.student_name}</Text>
                  <Badge colorScheme="gray" variant="subtle" fontSize="xs">{selectedRow.student_id}</Badge>
                  <Badge colorScheme="purple" variant="subtle" fontSize="xs">{selectedRow.batch}</Badge>
                  {selectedRow.comm_total > 0 && (
                    <Badge colorScheme="blue" variant="solid" fontSize="xs" borderRadius="full">
                      {selectedRow.comm_total} prior email{selectedRow.comm_total > 1 ? 's' : ''}
                    </Badge>
                  )}
                </HStack>
              )}
            </VStack>
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody py={4}>
            {/* History dashboard */}
            {historyLoading
              ? <HStack mb={4}><Spinner size="sm" /><Text fontSize="sm" color="gray.500">Loading history…</Text></HStack>
              : studentHistory && <HistoryDashboard history={studentHistory.byType} logs={studentHistory.logs} />
            }

            <VStack spacing={4} align="stretch">
              {/* Sender config */}
              {emailConfigs.length > 1 && (
                <FormControl>
                  <FormLabel fontSize="sm" color="gray.600">Sender Account</FormLabel>
                  <Select size="sm" borderRadius="lg" value={emailForm.emailConfigId}
                    onChange={e => setEmailForm(p => ({ ...p, emailConfigId: e.target.value }))}>
                    {emailConfigs.filter(c => c.is_active).map(c => (
                      <option key={c.id} value={c.id}>
                        {c.label} ({c.email_user}){c.is_default ? ' ✓ Default' : ''}
                      </option>
                    ))}
                  </Select>
                </FormControl>
              )}

              {/* Message type */}
              <FormControl isRequired>
                <FormLabel fontSize="sm" color="gray.600">Message Type</FormLabel>
                <Select size="sm" borderRadius="lg" value={emailForm.messageTypeCode}
                  onChange={e => handleMessageTypeChange(e.target.value)}
                  placeholder="— select message type —">
                  {messageTypes.map(mt => (
                    <option key={mt.code} value={mt.code}>{mt.label} ({mt.code})</option>
                  ))}
                </Select>
              </FormControl>

              {/* Recipient email */}
              <FormControl isRequired>
                <FormLabel fontSize="sm" color="gray.600">Recipient Email</FormLabel>
                <Input size="sm" borderRadius="lg" type="email" placeholder="student@example.com"
                  value={emailForm.recipientEmail}
                  onChange={e => setEmailForm(p => ({ ...p, recipientEmail: e.target.value }))} />
              </FormControl>

              {emailForm.messageTypeCode && (
                <>
                  {/* Shortfall notice */}
                  {selectedRow?.shortfall_comment && (
                    <Alert status="info" borderRadius="lg" fontSize="xs" py={2}>
                      <AlertIcon boxSize={4} />
                      <AlertDescription>
                        Shortfall details have been auto-injected into the email body.
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Subject */}
                  <FormControl isRequired>
                    <FormLabel fontSize="sm" color="gray.600">Subject</FormLabel>
                    <Input size="sm" borderRadius="lg" value={emailForm.subject}
                      onChange={e => setEmailForm(p => ({ ...p, subject: e.target.value }))} />
                  </FormControl>

                  {/* Body */}
                  <FormControl isRequired>
                    <FormLabel fontSize="sm" color="gray.600">Message Body</FormLabel>
                    <Textarea size="sm" borderRadius="lg" rows={14} fontFamily="mono" fontSize="xs"
                      value={emailForm.body}
                      onChange={e => setEmailForm(p => ({ ...p, body: e.target.value }))} />
                  </FormControl>
                </>
              )}
            </VStack>
          </ModalBody>
          <ModalFooter borderTop="1px solid" borderColor={borderCol} gap={2}>
            <Button size="sm" variant="ghost" onClick={emailModal.onClose}>Cancel</Button>
            <Button size="sm" colorScheme="blue" leftIcon={<Icon as={EnvelopeIcon} boxSize={4} />}
              onClick={handleSendEmail} isLoading={sending} loadingText="Sending…"
              isDisabled={!emailForm.messageTypeCode || !emailForm.recipientEmail || !emailForm.subject}>
              Send Email
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* ── Email Config Modal ───────────────────────────────────────────────── */}
      <EmailConfigModal isOpen={configModal.isOpen} onClose={() => {
        configModal.onClose();
        communicationService.getEmailConfigs().then(setEmailConfigs).catch(console.error);
      }} />
    </Box>
  );
}
