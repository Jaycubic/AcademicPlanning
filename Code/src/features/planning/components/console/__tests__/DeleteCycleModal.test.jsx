import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../../../../services/planning/cycleService', () => ({
  cycleService: { remove: vi.fn() },
}))

import { cycleService } from '../../../../../services/planning/cycleService'
import { DeleteCycleModal } from '../DeleteCycleModal'

const cycle = { id: 24, academic_year: '2026-27', status: 'DRAFT' }
const setup = (over = {}) => {
  const props = { isOpen: true, onClose: vi.fn(), cycle, onDeleted: vi.fn(), ...over }
  render(<ChakraProvider><DeleteCycleModal {...props} /></ChakraProvider>)
  return props
}

describe('DeleteCycleModal', () => {
  it('keeps Delete disabled until the academic year is typed exactly', () => {
    setup()
    const button = screen.getByRole('button', { name: /delete plan/i })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/type 2026-27/i), { target: { value: '2026-2' } })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/type 2026-27/i), { target: { value: '2026-27' } })
    expect(button).toBeEnabled()
  })

  it('deletes the plan and reports it', async () => {
    cycleService.remove.mockResolvedValue({ data: { id: 24, deleted: true } })
    const props = setup()
    fireEvent.change(screen.getByLabelText(/type 2026-27/i), { target: { value: '2026-27' } })
    fireEvent.click(screen.getByRole('button', { name: /delete plan/i }))
    await waitFor(() => expect(props.onDeleted).toHaveBeenCalledWith(24))
    expect(cycleService.remove).toHaveBeenCalledWith(24)
  })

  it('shows the server reason and does not report a deletion when it is blocked', async () => {
    cycleService.remove.mockRejectedValue(Object.assign(new Error('Only DRAFT plans can be deleted; this one is LOCKED.'), { status: 400, code: 'INVALID_STATUS' }))
    const props = setup()
    fireEvent.change(screen.getByLabelText(/type 2026-27/i), { target: { value: '2026-27' } })
    fireEvent.click(screen.getByRole('button', { name: /delete plan/i }))
    expect(await screen.findByText(/only draft plans can be deleted/i)).toBeInTheDocument()
    expect(props.onDeleted).not.toHaveBeenCalled()
  })
})
