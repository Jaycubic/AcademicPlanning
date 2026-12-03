// src/pages/AuditCommunicationDashboard.jsx
// Enterprise Academic Intervention CRM — thin orchestrator.
// v4: Drawers replaced with Modals, XLSX export wired, student photos.
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Box, Flex, HStack, Text, Icon, IconButton, Button, Tooltip,
  useDisclosure, useToast,
} from '@chakra-ui/react';
import { Cog6ToothIcon } from '@heroicons/react/24/outline';

import { communicationService } from '../services/communicationService';

import SnapshotToolbar    from '../components/communication/SnapshotToolbar';
import KPIBar             from '../components/communication/KPIBar';
import FilterSidebar      from '../components/communication/FilterSidebar';
import StudentGrid        from '../components/communication/StudentGrid';
import EmailComposerModal from '../components/communication/EmailComposerModal';
import EmailConfigModal   from '../components/communication/EmailConfigModal';
import StudentProfileModal from '../components/communication/StudentProfileModal';

// ─── Default filter state ─────────────────────────────────────────────────────
const DEFAULT_FILTERS = { batch: 'ALL', commStatus: 'ALL', risk: 'ALL' };

// ─── Apply sidebar filters ───────────────────────────────────────────────────
function applyFilters(rows, filters) {
  let out = rows;
  if (filters.batch !== 'ALL') {
    out = out.filter(r => r.batch === filters.batch);
  }
  if (filters.commStatus === 'CONTACTED') {
    out = out.filter(r => (r.comm_total || 0) > 0);
  } else if (filters.commStatus === 'AWAITING_ACTION') {
    out = out.filter(r => {
      const needsAction = !!r.shortfall_comment || parseFloat(r.cgpa) < 5.0;
      return needsAction && (r.comm_total || 0) === 0;
    });
  } else if (filters.commStatus === 'MULTIPLE') {
    out = out.filter(r => (r.comm_total || 0) > 1);
  }
  if (filters.risk === 'HAS_SHORTFALL') out = out.filter(r => !!r.shortfall_comment);
  if (filters.risk === 'CGPA_SEVERE')   out = out.filter(r => parseFloat(r.cgpa) < 5.0);
  if (filters.risk === 'NO_MAJOR')      out = out.filter(r => r.major && (!r.major_core_count || r.major_core_count === 0));
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════════
export default function AuditCommunicationDashboard() {
  const toast         = useToast();
  const emailModal    = useDisclosure();
  const configModal   = useDisclosure();
  const profileModal  = useDisclosure();

  // ── Snapshot selection ──────────────────────────────────────────────────────
  const [allSnapshots,      setAllSnapshots]     = useState([]);
  const [selectedSnapshots, setSelectedSnapshots] = useState([]);
  const [pickValue,         setPickValue]        = useState('');
  const [isLoading,         setIsLoading]        = useState(false);

  // ── Table data ──────────────────────────────────────────────────────────────
  const [tableRows,  setTableRows]   = useState([]);
  const [loadedSnaps,setLoadedSnaps] = useState([]);

  // ── Sidebar filters ─────────────────────────────────────────────────────────
  const [filters, setFilters] = useState(DEFAULT_FILTERS);

  // ── Shared student state ─────────────────────────────────────────────────────
  const [selectedRow,      setSelectedRow]      = useState(null);
  const [studentHistory,   setStudentHistory]   = useState(null);
  const [historyLoading,   setHistoryLoading]   = useState(false);
  const [profileDefaultTab, setProfileDefaultTab] = useState(0);

  // ── Email form ────────────────────────────────────────────────────────────────
  const [messageTypes, setMessageTypes] = useState([]);
  const [emailConfigs, setEmailConfigs] = useState([]);
  const [emailForm,    setEmailForm]    = useState({
    messageTypeCode: '', recipientEmail: '', emailConfigId: '', subject: '', body: '',
  });
  const [sending, setSending] = useState(false);

  // ── Load reference data ─────────────────────────────────────────────────────
  useEffect(() => {
    communicationService.getAllSnapshots()
      .then(setAllSnapshots)
      .catch(() => toast({ title: 'Could not load snapshots', status: 'error', duration: 3000 }));
    communicationService.getMessageTypes().then(setMessageTypes).catch(console.error);
    communicationService.getEmailConfigs().then(setEmailConfigs).catch(console.error);
  }, []);

  // ── Shared history loader ───────────────────────────────────────────────────
  const loadHistory = useCallback(async (studentId) => {
    setStudentHistory(null);
    setHistoryLoading(true);
    try {
      const hist = await communicationService.getStudentHistory(studentId);
      setStudentHistory(hist);
    } catch { setStudentHistory(null); }
    finally { setHistoryLoading(false); }
  }, []);

  // ── Snapshot handlers ────────────────────────────────────────────────────────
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

  const handleRemoveSnapshot = useCallback(id => {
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
      toast({ title: 'Failed to load workspace',
        description: err.response?.data?.message || err.message, status: 'error', duration: 5000 });
    } finally { setIsLoading(false); }
  }, [selectedSnapshots, toast]);

  // ── Derived data ─────────────────────────────────────────────────────────────
  const batchTabs = useMemo(() => {
    const b = [...new Set(tableRows.map(r => r.batch))].sort();
    return ['ALL', ...b];
  }, [tableRows]);
  const batchCounts = useMemo(() => {
    const c = { ALL: tableRows.length };
    tableRows.forEach(r => { c[r.batch] = (c[r.batch] || 0) + 1; });
    return c;
  }, [tableRows]);
  const filteredRows = useMemo(() => applyFilters(tableRows, filters), [tableRows, filters]);

  // ── Open email modal ─────────────────────────────────────────────────────────
  const handleOpenEmail = useCallback(async (row) => {
    setSelectedRow(row);
    // Pick config: prefer is_default, fall back to first active — never leave empty
    const activeConfigs = emailConfigs.filter(c => c.is_active !== false);
    const defaultConfig = activeConfigs.find(c => c.is_default) || activeConfigs[0];
    setEmailForm({
      messageTypeCode: '',
      recipientEmail: row.student_email || '',  // auto-fill from DB snapshot
      emailConfigId: defaultConfig?.id || '',
      subject: '', body: '',
    });
    emailModal.onOpen();
    loadHistory(row.student_id);
  }, [emailConfigs, emailModal, loadHistory]);

  // ── Open profile modal ───────────────────────────────────────────────────────
  const handleViewProfile = useCallback((row, tab = 0) => {
    setSelectedRow(row);
    setProfileDefaultTab(tab);
    profileModal.onOpen();
    loadHistory(row.student_id);
  }, [profileModal, loadHistory]);

  const handleViewHistory = useCallback(row => handleViewProfile(row, 1), [handleViewProfile]);

  // ── Template auto-fill ────────────────────────────────────────────────────────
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
      ...p, messageTypeCode: code,
      subject: render(mt.default_subject),
      body:    render(mt.default_body),
    }));
  }, [messageTypes, selectedRow]);

  const handleFormChange = useCallback(patch => setEmailForm(p => ({ ...p, ...patch })), []);

  // ── Send email (accepts payload from EmailComposerModal) ────────────────────
  const handleSendEmail = useCallback(async ({ ccList = [], attachments = [], body = '' } = {}) => {
    if (!emailForm.subject) {
      toast({ title: 'Please enter a subject', status: 'warning', duration: 3000 }); return;
    }
    if (!selectedRow?.student_email && !emailForm.recipientEmail) {
      toast({ title: 'No recipient email on record', description: 'Re-save the snapshot to include student emails', status: 'warning', duration: 5000 }); return;
    }
    setSending(true);
    const mt   = messageTypes.find(m => m.code === emailForm.messageTypeCode);
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const snap = selectedRow?._snapshot_id || loadedSnaps[0]?.id;

    try {
      // Convert attachments (File objects) to base64
      const attachmentData = await Promise.all(
        attachments.map(file => new Promise(resolve => {
          const reader = new FileReader();
          reader.onload = () => resolve({
            filename:     file.name,
            content_type: file.type || 'application/octet-stream',
            data:         reader.result.split(',')[1], // base64
          });
          reader.readAsDataURL(file);
        }))
      );

      const result = await communicationService.sendEmail({
        studentId:        String(selectedRow.student_id),
        studentName:      selectedRow.student_name,
        batch:            selectedRow.batch,
        snapshotId:       snap,
        messageTypeCode:  emailForm.messageTypeCode,
        messageTypeLabel: mt?.label || emailForm.messageTypeCode,
        emailSubject:     emailForm.subject,
        emailBody:        body,
        emailBodyHtml:    body,  // rich HTML from contentEditable
        shortfallIncluded: !!(selectedRow.shortfall_comment),
        shortfallText:    selectedRow.shortfall_comment || '',
        recipientEmail:   selectedRow.student_email || emailForm.recipientEmail,
        cc:               ccList,
        emailConfigId:    emailForm.emailConfigId || undefined,
        sender:           user?.username || 'System',
        attachments:      attachmentData.length > 0 ? attachmentData : undefined,
      });

      // Rust returns delivery_status:"pending" + success:true immediately —
      // SMTP is spawned async (fire-and-forget). Treat pending/sent + success
      // as a successful dispatch; only show error if success is explicitly false.
      const dispatched = result.success === true ||
                         result.delivery_status === 'sent' ||
                         result.delivery_status === 'pending';
      if (dispatched) {
        toast({ title: '✅ Email dispatched successfully', status: 'success', duration: 4000 });
        setTableRows(prev => prev.map(r =>
          String(r.student_id) === String(selectedRow.student_id)
            ? { ...r, comm_total: (r.comm_total || 0) + 1 }
            : r
        ));
        emailModal.onClose();
      } else {
        toast({ title: '⚠️ Delivery failed', description: result.error || 'Unknown error from mail service', status: 'error', duration: 6000 });
      }
    } catch (err) {
      toast({ title: 'Send error', description: err.response?.data?.message || err.response?.data?.error || err.message, status: 'error', duration: 6000 });
    } finally { setSending(false); }
  }, [emailForm, messageTypes, selectedRow, loadedSnaps, emailModal, toast]);

  // ── Export ────────────────────────────────────────────────────────────────────
  const handleExport = useCallback(() => {
    if (loadedSnaps.length === 0) {
      toast({ title: 'Load a workspace first', status: 'warning', duration: 3000 }); return;
    }
    communicationService.exportGrid(loadedSnaps.map(s => s.id));
  }, [loadedSnaps, toast]);

  const hasData = tableRows.length > 0;

  return (
    <Box minH="100vh" bg="#F1F5F9" px={[3, 4, 5]} pt={[3, 4]} pb={6}>

      {/* Zone 1: Header */}
      <Flex justify="space-between" align="flex-start" mb={3} flexWrap="wrap" gap={2}>
        <Box>
          <Text fontSize="22px" fontWeight={800} color="#0F172A" letterSpacing="-0.01em">
            Academic Intervention Dashboard
          </Text>
          <Text fontSize="13px" color="#64748B" mt="2px">
            Load audit snapshots · right-click any student row for actions
          </Text>
        </Box>
        <HStack spacing={2}>
          <Tooltip label="Configure SMTP sender accounts" hasArrow>
            <IconButton icon={<Icon as={Cog6ToothIcon} boxSize={5} />}
              variant="outline" size="sm" borderRadius="6px"
              borderColor="#CBD5E1" color="#64748B" bg="white"
              onClick={configModal.onOpen} aria-label="Email Settings"
              _hover={{ bg: '#F8FAFC' }} />
          </Tooltip>
        </HStack>
      </Flex>

      {/* Zone 2: Snapshot toolbar */}
      <SnapshotToolbar
        allSnapshots={allSnapshots}
        selectedSnapshots={selectedSnapshots}
        pickValue={pickValue}
        onPickChange={setPickValue}
        onAdd={handleAddSnapshot}
        onRemove={handleRemoveSnapshot}
        onLoad={handleLoadDashboard}
        isLoading={isLoading}
      />

      {/* Zone 3 + 4: KPI strip + split workspace */}
      {hasData && (
        <>
          <KPIBar rows={tableRows} batchCount={batchTabs.length - 1} />
          <Flex gap={3} align="flex-start">
            <FilterSidebar
              batches={batchTabs}
              batchCounts={batchCounts}
              filters={filters}
              onFilterChange={setFilters}
              rows={tableRows}
            />
            <Box flex={1} minW={0}>
              <StudentGrid
                rows={filteredRows}
                onEmail={handleOpenEmail}
                onViewProfile={handleViewProfile}
                onViewHistory={handleViewHistory}
                isLoading={isLoading}
                onRefresh={handleLoadDashboard}
                onExportXlsx={handleExport}
              />
            </Box>
          </Flex>
        </>
      )}

      {/* Email composer modal — v2 Gmail-style */}
      <EmailComposerModal
        isOpen={emailModal.isOpen}
        onClose={emailModal.onClose}
        selectedRow={selectedRow}
        studentHistory={studentHistory}
        historyLoading={historyLoading}
        messageTypes={messageTypes}
        emailConfigs={emailConfigs}
        emailForm={emailForm}
        onFormChange={handleFormChange}
        sending={sending}
        onSend={handleSendEmail}
      />

      {/* Student profile modal */}
      <StudentProfileModal
        isOpen={profileModal.isOpen}
        onClose={profileModal.onClose}
        selectedRow={selectedRow}
        studentHistory={studentHistory}
        historyLoading={historyLoading}
        defaultTab={profileDefaultTab}
      />

      {/* Email config modal */}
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
