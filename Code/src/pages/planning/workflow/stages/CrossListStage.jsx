// Code/src/pages/planning/workflow/stages/CrossListStage.jsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Box,
  Flex,
  Heading,
  Text,
  Button,
  HStack,
  VStack,
  useToast,
  useDisclosure,
  Divider,
  Alert,
  AlertIcon,
  Spinner,
} from '@chakra-ui/react';
import {
  ArrowPathIcon,
  PlusIcon,
  ArrowDownTrayIcon,
  CheckCircleIcon,
} from '@heroicons/react/24/outline';

import { crossListService } from '../../../../services/planning/crossListService';
import { workflowStageService } from '../../../../services/planning/workflowStageService';
import { RuleStatsRow } from '../../../../components/planning/workflow/crosslist/RuleStatsRow';
import { RuleTable } from '../../../../components/planning/workflow/crosslist/RuleTable';
import { RuleEditorDrawer } from '../../../../components/planning/workflow/crosslist/RuleEditorDrawer';
import { MasterDiffPanel } from '../../../../components/planning/workflow/crosslist/MasterDiffPanel';
import { notifyPlanningError } from '../../../../utils/planningToast';

export default function CrossListStage({ cycle, stage, onDataMutated, onSetupCompleted }) {
  const toast = useToast();
  const cycleId = cycle?.id;

  const scopeBatches = useMemo(() => {
    return cycle?.config?.allocation?.batches || [];
  }, [cycle]);

  const [rules, setRules] = useState([]);
  const [stats, setStats] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [filters, setFilters] = useState({});
  const [selectedIds, setSelectedIds] = useState(new Set());

  // Editor drawer
  const editorDrawer = useDisclosure();
  const [editingRule, setEditingRule] = useState(null);

  // Master diff panel
  const diffPanel = useDisclosure();
  const [masterDiff, setMasterDiff] = useState(null);
  const [isPullingMaster, setIsPullingMaster] = useState(false);

  // Stage completion state
  const [isCompleting, setIsCompleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const snapshotAttemptedForCycle = useRef(new Set());

  const fetchRules = useCallback(async () => {
    if (!cycleId) return;
    setIsLoading(true);
    try {
      const res = await crossListService.getRules(cycleId, filters);
      const data = res.data || {};
      const items = data.data || [];
      setRules(items);
      setStats(data.stats || {});

      // Snapshot only after the stage is open; the server correctly rejects edits before then.
      if (
        items.length === 0
        && ['IN_PROGRESS', 'REOPENED'].includes(stage?.status)
        && Object.values(filters).every(value => !value)
        && !snapshotAttemptedForCycle.current.has(cycleId)
      ) {
        snapshotAttemptedForCycle.current.add(cycleId);
        try {
          await crossListService.takeSnapshot(cycleId, scopeBatches);
          const recheck = await crossListService.getRules(cycleId, filters);
          setRules(recheck.data?.data || []);
          setStats(recheck.data?.stats || {});
          onDataMutated?.();
        } catch (snapErr) {
          snapshotAttemptedForCycle.current.delete(cycleId);
          toast({
            title: 'Unable to load existing cross-listing rules',
            description: snapErr.message || 'The database rules could not be copied into this planning cycle.',
            status: 'error',
            duration: 5000,
            isClosable: true,
          });
        }
      }
    } catch (e) {
      toast({
        title: 'Error loading cross-listing rules',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsLoading(false);
    }
  }, [cycleId, filters, onDataMutated, scopeBatches, stage?.status, toast]);

  useEffect(() => {
    fetchRules();
  }, [fetchRules]);

  // Pull latest from sheet
  const handlePullMaster = async () => {
    setIsPullingMaster(true);
    try {
      const res = await crossListService.pullMaster(cycleId);
      setMasterDiff(res.data?.diff || null);
      diffPanel.onOpen();
      toast({
        title: 'Checked against Master Sheet',
        description: 'Review any changes detected in the panel below',
        status: 'info',
        duration: 3000,
      });
    } catch (e) {
      toast({
        title: 'Error checking master sheet',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsPullingMaster(false);
    }
  };

  // Status changes
  const handleSetStatus = async (ruleId, newStatus) => {
    try {
      await crossListService.updateRule(cycleId, ruleId, { status: newStatus });
      toast({
        title: `Rule status updated to ${newStatus}`,
        status: 'success',
        duration: 2000,
      });
      fetchRules();
      onDataMutated?.();
    } catch (e) {
      notifyPlanningError(toast, e, 'Error updating rule status', { stageName: 'SETUP' });
    }
  };

  const handleBulkStatus = async (ruleIds, newStatus) => {
    try {
      await crossListService.bulkSetStatus(cycleId, ruleIds, newStatus);
      toast({
        title: `${ruleIds.length} rules updated to ${newStatus}`,
        status: 'success',
        duration: 2000,
      });
      setSelectedIds(new Set());
      fetchRules();
      onDataMutated?.();
    } catch (e) {
      notifyPlanningError(toast, e, 'Error updating bulk status', { stageName: 'SETUP' });
    }
  };

  // Agree & continue
  const handleAgreeAndContinue = async () => {
    setIsCompleting(true);
    try {
      await workflowStageService.complete(cycleId, 'SETUP', {
        note: 'Batch scope, data readiness, and negative cross-listing reviewed',
      });
      toast({
        title: 'Setup completed',
        description: 'Setup and negative cross-listing are complete. Allocation is now unlocked.',
        status: 'success',
        duration: 4000,
      });
      await onDataMutated?.();
      onSetupCompleted?.();
    } catch (e) {
      toast({
        title: 'Cannot complete stage',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    } finally {
      setIsCompleting(false);
    }
  };

  const handleExport = async () => {
    setIsExporting(true);
    try {
      await workflowStageService.downloadExport(cycleId, 'CROSSLIST');
    } catch (e) {
      toast({ title: 'Export failed', description: e.message, status: 'error', duration: 4000 });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Box p={0}>
      <VStack align="stretch" spacing={3}>
        <Box>
          <Heading size="sm" color="gray.800">Negative Cross-Listing</Heading>
          <Text fontSize="sm" color="gray.600" mt={1}>
            Review and resolve incompatible-course rules before completing Setup and opening Allocation.
          </Text>
        </Box>
        {/* Stats Row */}
        <RuleStatsRow stats={stats} isLoading={isLoading} />

        {/* Diff Review Panel */}
        <MasterDiffPanel
          diff={masterDiff}
          cycleId={cycleId}
          isOpen={diffPanel.isOpen}
          onClose={diffPanel.onClose}
          onApplied={() => {
            fetchRules();
            onDataMutated?.();
          }}
        />

        {/* Rules Table with integrated action toolbar */}
        <RuleTable
          rules={rules}
          isLoading={isLoading}
          scopeBatches={scopeBatches}
          filters={filters}
          onFilterChange={setFilters}
          onEditRule={(rule) => {
            setEditingRule(rule);
            editorDrawer.onOpen();
          }}
          onSetStatus={handleSetStatus}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          onBulkStatus={handleBulkStatus}
          onPullMaster={handlePullMaster}
          isPullingMaster={isPullingMaster}
          onAddRule={() => {
            setEditingRule(null);
            editorDrawer.onOpen();
          }}
        />

        <HStack justify="flex-end" pt={2}>
          <Button
            variant="outline"
            leftIcon={<ArrowDownTrayIcon className="h-4 w-4" />}
            onClick={handleExport}
            isLoading={isExporting}
          >
            Export rules
          </Button>
          {['IN_PROGRESS', 'REOPENED'].includes(stage?.status) && (
            <Button
              colorScheme="green"
              leftIcon={<CheckCircleIcon className="h-4 w-4" />}
              onClick={handleAgreeAndContinue}
              isLoading={isCompleting}
              isDisabled={isLoading}
            >
              Complete Setup
            </Button>
          )}
        </HStack>
      </VStack>

      {/* Editor Drawer */}
      <RuleEditorDrawer
        isOpen={editorDrawer.isOpen}
        onClose={editorDrawer.onClose}
        cycleId={cycleId}
        scopeBatches={scopeBatches}
        editingRule={editingRule}
        onSaved={() => {
          fetchRules();
          onDataMutated?.();
        }}
      />
    </Box>
  );
}
