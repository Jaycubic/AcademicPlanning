import { ChakraProvider } from '@chakra-ui/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NewCycleDialog } from '../NewCycleDialog';

function renderDialog(props = {}) {
  return render(
    <ChakraProvider>
      <NewCycleDialog isOpen onClose={vi.fn()} onCreate={vi.fn()} {...props} />
    </ChakraProvider>
  );
}

describe('NewCycleDialog', () => {
  it('requires a strict academic year before creating a cycle', async () => {
    const onCreate = vi.fn();
    renderDialog({ onCreate });

    fireEvent.change(screen.getByLabelText('Academic year'), { target: { value: ' ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create cycle' }));

    expect(await screen.findByText('Enter the academic year exactly in YYYY-YY format, for example 2025-26.')).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('creates a V2 cycle using only the selected academic year', async () => {
    const onCreate = vi.fn().mockResolvedValue({});
    renderDialog({
      cycles: [{ id: 12, academic_year: 'AY 2026-27' }],
      onCreate,
    });

    fireEvent.change(screen.getByLabelText('Academic year'), { target: { value: '2027-28' } });
    fireEvent.change(screen.getByLabelText('Prior planning cycle'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create cycle' }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledWith({
      academic_year: '2027-28',
      annexure_academic_year: '2027-28',
      prior_cycle_id: 12,
      workflow_version: 2,
    }));
  });

  it('rejects prefixed and padded academic years', async () => {
    const onCreate = vi.fn();
    renderDialog({ onCreate });

    const yearInput = screen.getByLabelText('Academic year');
    fireEvent.change(yearInput, { target: { value: 'AY 2027-28' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create cycle' }));

    expect(await screen.findByText('Enter the academic year exactly in YYYY-YY format, for example 2025-26.')).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();

    fireEvent.change(yearInput, { target: { value: '2027-28 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create cycle' }));

    expect(await screen.findByText('Enter the academic year exactly in YYYY-YY format, for example 2025-26.')).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
  });
});
