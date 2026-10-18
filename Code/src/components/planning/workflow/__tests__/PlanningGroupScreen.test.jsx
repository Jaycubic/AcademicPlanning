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

vi.mock('../../../../pages/planning/workflow/stages/SetupStage', () => ({
  default: () => <div>SetupStageMock</div>,
}));

vi.mock('../../../../pages/planning/workflow/stages/CrossListStage', () => ({
  default: () => <div>CrossListStageMock</div>,
}));

vi.mock('../../../../pages/planning/workflow/stages/AllocationStage', () => ({
  default: () => <div>AllocationStageMock</div>,
}));

vi.mock('../../../../pages/planning/workflow/stages/CourseReviewStage', () => ({
  default: () => <div>CourseReviewStageMock</div>,
}));

vi.mock('../../../../pages/planning/workflow/stages/ElectivesStage', () => ({
  default: () => <div>ElectivesStageMock</div>,
}));

vi.mock('../../../../pages/planning/workflow/stages/CapacityStage', () => ({
  CapacityStage: () => <div>CapacityStageMock</div>,
}));

vi.mock('../../../../pages/planning/workflow/stages/SectioningStage', () => ({
  default: () => <div>BuildStageMock</div>,
}));

vi.mock('../../../../pages/planning/workflow/stages/FacultyStage', () => ({
  default: () => <div>BuildStageMock</div>,
}));

vi.mock('../../../../pages/planning/workflow/stages/FinalStage', () => ({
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
  CycleBar: () => <div>CycleBar</div>,
}));

vi.mock('../NewCycleDialog', () => ({
  NewCycleDialog: ({ isOpen, onCreate }) => (
    isOpen
      ? <button onClick={() => onCreate({ academic_year: 'AY 2027-28', workflow_version: 2 })}>Confirm test cycle</button>
      : null
  ),
}));

vi.mock('../StageHeader', () => ({
  StageHeader: () => <div>StageHeader</div>,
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
        { stage_key: 'ALLOCATION', status: 'NOT_STARTED' },
        { stage_key: 'COURSE_REVIEW', status: 'NOT_STARTED' },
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
