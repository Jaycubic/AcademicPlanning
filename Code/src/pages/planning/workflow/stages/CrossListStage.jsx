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

export default function CrossListStage({ cycle, stage, onDataMutated }) {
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
      toast({
        title: 'Error updating rule status',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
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
      toast({
        title: 'Error updating bulk status',
        description: e.response?.data?.message || e.message,
        status: 'error',
        duration: 4000,
      });
    }
  };

  // Agree & continue
  const handleAgreeAndContinue = async () => {
    setIsCompleting(true);
    try {
      await workflowStageService.complete(cycleId, 'CROSSLIST', {
        note: 'Cross-listing rules reviewed and agreed by admin',
      });
      toast({
        title: 'Stage Completed',
        description: 'Cross-Listing stage agreed. Allocation stage is now unlocked!',
        status: 'success',
        duration: 4000,
      });
      onDataMutated?.();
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

  const handleExport = () => {
    const url = workflowStageService.exportUrl(cycleId, 'CROSSLIST');
    window.open(url, '_blank');
  };

  return (
    <Box p={6}>
      <VStack align="stretch" spacing={6}>
        {/* Header Bar */}
        <Flex justify="space-between" align="center" wrap="wrap" gap={4}>
          <Box>
            <Heading size="md" color="gray.800">
              Stage 2: Cross-Listing & Negative Prerequisites
            </Heading>
            <Text fontSize="sm" color="gray.500" mt={1}>
              Review academic-year-independent negative-course rules. Undergraduate rules apply
              across in-scope UG batches, while major or minor restrictions on each rule are retained.
              Conflicting courses are excluded from the same student&apos;s allocation.
            </Text>
          </Box>

          <HStack spacing={3}>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<ArrowDownTrayIcon className="h-4 w-4" />}
              onClick={handleExport}
            >
              Export
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<ArrowPathIcon className="h-4 w-4" />}
              onClick={handlePullMaster}
              isLoading={isPullingMaster}
            >
              Pull latest from sheet
            </Button>
            <Button
              size="sm"
              colorScheme="blue"
              leftIcon={<PlusIcon className="h-4 w-4" />}
              onClick={() => {
                setEditingRule(null);
                editorDrawer.onOpen();
              }}
            >
              Add Rule
            </Button>
          </HStack>
        </Flex>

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

        {/* Rules Table */}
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
        />

        {/* Bottom Agree & Continue Bar */}
        <Box
          p={4}
          bg="gray.50"
          border="1px solid"
          borderColor="gray.200"
          borderRadius="md"
        >
          <Flex justify="space-between" align="center" wrap="wrap" gap={4}>
            <Box>
              <Text fontSize="sm" fontWeight="semibold" color="gray.800">
                Stage 2 Verification
              </Text>
              <Text fontSize="xs" color="gray.500">
                Confirming rules unlocks Stage 3 (Allocation). Any later changes to rules will
                mark downstream stages stale.
              </Text>
            </Box>

            <HStack spacing={3}>
              {stage?.status === 'COMPLETED' ? (
                <HStack color="green.600" spacing={1}>
                  <CheckCircleIcon className="h-5 w-5" />
                  <Text fontSize="sm" fontWeight="bold">Stage Completed</Text>
                </HStack>
              ) : (
                <Button
                  colorScheme="green"
                  size="md"
                  onClick={handleAgreeAndContinue}
                  isLoading={isCompleting}
                >
                  I have reviewed these rules — Agree & continue
                </Button>
              )}
            </HStack>
          </Flex>
        </Box>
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
