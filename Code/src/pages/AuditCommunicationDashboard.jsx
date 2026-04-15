// src/pages/AuditCommunicationDashboard.jsx
// Enterprise Academic Intervention CRM — orchestrator.
// All business logic lives here; UI lives in components/communication/.
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Box, Flex, HStack, Text, Icon, IconButton, Tooltip,
  useDisclosure, useToast,
} from '@chakra-ui/react';
import { Cog6ToothIcon } from '@heroicons/react/24/outline';

import PageHeader from '../components/layout/PageHeader';
import { communicationService } from '../services/communicationService';

import SnapshotToolbar      from '../components/communication/SnapshotToolbar';
import KPIBar               from '../components/communication/KPIBar';
import FilterSidebar        from '../components/communication/FilterSidebar';
import StudentGrid          from '../components/communication/StudentGrid';
import EmailComposerDrawer  from '../components/communication/EmailComposerDrawer';
import EmailConfigModal     from '../components/communication/EmailConfigModal';

// ─── Default filter state ─────────────────────────────────────────────────────
const DEFAULT_FILTERS = { batch: 'ALL', commStatus: 'ALL', risk: 'ALL' };

// ─── Apply filters to raw row array ─────────────────────────────────────────
function applyFilters(rows, filters) {
  let out = rows;

  // Batch
  if (filters.batch !== 'ALL') {
    out = out.filter(r => r.batch === filters.batch);
  }

  // Comm status
  if (filters.commStatus === 'CONTACTED')     out = out.filter(r => (r.comm_total || 0) > 0);
  if (filters.commStatus === 'NOT_CONTACTED') out = out.filter(r => (r.comm_total || 0) === 0);
  if (filters.commStatus === 'MULTIPLE')      out = out.filter(r => (r.comm_total || 0) > 1);

  // Academic risk
  if (filters.risk === 'HAS_SHORTFALL') out = out.filter(r => !!r.shortfall_comment);
  if (filters.risk === 'CGPA_SEVERE')   out = out.filter(r => parseFloat(r.cgpa) < 5.0);
  if (filters.risk === 'CGPA_WARNING')  out = out.filter(r => { const v = parseFloat(r.cgpa); return v >= 5.0 && v < 6.5; });
  if (filters.risk === 'NO_MAJOR')      out = out.filter(r => r.major && (!r.major_core_count || r.major_core_count === 0));

  return out;
}

// ═══════════════════════════════════════════════════════════════════════════════
export default function AuditCommunicationDashboard() {
  const toast       = useToast();
  const emailDrawer = useDisclosure();
  const configModal = useDisclosure();

  // ── Snapshot selection ──────────────────────────────────────────────────────
  const [allSnapshots, setAllSnapshots]         = useState([]);
  const [selectedSnapshots, setSelectedSnapshots] = useState([]);
  const [pickValue, setPickValue]               = useState('');
  const [compareMode, setCompareMode]           = useState(false);
  const [isLoading, setIsLoading]               = useState(false);

  // ── Table data ──────────────────────────────────────────────────────────────
  const [tableRows, setTableRows]     = useState([]);
  const [loadedSnaps, setLoadedSnaps] = useState([]);

  // ── Sidebar filters ─────────────────────────────────────────────────────────
  const [filters, setFilters] = useState(DEFAULT_FILTERS);

  // ── Email drawer state ──────────────────────────────────────────────────────
  const [selectedRow, setSelectedRow]       = useState(null);
  const [studentHistory, setStudentHistory] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [messageTypes, setMessageTypes]     = useState([]);
  const [emailConfigs, setEmailConfigs]     = useState([]);
  const [emailForm, setEmailForm] = useState({
    messageTypeCode: '', recipientEmail: '', emailConfigId: '', subject: '', body: '',
  });
  const [sending, setSending] = useState(false);

  // ── Load reference data on mount ────────────────────────────────────────────
  useEffect(() => {
    communicationService.getAllSnapshots()
      .then(setAllSnapshots)
      .catch(() => toast({ title: 'Could not load snapshots', status: 'error', duration: 3000 }));
    communicationService.getMessageTypes().then(setMessageTypes).catch(console.error);
    communicationService.getEmailConfigs().then(setEmailConfigs).catch(console.error);
  }, []);

  // ── Snapshot handlers ───────────────────────────────────────────────────────
  const handleAddSnapshot = useCallback(() => {
    if (!pickValue) return;
    const snap = allSnapshots.find(s => s.id === pickValue);
    if (!snap) return;
    if (selectedSnapshots.find(s => s.id === snap.id)) {
      toast({ title: 'Already added', status: 'warning', duration: 2000 }); return;
    }
    setSelectedSnapshots(prev => [...prev, { id: snap.id, name: snap.name, batch: snap.batch }]);
    setPickValue('');
  }, [pickValue, allSnapshots, selectedSnapshots, toast]);

  const handleRemoveSnapshot = useCallback((id) => {
    setSelectedSnapshots(prev => prev.filter(s => s.id !== id));
  }, []);

  const handleLoadDashboard = useCallback(async () => {
    if (selectedSnapshots.length === 0) {
      toast({ title: 'Select at least one snapshot first', status: 'warning', duration: 3000 }); return;
    }
    setIsLoading(true);
    setTableRows([]);
    setFilters(DEFAULT_FILTERS);
    try {
      const { rows, snapshots } = await communicationService.getTableData(
        selectedSnapshots.map(s => s.id)
      );
      setTableRows(rows);
      setLoadedSnaps(snapshots);
      toast({ title: `Workspace loaded — ${rows.length} students`, status: 'success', duration: 3000 });
    } catch (err) {
      toast({
        title: 'Failed to load workspace',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 5000,
      });
    } finally { setIsLoading(false); }
  }, [selectedSnapshots, toast]);

  const handleRefresh = useCallback(() => handleLoadDashboard(), [handleLoadDashboard]);

  // ── Derived data for sidebar ─────────────────────────────────────────────────
  const batchTabs = useMemo(() => {
    const batches = [...new Set(tableRows.map(r => r.batch))].sort();
    return ['ALL', ...batches];
  }, [tableRows]);

  const batchCounts = useMemo(() => {
    const counts = { ALL: tableRows.length };
    tableRows.forEach(r => { counts[r.batch] = (counts[r.batch] || 0) + 1; });
    return counts;
  }, [tableRows]);

  // ── Filtered rows (sidebar + search delegated to StudentGrid) ───────────────
  const filteredRows = useMemo(() => applyFilters(tableRows, filters), [tableRows, filters]);

  // ── Open email drawer ────────────────────────────────────────────────────────
  const handleOpenEmail = useCallback(async (row) => {
    setSelectedRow(row);
    setEmailForm({
      messageTypeCode: '',
      recipientEmail:  '',
      emailConfigId:   emailConfigs.find(c => c.is_default)?.id || '',
      subject: '',
      body: '',
    });
    setStudentHistory(null);
    emailDrawer.onOpen();

    setHistoryLoading(true);
    try {
      const hist = await communicationService.getStudentHistory(row.student_id);
      setStudentHistory(hist);
    } catch { setStudentHistory(null); }
    finally { setHistoryLoading(false); }
  }, [emailConfigs, emailDrawer]);

  // ── Template auto-fill ───────────────────────────────────────────────────────
  const handleMessageTypeChange = useCallback((code) => {
    const mt = messageTypes.find(m => m.code === code);
    if (!mt || !selectedRow) { setEmailForm(p => ({ ...p, messageTypeCode: code })); return; }

    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const vars = {
      student_name:      selectedRow.student_name || '',
      batch:             selectedRow.batch || '',
      shortfall_details: selectedRow.shortfall_comment || '(No shortfall details recorded)',
      sender_name:       user?.username || 'Academic Planning Office',
    };
    const render = tpl => tpl
      ? tpl
          .replace(/\{\{student_name\}\}/g,      vars.student_name)
          .replace(/\{\{batch\}\}/g,             vars.batch)
          .replace(/\{\{shortfall_details\}\}/g, vars.shortfall_details)
          .replace(/\{\{sender_name\}\}/g,       vars.sender_name)
      : '';

    setEmailForm(p => ({
      ...p,
      messageTypeCode: code,
      subject: render(mt.default_subject),
      body:    render(mt.default_body),
    }));
  }, [messageTypes, selectedRow]);

  // ── Partial form update helper ───────────────────────────────────────────────
  const handleFormChange = useCallback((patch) => {
    setEmailForm(p => ({ ...p, ...patch }));
  }, []);

  // ── Send email ───────────────────────────────────────────────────────────────
  const handleSendEmail = useCallback(async () => {
    if (!emailForm.recipientEmail || !emailForm.subject || !emailForm.body || !emailForm.messageTypeCode) {
      toast({ title: 'Please fill all required fields', status: 'warning', duration: 3000 }); return;
    }
    setSending(true);
    const mt   = messageTypes.find(m => m.code === emailForm.messageTypeCode);
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const snap = selectedRow?._snapshot_id || loadedSnaps[0]?.id;

    try {
      const result = await communicationService.sendEmail({
        studentId:        String(selectedRow.student_id),
        studentName:      selectedRow.student_name,
        batch:            selectedRow.batch,
        snapshotId:       snap,
        messageTypeCode:  emailForm.messageTypeCode,
        messageTypeLabel: mt?.label || emailForm.messageTypeCode,
        emailSubject:     emailForm.subject,
        emailBody:        emailForm.body,
        shortfallIncluded: !!(selectedRow.shortfall_comment),
        shortfallText:    selectedRow.shortfall_comment || '',
        recipientEmail:   emailForm.recipientEmail,
        emailConfigId:    emailForm.emailConfigId || undefined,
        sender:           user?.username || 'System',
      });

      if (result.delivery_status === 'sent') {
        toast({ title: '✅ Email sent successfully', status: 'success', duration: 4000 });
        // Optimistic update — refresh badge in the grid row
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
        emailDrawer.onClose();
      } else {
        toast({ title: '⚠️ Delivery failed', description: result.error, status: 'error', duration: 6000 });
      }
    } catch (err) {
      toast({ title: 'Send error', description: err.response?.data?.error || err.message, status: 'error', duration: 6000 });
    } finally { setSending(false); }
  }, [emailForm, messageTypes, selectedRow, loadedSnaps, emailDrawer, toast]);

  const hasData = tableRows.length > 0;

  // ─── RENDER ──────────────────────────────────────────────────────────────────
  return (
    <Box minH="100vh" bg="#F1F5F9" px={[3, 4, 5]} pt={[3, 4]} pb={6}>

      {/* ── Zone 1: Header ─────────────────────────────────────────────────── */}
      <Flex justify="space-between" align="flex-start" mb={3} flexWrap="wrap" gap={2}>
        <Box>
          <Text fontSize="22px" fontWeight={800} color="#0F172A" letterSpacing="-0.01em">
            Academic Intervention Dashboard
          </Text>
          <Text fontSize="13px" color="#64748B" mt="2px">
            Load audit snapshots to manage student communication workflows
          </Text>
        </Box>
        <Tooltip label="Configure SMTP sender accounts" hasArrow>
          <IconButton
            icon={<Icon as={Cog6ToothIcon} boxSize={5} />}
            variant="outline"
            size="sm"
            borderRadius="6px"
            borderColor="#CBD5E1"
            color="#64748B"
            bg="white"
            onClick={configModal.onOpen}
            aria-label="Email Settings"
            _hover={{ bg: '#F8FAFC' }}
          />
        </Tooltip>
      </Flex>

      {/* ── Zone 2: Snapshot command toolbar ───────────────────────────────── */}
      <SnapshotToolbar
        allSnapshots={allSnapshots}
        selectedSnapshots={selectedSnapshots}
        pickValue={pickValue}
        onPickChange={setPickValue}
        onAdd={handleAddSnapshot}
        onRemove={handleRemoveSnapshot}
        onLoad={handleLoadDashboard}
        compareMode={compareMode}
        onToggleCompare={() => setCompareMode(p => !p)}
        isLoading={isLoading}
      />

      {/* ── Zone 3 + 4: KPI + split workspace ─────────────────────────────── */}
      {hasData && (
        <>
          {/* KPI strip */}
          <KPIBar rows={tableRows} batchCount={batchTabs.length - 1} />

          {/* Split workspace */}
          <Flex gap={3} align="flex-start">
            {/* Left: filter rail */}
            <FilterSidebar
              batches={batchTabs}
              batchCounts={batchCounts}
              filters={filters}
              onFilterChange={setFilters}
              rows={tableRows}
            />

            {/* Right: operations grid */}
            <Box flex={1} minW={0}>
              <StudentGrid
                rows={filteredRows}
                onEmail={handleOpenEmail}
                isLoading={isLoading}
                onRefresh={handleRefresh}
                loadedSnaps={loadedSnaps}
              />
            </Box>
          </Flex>
        </>
      )}

      {/* ── Email composer drawer ───────────────────────────────────────────── */}
      <EmailComposerDrawer
        isOpen={emailDrawer.isOpen}
        onClose={emailDrawer.onClose}
        selectedRow={selectedRow}
        studentHistory={studentHistory}
        historyLoading={historyLoading}
        messageTypes={messageTypes}
        emailConfigs={emailConfigs}
        emailForm={emailForm}
        onFormChange={handleFormChange}
        onMessageTypeChange={handleMessageTypeChange}
        sending={sending}
        onSend={handleSendEmail}
      />

      {/* ── Email config modal ──────────────────────────────────────────────── */}
      <EmailConfigModal
        isOpen={configModal.isOpen}
        onClose={() => {
          configModal.onClose();
          communicationService.getEmailConfigs().then(setEmailConfigs).catch(console.error);
        }}
      />
    </Box>
  );
}
