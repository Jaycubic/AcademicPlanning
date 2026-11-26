import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import PlanningGroupScreen from '../PlanningGroupScreen';

vi.mock('../../../../hooks/planning/usePlanningQuery', () => ({
  usePlanningQuery: vi.fn(),
}));

vi.mock('../../../../hooks/planning/useSelectedCycle', () => ({
  useSelectedCycle: vi.fn(),
}));

vi.mock('../../../../services/planning/workflowStageService', () => ({
  workflowStageService: {
    list: vi.fn(),
    start: vi.fn().mockResolvedValue({}),
    complete: vi.fn().mockResolvedValue({}),
    reopen: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock('../../../../services/planning/cycleService', () => ({
  cycleService: { create: vi.fn() },
}));

vi.mock('../../../../features/planning/pages/workflow/stages/SetupStage', () => ({
  default: ({ onSetupCompleted }) => (
    <button onClick={onSetupCompleted}>SetupStageMock</button>
  ),
}));

vi.mock('../../../../features/planning/pages/workflow/stages/CrossListStage', () => ({
  default: () => <div>CrossListStageMock</div>,
}));

vi.mock('../../../../features/planning/pages/workflow/stages/AllocationStage', () => ({
  default: () => <div>AllocationStageMock</div>,
}));

vi.mock('../allocation/ElectiveSelectionPanel', () => ({
  ElectiveSelectionPanel: () => <div>StudentElectivesStageMock</div>,
}));

vi.mock('../../../../features/planning/pages/workflow/stages/CourseReviewStage', () => ({
  default: () => <div>CourseReviewStageMock</div>,
}));

vi.mock('../../../../features/planning/pages/workflow/stages/ElectivesStage', () => ({
  default: () => <div>ElectivesStageMock</div>,
}));

vi.mock('../../../../features/planning/pages/workflow/stages/CapacityStage', () => ({
  CapacityStage: () => <div>CapacityStageMock</div>,
}));

vi.mock('../../../../features/planning/pages/workflow/stages/SectioningStage', () => ({
  default: () => <div>BuildStageMock</div>,
}));

vi.mock('../../../../features/planning/pages/workflow/stages/FacultyStage', () => ({
  default: () => <div>BuildStageMock</div>,
}));

vi.mock('../../../../features/planning/pages/workflow/stages/FinalStage', () => ({
  default: () => <div>BuildStageMock</div>,
}));

vi.mock('../ProgressStrip', () => ({
  default: () => <div>ProgressStrip</div>,
}));

vi.mock('../StageTabs', () => ({
  default: () => <div>StageTabs</div>,
}));

vi.mock('../StageFooter', () => ({
  default: () => <div>StageFooter</div>,
}));

vi.mock('../CycleBar', () => ({
  CycleBar: ({ stages = [] }) => (
    <div>
      CycleBar
      {stages.map((stage) => <span key={stage.stage_key}>{stage.label}</span>)}
    </div>
  ),
}));

vi.mock('../NewCycleDialog', () => ({
  NewCycleDialog: ({ isOpen, onCreate }) => (
    isOpen
      ? <button onClick={() => onCreate({ academic_year: 'AY 2027-28', workflow_version: 2 })}>Confirm test cycle</button>
      : null
  ),
}));

vi.mock('../StageHeader', () => ({
  StageHeader: ({ showComplete = true }) => (
    <div>
      StageHeader
      {showComplete && <button>Complete Stage</button>}
    </div>
  ),
}));

vi.mock('../StageGateBanner', () => ({
  StageGateBanner: () => <div>StageGateBanner</div>,
}));

vi.mock('../StageEmpty', () => ({
  StageEmpty: ({ title, action }) => <div>{title}{action}</div>,
}));

vi.mock('../StageError', () => ({
  StageError: () => <div>StageError</div>,
}));

vi.mock('../StageSkeleton', () => ({
  StageSkeleton: () => <div>StageSkeleton</div>,
}));

import { usePlanningQuery } from '../../../../hooks/planning/usePlanningQuery';
import { useSelectedCycle } from '../../../../hooks/planning/useSelectedCycle';
import { cycleService } from '../../../../services/planning/cycleService';

describe('PlanningGroupScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the real Allocation stage for the Allocate group', () => {
    const cycle = { id: 7, code: '2026A', config: { allocation: { batches: ['2026A'] } } };
    useSelectedCycle.mockReturnValue({
      cycle,
      cycles: [cycle],
      isLoading: false,
      error: null,
      setCycleId: vi.fn(),
    });
    usePlanningQuery.mockReturnValue({
      data: [
        { stage_key: 'ALLOCATION', status: 'NOT_STARTED', label: 'Core Allocation & Elective Tagging' },
        { stage_key: 'COURSE_REVIEW', status: 'NOT_STARTED' },
        { stage_key: 'ELECTIVES', status: 'NOT_STARTED', label: 'Student Electives Selection' },
        { stage_key: 'CAPACITY', status: 'NOT_STARTED', label: 'Capacity Planning' },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/planning/allocate/allocation']}>
        <Routes>
          <Route path="/planning/allocate/:stage" element={<PlanningGroupScreen group="allocate" />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('AllocationStageMock')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete Stage' })).not.toBeInTheDocument();
  });

  it('renders Student Electives as a top-level Allocate step after Course Review', () => {
    const cycle = { id: 7, code: '2026A', config: { allocation: { batches: ['2026A'] } } };
    useSelectedCycle.mockReturnValue({
      cycle,
      cycles: [cycle],
      isLoading: false,
      error: null,
      setCycleId: vi.fn(),
    });
    usePlanningQuery.mockReturnValue({
      data: [
        { stage_key: 'ALLOCATION', status: 'IN_PROGRESS', is_blocked: false },
        { stage_key: 'COURSE_REVIEW', status: 'NOT_STARTED', is_blocked: false },
        { stage_key: 'ELECTIVES', status: 'NOT_STARTED', is_blocked: false, label: 'Student Electives Selection' },
        { stage_key: 'CAPACITY', status: 'NOT_STARTED', is_blocked: false },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/planning/allocate/electives']}>
        <Routes>
          <Route path="/planning/allocate/:stage" element={<PlanningGroupScreen group="allocate" />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('StudentElectivesStageMock')).toBeInTheDocument();
    expect(screen.getByText('Student Electives Selection')).toBeInTheDocument();
  });

  it('keeps the completion action available at Capacity Planning', () => {
    const cycle = { id: 7, code: '2026A', config: { allocation: { batches: ['2026A'] } } };
    useSelectedCycle.mockReturnValue({
      cycle,
      cycles: [cycle],
      isLoading: false,
      error: null,
      setCycleId: vi.fn(),
    });
    usePlanningQuery.mockReturnValue({
      data: [
        { stage_key: 'ALLOCATION', status: 'IN_PROGRESS', is_blocked: false },
        { stage_key: 'COURSE_REVIEW', status: 'IN_PROGRESS', is_blocked: false },
        { stage_key: 'ELECTIVES', status: 'IN_PROGRESS', is_blocked: false },
        { stage_key: 'CAPACITY', status: 'IN_PROGRESS', is_blocked: false, label: 'Capacity Planning' },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/planning/allocate/capacity']}>
        <Routes>
          <Route path="/planning/allocate/:stage" element={<PlanningGroupScreen group="allocate" />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('CapacityStageMock')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Complete Stage' })).toBeInTheDocument();
  });

  it('renders the real Sectioning stage for the Build group', () => {
    const cycle = { id: 9, code: '2026B', config: { allocation: { batches: ['2026B'] } } };
    useSelectedCycle.mockReturnValue({
      cycle,
      cycles: [cycle],
      isLoading: false,
      error: null,
      setCycleId: vi.fn(),
    });

    usePlanningQuery.mockReturnValue({
      data: [
        { stage_key: 'SECTIONING', status: 'NOT_STARTED' },
        { stage_key: 'FACULTY', status: 'NOT_STARTED' },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/planning/build/sectioning']}>
        <Routes>
          <Route path="/planning/build/:stage" element={<PlanningGroupScreen group="build" />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('BuildStageMock')).toBeInTheDocument();
  });

  it('navigates to Allocation after Setup is completed', async () => {
    const cycle = { id: 7, code: '2026A' };
    useSelectedCycle.mockReturnValue({
      cycle,
      cycles: [cycle],
      isLoading: false,
      error: null,
      setCycleId: vi.fn(),
    });
    usePlanningQuery.mockReturnValue({
      data: [
        { stage_key: 'SETUP', status: 'IN_PROGRESS', is_blocked: false },
        { stage_key: 'ALLOCATION', status: 'NOT_STARTED', is_blocked: true },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    function CurrentLocation() {
      const location = useLocation();
      return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
    }

    render(
      <MemoryRouter initialEntries={['/planning/prepare/setup']}>
        <CurrentLocation />
        <Routes>
          <Route path="/planning/prepare/:stage" element={<PlanningGroupScreen group="prepare" />} />
          <Route path="/planning/allocate/:stage" element={<PlanningGroupScreen group="allocate" />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'SetupStageMock' }));
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/planning/allocate/allocation?cycle=7');
    });
  });

  it('offers cycle creation when no planning cycles exist', () => {
    useSelectedCycle.mockReturnValue({
      cycle: null,
      cycles: [],
      isLoading: false,
      error: null,
      setCycleId: vi.fn(),
      refetch: vi.fn(),
    });
    usePlanningQuery.mockReturnValue({
      data: null,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/planning/prepare']}>
        <Routes>
          <Route path="/planning/prepare" element={<PlanningGroupScreen group="prepare" />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('No active planning cycle yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create planning cycle' })).toBeInTheDocument();
  });

  it('refreshes cycles and selects the newly created cycle', async () => {
    const setCycleId = vi.fn();
    const refetchCycles = vi.fn().mockResolvedValue([]);
    useSelectedCycle.mockReturnValue({
      cycle: null,
      cycles: [],
      isLoading: false,
      error: null,
      setCycleId,
      refetch: refetchCycles,
    });
    usePlanningQuery.mockReturnValue({
      data: null,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    cycleService.create.mockResolvedValue({ data: { id: 45 } });

    function CurrentLocation() {
      const location = useLocation();
      return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
    }

    render(
      <MemoryRouter initialEntries={['/planning/prepare']}>
        <CurrentLocation />
        <Routes>
          <Route path="/planning/prepare" element={<PlanningGroupScreen group="prepare" />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Create planning cycle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm test cycle' }));

    await waitFor(() => {
      expect(cycleService.create).toHaveBeenCalledWith({
        academic_year: 'AY 2027-28',
        workflow_version: 2,
      });
      expect(refetchCycles).toHaveBeenCalled();
      expect(setCycleId).toHaveBeenCalledWith(45);
      expect(screen.getByTestId('location')).toHaveTextContent('/planning/prepare?cycle=45');
    });
  });
});
