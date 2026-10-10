// src/pages/planning/ReportsExport.jsx
import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Button,
  Icon,
  Box,
  useDisclosure,
  useToast,
} from '@chakra-ui/react';
import {
  ArrowDownTrayIcon,
  DocumentChartBarIcon,
} from '@heroicons/react/24/outline';

import { PageShell } from '../../components/planning/PageShell';
import { PlanningGuard } from '../../components/planning/PlanningGuard';
import { EmptyState } from '../../components/planning/EmptyState';
import { usePlanningScope } from '../../hooks/planning/usePlanningScope';
import { usePlanningQuery } from '../../hooks/planning/usePlanningQuery';
import { usePlanningCycle } from '../../hooks/planning/usePlanningCycle';
import { useExport } from '../../hooks/planning/useExport';
import { cycleService } from '../../services/planning/cycleService';
import { reportService } from '../../services/planning/reportService';
import { lookupService } from '../../services/planning/lookupService';

import { ReportsTabs, ADMIN_TABS, PLANNER_TABS } from '../../components/planning/reports/ReportsTabs';
import { SummaryTab } from '../../components/planning/reports/SummaryTab';
import { UniqueCoursesTab } from '../../components/planning/reports/UniqueCoursesTab';
import { SufficiencyTab } from '../../components/planning/reports/SufficiencyTab';
import { FacultyLoadTab } from '../../components/planning/reports/FacultyLoadTab';
import { FacultyListTab } from '../../components/planning/reports/FacultyListTab';
import { ParityTab } from '../../components/planning/reports/ParityTab';
import { TimetableReadinessTab } from '../../components/planning/reports/TimetableReadinessTab';
import { ActivityTab } from '../../components/planning/reports/ActivityTab';
import { ExportDialog } from '../../components/planning/reports/ExportDialog';

export default function ReportsExport() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const exportModal = useDisclosure();

  // Scope
  const { scope } = usePlanningScope();
  const isAdmin = !!scope?.is_admin;
  const scopeDepartments = scope?.departments || [];

  // Cycles list
  const { data: cycles = [], isLoading: cyclesLoading } = usePlanningQuery(
    'cycles',
    () => cycleService.list().then((r) => r?.data ?? r)
  );

  // Cycle selection: from query param or fallback to first cycle
  const selectedCycleId = useMemo(() => {
    const fromParam = searchParams.get('cycle');
    if (fromParam) return Number(fromParam);
    if (cycles?.length > 0) return cycles[0].id;
    return null;
  }, [searchParams, cycles]);

  const { cycle, isLoading: cycleLoading } = usePlanningCycle(selectedCycleId);

  // Tab selection
  const rawTab = searchParams.get('tab') || 'summary';
  const allowedTabs = isAdmin ? ADMIN_TABS : PLANNER_TABS;
  const activeTab = allowedTabs.some((t) => t.id === rawTab) ? rawTab : 'summary';

  function handleTabChange(newTab) {
    setSearchParams((prev) => {
      prev.set('tab', newTab);
      return prev;
    });
  }

  function handleCycleSelect(id) {
    setSearchParams((prev) => {
      prev.set('cycle', id);
      return prev;
    });
  }

  // Departments list for filters
  const [departments, setDepartments] = useState([]);
  useEffect(() => {
    lookupService.departments().then(setDepartments).catch(() => {});
  }, []);

  // Export hook
  const exportHook = useExport(selectedCycleId);

  // Data fetching states
  const [schoolData, setSchoolData] = useState(null);
  const [deptData, setDeptData] = useState(null);
  const [uniqueSummary, setUniqueSummary] = useState(null);
  const [sufficiencyData, setSufficiencyData] = useState(null);
  const [includeEmptySufficiency, setIncludeEmptySufficiency] = useState(false);
  const [goldenData, setGoldenData] = useState(null);
  const [isLoadingReports, setIsLoadingReports] = useState(false);

  // Load summary and sufficiency when cycle changes
  const loadCoreReports = useCallback(async (cId) => {
    if (!cId) return;
    setIsLoadingReports(true);
    try {
      const [schRes, deptRes, uniqRes, suffRes] = await Promise.all([
        reportService.summarySchool(cId).catch(() => null),
        reportService.summaryDepartment(cId).catch(() => null),
        reportService.uniqueCourses(cId, { detail: false }).catch(() => null),
        reportService.sufficiency(cId, { include_empty: includeEmptySufficiency }).catch(() => null),
      ]);

      if (schRes?.data) setSchoolData(schRes.data);
      else if (schRes?.rows) setSchoolData(schRes);

      if (deptRes?.data) setDeptData(deptRes.data);
      else if (deptRes?.rows) setDeptData(deptRes);

      if (uniqRes?.data) setUniqueSummary(uniqRes.data);
      else if (uniqRes?.rows) setUniqueSummary(uniqRes);

      if (suffRes?.data) setSufficiencyData(suffRes.data);
      else if (suffRes?.rows) setSufficiencyData(suffRes);
    } catch (err) {
      console.error('[ReportsExport] Failed loading core reports:', err);
    } finally {
      setIsLoadingReports(false);
    }
  }, [includeEmptySufficiency]);

  // Load golden baseline parity if baseline cycle
  const loadGoldenParity = useCallback(async (cId) => {
    if (!cId) return;
    try {
      const res = await reportService.parity(cId);
      if (res?.data) {
        setGoldenData(res.data);
      }
    } catch {
      /* ignore if not baseline */
    }
  }, []);

  useEffect(() => {
    if (selectedCycleId) {
      loadCoreReports(selectedCycleId);
    }
  }, [selectedCycleId, loadCoreReports]);

  useEffect(() => {
    if (selectedCycleId && cycle?.is_baseline) {
      loadGoldenParity(selectedCycleId);
    } else {
      setGoldenData(null);
    }
  }, [selectedCycleId, cycle?.is_baseline, loadGoldenParity]);

  // Cycle status check for non-admins (available once sectioned)
  const cycleStatus = cycle?.status;
  const isAvailableStatus = ['SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED'].includes(cycleStatus);
  const showEmptyStateForNonAdmin = !isAdmin && !cycle?.is_baseline && !isAvailableStatus;

  return (
    <PlanningGuard require="planner">
      <PageShell
        title="Reports & Export"
        subtitle="The planning workbook, computed live"
        cycles={cycles}
        selectedCycleId={selectedCycleId}
        onCycleSelect={handleCycleSelect}
        cycle={cycle}
        isLoadingCycles={cyclesLoading || cycleLoading}
        actions={
          <Button
            colorScheme="blue"
            leftIcon={<Icon as={ArrowDownTrayIcon} />}
            onClick={exportModal.onOpen}
            isDisabled={!selectedCycleId}
          >
            Export to Excel
          </Button>
        }
      >
        {/* If non-admin and cycle is before FACULTY_ENTRY */}
        {showEmptyStateForNonAdmin ? (
          <EmptyState
            icon={DocumentChartBarIcon}
            title="Reports Unavailable"
            description="Reports are available once the planning cycle opens for faculty entry."
          />
        ) : (
          <Box>
            {/* Tabs */}
            <ReportsTabs
              activeTab={activeTab}
              onTabChange={handleTabChange}
              isAdmin={isAdmin}
              scopeDepartments={scopeDepartments}
            />

            {/* Tab: Summary */}
            {activeTab === 'summary' && (
              <SummaryTab
                cycleId={selectedCycleId}
                cycle={cycle}
                schoolData={schoolData}
                deptData={deptData}
                goldenData={goldenData}
                isLoading={isLoadingReports}
                isAdmin={isAdmin}
                scopeDepartments={scopeDepartments}
                onSelectTab={handleTabChange}
              />
            )}

            {/* Tab: Unique Courses (Admin only) */}
            {activeTab === 'unique-courses' && isAdmin && (
              <UniqueCoursesTab
                cycleId={selectedCycleId}
                summaryData={uniqueSummary}
                totalSections={deptData?.total?.sections || 0}
                isLoading={isLoadingReports}
              />
            )}

            {/* Tab: Faculty Sufficiency */}
            {activeTab === 'sufficiency' && (
              <SufficiencyTab
                data={sufficiencyData}
                includeEmpty={includeEmptySufficiency}
                onToggleIncludeEmpty={(val) => setIncludeEmptySufficiency(val)}
                isAdmin={isAdmin}
                isLoading={isLoadingReports}
              />
            )}

            {/* Tab: Faculty Load */}
            {activeTab === 'faculty-load' && (
              <FacultyLoadTab
                cycleId={selectedCycleId}
                isAdmin={isAdmin}
                departments={departments}
              />
            )}

            {/* Tab: Faculty List (Admin only) */}
            {activeTab === 'faculty-list' && isAdmin && (
              <FacultyListTab
                cycleId={selectedCycleId}
                departments={departments}
              />
            )}

            {/* Tab: Parity (Admin only) */}
            {activeTab === 'parity' && isAdmin && (
              <ParityTab
                cycleId={selectedCycleId}
                cycle={cycle}
                cycles={cycles}
                goldenData={goldenData}
                isLoadingGolden={isLoadingReports}
                onRefreshGolden={() => loadGoldenParity(selectedCycleId)}
              />
            )}

            {/* Tab: Timetable Readiness (Admin only) */}
            {activeTab === 'timetable' && isAdmin && (
              <TimetableReadinessTab
                cycleId={selectedCycleId}
                cycle={cycle}
              />
            )}

            {/* Tab: Activity (Admin only) */}
            {activeTab === 'activity' && isAdmin && (
              <ActivityTab cycleId={selectedCycleId} />
            )}
          </Box>
        )}

        {/* Export Modal Dialog */}
        <ExportDialog
          isOpen={exportModal.isOpen}
          onClose={exportModal.onClose}
          cycleId={selectedCycleId}
          cycle={cycle}
          isAdmin={isAdmin}
          departments={departments}
          exportHook={exportHook}
        />
      </PageShell>
    </PlanningGuard>
  );
}
