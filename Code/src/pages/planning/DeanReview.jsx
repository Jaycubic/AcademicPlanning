// src/pages/planning/DeanReview.jsx
// Phase 8 — Full implementation replacing P7 stub
import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box, useToast, useDisclosure, Text, Alert, AlertIcon, HStack, Button,
  Select, VStack, Badge,
} from '@chakra-ui/react';

import { PageShell } from '../../components/planning/PageShell';
import { PlanningGuard } from '../../components/planning/PlanningGuard';
import { EmptyState } from '../../components/planning/EmptyState';

// Review components (Phase 8)
import { ReviewStats } from '../../components/planning/review/ReviewStats';
import { SubmissionsTable } from '../../components/planning/review/SubmissionsTable';
import { ReviewDrawer } from '../../components/planning/review/ReviewDrawer';
import { ReturnModal } from '../../components/planning/review/ReturnModal';
import { ApproveDialog } from '../../components/planning/review/ApproveDialog';

// Hooks & services
import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery';
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle';
import { usePlanningScope } from '../../hooks/planning/usePlanningScope';
import { cycleService } from '../../services/planning/cycleService';
import { workflowService } from '../../services/planning/workflowService';
import { lookupService } from '../../services/planning/lookupService';

import { ClipboardDocumentCheckIcon, BellIcon } from '@heroicons/react/24/outline';

export default function DeanReview() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const cycleId = searchParams.get('cycle') ? Number(searchParams.get('cycle')) : null;
  const schoolParam = searchParams.get('school') ? Number(searchParams.get('school')) : null;

  const [selectedCycleId, setSelectedCycleId] = useState(cycleId);
  const [selectedSchoolId, setSelectedSchoolId] = useState(schoolParam);
  const [submissions, setSubmissions] = useState([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [activeSubmission, setActiveSubmission] = useState(null);
  const [isActioning, setIsActioning] = useState(null);
  const [allSchools, setAllSchools] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());

  const { data: rawCycles, isLoading: cyclesLoading } = usePlanningQuery(
    'cycles', () => cycleService.list().then((r) => r?.data ?? r)
  );
  const cycles = Array.isArray(rawCycles) ? rawCycles : [];
  const { cycle } = usePlanningCycle(selectedCycleId);
  const { scope } = usePlanningScope();

  const reviewDrawer = useDisclosure();
  const tableReturnModal = useDisclosure();
  const tableApproveDialog = useDisclosure();
  const [tableTargetSub, setTableTargetSub] = useState(null);

  const canReview = scope?.is_admin || scope?.can?.review || (scope?.schools?.length > 0);

  // Determine available schools
  const schools = scope?.is_admin ? allSchools : (scope?.schools ?? []);

  useEffect(() => {
    if (scope?.is_admin) {
      lookupService.schools().then((r) => setAllSchools(Array.isArray(r) ? r : (r?.data ?? []))).catch(() => {});
    }
  }, [scope?.is_admin]);

  // Auto-select school for single-school users
  useEffect(() => {
    if (!scope || scope.is_admin) return;
    if (schools.length === 1 && !selectedSchoolId) {
      setSelectedSchoolId(schools[0].id);
    }
  }, [scope, schools, selectedSchoolId]);

  // Load submissions
  useEffect(() => {
    if (!selectedCycleId) return;
    setSubmissionsLoading(true);
    workflowService.submissions(selectedCycleId, { school_id: selectedSchoolId })
      .then((res) => setSubmissions(res?.data ?? []))
      .catch(() => setSubmissions([]))
      .finally(() => setSubmissionsLoading(false));
  }, [selectedCycleId, selectedSchoolId]);

  const counts = submissions.reduce((acc, s) => {
    acc.total = (acc.total ?? 0) + 1;
    const key = s.status?.toLowerCase() ?? 'open';
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});

  const allSubmitted = submissions.length > 0 && submissions.every((s) => s.status === 'SUBMITTED' || s.status === 'APPROVED');

  function refreshSubmissions() {
    workflowService.submissions(selectedCycleId, { school_id: selectedSchoolId })
      .then((res) => setSubmissions(res?.data ?? []))
      .catch(() => {});
  }

  function setCycle(id) {
    setSelectedCycleId(id);
    setSearchParams((p) => { p.set('cycle', id); return p; });
  }

  function setSchool(id) {
    setSelectedSchoolId(id ? Number(id) : null);
    setSearchParams((p) => { if (id) p.set('school', id); else p.delete('school'); return p; });
  }

  function openReview(sub) {
    setActiveSubmission(sub);
    reviewDrawer.onOpen();
  }

  async function handleReturn(deptId, note) {
    setIsActioning('return');
    try {
      await workflowService.returnBack(selectedCycleId, deptId, { note });
      toast({ status: 'info', title: 'Plan returned to HOD', duration: 4000 });
      refreshSubmissions();
    } catch (err) {
      toast({ status: 'error', title: 'Failed to return plan', description: err?.message });
    } finally {
      setIsActioning(null);
    }
  }

  async function handleApprove(deptId, { note, force, force_reason }) {
    setIsActioning('approve');
    try {
      await workflowService.approve(selectedCycleId, deptId, { note, force });
      toast({ status: 'success', title: 'Plan approved', duration: 4000 });
      refreshSubmissions();
    } catch (err) {
      toast({ status: 'error', title: 'Failed to approve', description: err?.message });
    } finally {
      setIsActioning(null);
    }
  }

  async function handleReopen(sub) {
    try {
      await workflowService.reopen(selectedCycleId, { department_id: sub.department_id });
      toast({ status: 'info', title: 'Plan reopened', duration: 4000 });
      refreshSubmissions();
    } catch (err) {
      toast({ status: 'error', title: 'Failed to reopen', description: err?.message });
    }
  }

  async function handleRemind(sub) {
    try {
      await workflowService.notify(selectedCycleId, { kind: 'REMINDER', department_ids: [sub.department_id] });
      toast({ status: 'info', title: 'Reminder sent', duration: 4000 });
    } catch (err) {
      toast({ status: 'error', title: 'Failed to send reminder', description: err?.message });
    }
  }

  async function handleRemindSelected() {
    if (!selectedIds.size) return;
    try {
      await workflowService.notify(selectedCycleId, { kind: 'REMINDER', department_ids: [...selectedIds] });
      toast({ status: 'info', title: `Reminder sent to ${selectedIds.size} departments`, duration: 4000 });
    } catch (err) {
      toast({ status: 'error', title: 'Failed to send reminders', description: err?.message });
    }
  }

  async function handleAdvanceToReview() {
    try {
      await cycleService.transition(selectedCycleId, { to: 'UNDER_REVIEW' });
      toast({ status: 'success', title: 'Cycle moved to Under Review', duration: 4000 });
    } catch (err) {
      toast({ status: 'error', title: 'Failed to advance cycle', description: err?.message });
    }
  }

  const nextSubmitted = submissions.find(
    (s) => s.status === 'SUBMITTED' && s.department_id !== activeSubmission?.department_id
  );

  if (!canReview) {
    return (
      <PlanningGuard require="planner">
        <PageShell title="Dean Review" subtitle="" cycles={cycles} selectedCycleId={selectedCycleId} onCycleSelect={setCycle} cycle={cycle}>
          <EmptyState
            icon={ClipboardDocumentCheckIcon}
            title="Access required"
            description="Dean review is available to school Deans and administrators."
          />
        </PageShell>
      </PlanningGuard>
    );
  }

  return (
    <PlanningGuard require="planner">
      <PageShell
        title="Dean Review"
        subtitle="Review department plans, send them back, or approve"
        cycles={cycles}
        selectedCycleId={selectedCycleId}
        onCycleSelect={setCycle}
        isLoadingCycles={cyclesLoading}
        cycle={cycle}
      >
        {/* School selector (if multiple schools) */}
        {schools.length > 1 && (
          <HStack mb={4} spacing={2}>
            <Text fontSize="sm" color="gray.600" flexShrink={0}>School:</Text>
            <Select
              size="sm"
              value={selectedSchoolId ?? ''}
              onChange={(e) => setSchool(e.target.value)}
              maxW="280px"
              borderRadius="md"
            >
              {scope?.is_admin && <option value="">All schools</option>}
              {schools.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </HStack>
        )}

        {/* Stats */}
        <ReviewStats counts={counts} isLoading={submissionsLoading} />

        {/* All-submitted banner */}
        {allSubmitted && (
          <Alert status="success" borderRadius="xl" mb={4}>
            <AlertIcon />
            <HStack justify="space-between" w="100%">
              <Text fontSize="sm">All departments have submitted.</Text>
              {scope?.is_admin && cycle?.allowed_transitions?.includes('UNDER_REVIEW') && (
                <Button size="sm" colorScheme="green" onClick={handleAdvanceToReview}>
                  Move cycle to Under Review
                </Button>
              )}
            </HStack>
          </Alert>
        )}

        {/* Toolbar: remind selected */}
        {scope?.is_admin && selectedIds.size > 0 && (
          <HStack mb={3} justify="flex-end">
            <Button
              size="sm"
              leftIcon={<BellIcon width={14} />}
              variant="outline"
              onClick={handleRemindSelected}
            >
              Remind {selectedIds.size} selected
            </Button>
          </HStack>
        )}

        {/* Submissions table */}
        {!selectedCycleId ? (
          <EmptyState
            icon={ClipboardDocumentCheckIcon}
            title="Select a cycle"
            description="Use the cycle switcher to select a planning cycle to review."
          />
        ) : (
          <SubmissionsTable
            submissions={submissions}
            isLoading={submissionsLoading}
            isAdmin={scope?.is_admin}
            selectedIds={selectedIds}
            onSelectChange={setSelectedIds}
            onReview={openReview}
            onApprove={(sub) => { setTableTargetSub(sub); tableApproveDialog.onOpen(); }}
            onReturn={(sub) => { setTableTargetSub(sub); tableReturnModal.onOpen(); }}
            onReopen={handleReopen}
            onRemind={handleRemind}
          />
        )}

        {/* Modals triggered directly from SubmissionsTable */}
        <ReturnModal
          isOpen={tableReturnModal.isOpen}
          onClose={tableReturnModal.onClose}
          departmentName={tableTargetSub?.department_name}
          isLoading={isActioning === 'return'}
          onReturn={async (note) => {
            await handleReturn(tableTargetSub?.department_id, note);
            tableReturnModal.onClose();
          }}
        />

        <ApproveDialog
          isOpen={tableApproveDialog.isOpen}
          onClose={tableApproveDialog.onClose}
          cycleId={selectedCycleId}
          departmentId={tableTargetSub?.department_id}
          departmentName={tableTargetSub?.department_name}
          isAdmin={scope?.is_admin}
          isLoading={isActioning === 'approve'}
          onApprove={async ({ note, force, forceReason }) => {
            await handleApprove(tableTargetSub?.department_id, { note, force, force_reason: forceReason });
            tableApproveDialog.onClose();
          }}
        />

        {/* Review drawer */}
        <ReviewDrawer
          isOpen={reviewDrawer.isOpen}
          onClose={reviewDrawer.onClose}
          submission={activeSubmission}
          cycleId={selectedCycleId}
          cycle={cycle}
          scope={scope}
          isAdmin={scope?.is_admin}
          onReturn={handleReturn}
          onApprove={handleApprove}
          isActioning={isActioning}
          nextDepartment={nextSubmitted}
          onReviewNext={() => {
            reviewDrawer.onClose();
            setTimeout(() => { setActiveSubmission(nextSubmitted); reviewDrawer.onOpen(); }, 200);
          }}
        />
      </PageShell>
    </PlanningGuard>
  );
}
