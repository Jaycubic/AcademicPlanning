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
  it('requires both academic-year inputs before creating a cycle', async () => {
    const onCreate = vi.fn();
    renderDialog({ onCreate });

    fireEvent.change(screen.getByLabelText('Planning academic year'), { target: { value: ' ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create cycle' }));

    expect(await screen.findByText('Enter both the planning year and the Annexure year.')).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('creates a V2 cycle with the selected academic years and prior cycle', async () => {
    const onCreate = vi.fn().mockResolvedValue({});
    renderDialog({
      cycles: [{ id: 12, academic_year: 'AY 2026-27' }],
      onCreate,
    });

    fireEvent.change(screen.getByLabelText('Planning academic year'), { target: { value: 'AY 2027-28' } });
    fireEvent.change(screen.getByLabelText('Annexure academic year'), { target: { value: 'AY 2026-27' } });
    fireEvent.change(screen.getByLabelText('Prior planning cycle'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create cycle' }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledWith({
      academic_year: 'AY 2027-28',
      annexure_academic_year: 'AY 2026-27',
      prior_cycle_id: 12,
      workflow_version: 2,
    }));
  });
});
