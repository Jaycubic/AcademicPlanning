import { ChakraProvider } from '@chakra-ui/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SetupStage from '../SetupStage';

const { getSetup, updateSetup } = vi.hoisted(() => ({
  getSetup: vi.fn(),
  updateSetup: vi.fn(),
}));

vi.mock('../../../../../services/planning/setupService', () => ({
  setupService: { getSetup, updateSetup },
}));

function renderSetup() {
  return render(
    <ChakraProvider>
      <SetupStage cycle={{ id: 1, academic_year: 'AY 2027-28' }} stage={{ status: 'IN_PROGRESS' }} />
    </ChakraProvider>
  );
}

describe('SetupStage', () => {
  beforeEach(() => {
    getSetup.mockReset();
    updateSetup.mockReset();
  });

  it('shows batch scope, negative cross-listing, and readiness without a Course Rules tab', async () => {
    getSetup.mockResolvedValue({
      data: {
        academic_year: 'AY 2027-28',
        scope: {
          in_scope: [{ batch: 'UGLE2026', total_students: 853, with_major: 846, without_major: 7 }],
          selected_batches: ['UGLE2026'],
          missing_annexure: [{ batch: 'BDES2023', total_students: 27 }],
          missing_students: [],
        },
        attributeRules: { mandatory: ['Core'], elective: ['Elective'] },
        readiness: [{
          code: 'UNDECLARED_STUDENTS',
          title: 'Students Without Declared Major',
          severity: 'WARNING',
          message: '7 students need review.',
          sample: ['S1 - Student (UGLE2026)'],
        }],
      },
    });
    renderSetup();

    expect(await screen.findByText('UGLE2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select all eligible' })).toBeEnabled();

    expect(screen.getByRole('tab', { name: /Negative Cross-Listing/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Course rules/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Data readiness/ }));
    expect(screen.getByText('Students Without Declared Major')).toBeInTheDocument();
    const examplesButton = screen.getByRole('button', { name: /View examples/ });
    expect(examplesButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(examplesButton);
    expect(screen.getByText('S1 - Student (UGLE2026)')).toBeInTheDocument();
  });

  it('saves batch scope without overwriting backend course-rule defaults', async () => {
    getSetup.mockResolvedValue({
      data: {
        scope: {
          in_scope: [{ batch: 'UGLE2026', total_students: 853, with_major: 846, without_major: 7 }],
          selected_batches: ['UGLE2026'],
          missing_annexure: [],
          missing_students: [],
        },
        attributeRules: { mandatory: ['Core'], elective: ['Elective'] },
        readiness: [],
      },
    });
    updateSetup.mockResolvedValue({ data: { scope: { selected_batches: ['UGLE2026'] } } });
    renderSetup();

    fireEvent.click(await screen.findByRole('button', { name: 'Save setup' }));
    await waitFor(() => {
      expect(updateSetup).toHaveBeenCalledWith(1, {
        batches: ['UGLE2026'],
        excludeCompleted: true,
      });
    });
  });

  it('shows a helpful wait message while a large batch dataset is loading', async () => {
    let finishLoading;
    getSetup.mockReturnValue(new Promise((resolve) => {
      finishLoading = resolve;
    }));
    renderSetup();

    expect(await screen.findByText('Preparing your planning batches')).toBeInTheDocument();
    expect(screen.getByText('Please wait while we load the eligible batches.')).toBeInTheDocument();

    finishLoading({
      data: {
        scope: {
          in_scope: [{ batch: 'UGLE2026', total_students: 853, with_major: 846, without_major: 7 }],
          selected_batches: ['UGLE2026'],
          missing_annexure: [],
          missing_students: [],
        },
        attributeRules: { mandatory: [], elective: [] },
        readiness: [],
      },
    });
    expect(await screen.findByText('UGLE2026')).toBeInTheDocument();
  });

  it('explains why selecting batches is disabled when none are eligible', async () => {
    getSetup.mockResolvedValue({
      data: {
        academic_year: 'AY 2027-28',
        scope: {
          in_scope: [],
          selected_batches: [],
          missing_annexure: [{ batch: 'BDES2023', total_students: 27 }],
          missing_students: [],
        },
        attributeRules: { mandatory: [], elective: [] },
        readiness: [],
      },
    });
    renderSetup();

    expect(await screen.findByText('No eligible batches found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select all eligible' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Batches excluded from selection/ }));
    await waitFor(() => expect(screen.getByText('27 students · no Annexure courses')).toBeInTheDocument());
  });

  it('revalidates latest data and provides the full readiness preview', async () => {
    getSetup
      .mockResolvedValueOnce({
        data: {
          academic_year: '2027-28',
          scope: { in_scope: [], selected_batches: [], missing_annexure: [], missing_students: [] },
          attributeRules: { mandatory: [], elective: [] },
          readiness: [],
        },
      })
      .mockResolvedValueOnce({
        data: {
          academic_year: '2027-28',
          scope: { in_scope: [], selected_batches: [], missing_annexure: [], missing_students: [] },
          attributeRules: { mandatory: [], elective: [] },
          readiness: [{
            code: 'UNMATCHED_AREA',
            title: 'Annexure Areas With No Matching Major/Minor',
            severity: 'WARNING',
            count: 12,
            message: '12 Annexure Area values need review.',
            sample: ['Area 1'],
            items: Array.from({ length: 12 }, (_, index) => `Area ${index + 1}`),
          }],
        },
      });
    renderSetup();

    fireEvent.click(await screen.findByRole('tab', { name: /Data readiness/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Validate latest data' }));
    expect(await screen.findByText('Annexure Areas With No Matching Major/Minor')).toBeInTheDocument();
    expect(getSetup).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Preview all records (12)' }));
    expect(screen.getByText('Area 12')).toBeInTheDocument();
  });
});
