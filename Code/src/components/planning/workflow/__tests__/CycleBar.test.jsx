import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import { describe, it, expect, vi } from 'vitest'
import { CycleBar } from '../CycleBar'

vi.mock('../../CycleSwitcher', () => ({ CycleSwitcher: () => <div>switcher</div> }))

const renderBar = (props = {}) => render(<ChakraProvider><CycleBar cycles={[{ id: 24 }]} selectedCycleId={24} {...props} /></ChakraProvider>)

describe('CycleBar plan actions', () => {
  it('offers Create plan instead of New cycle', () => {
    renderBar({ onNewCycle: vi.fn() })
    expect(screen.getByRole('button', { name: 'Create plan' })).toBeInTheDocument()
    expect(screen.queryByText(/new cycle/i)).toBeNull()
  })

  it('offers Delete plan and calls the handler', () => {
    const onDeleteCycle = vi.fn()
    renderBar({ onDeleteCycle })
    fireEvent.click(screen.getByRole('button', { name: 'Delete plan' }))
    expect(onDeleteCycle).toHaveBeenCalledTimes(1)
  })

  it('hides Delete plan when no handler is given', () => {
    renderBar({ onNewCycle: vi.fn() })
    expect(screen.queryByRole('button', { name: 'Delete plan' })).toBeNull()
  })
})
