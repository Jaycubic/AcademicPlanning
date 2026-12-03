// "Resend code" stays disabled with a visible countdown, then unlocks; it follows the server's wait time.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import ResendCodeButton from '../ResendCodeButton'

const show = (props) => render(<ChakraProvider><ResendCodeButton {...props} /></ChakraProvider>)
const button = () => screen.getByRole('button')
const pass = (s) => act(async () => { await vi.advanceTimersByTimeAsync(s * 1000) })

describe('ResendCodeButton', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('counts down from 30 seconds while disabled, then unlocks', async () => {
    show({ onResend: vi.fn() })
    expect(button().textContent).toBe('Resend code in 30s')
    expect(button().disabled).toBe(true)
    await pass(12)
    expect(button().textContent).toBe('Resend code in 18s')
    await pass(18)
    expect(button().textContent).toBe('Resend Verification Code')
    expect(button().disabled).toBe(false)
  })

  it('starts a new countdown after resending', async () => {
    const onResend = vi.fn().mockResolvedValue({ resendAfter: 30 })
    show({ onResend, initialSeconds: 0 })
    await act(async () => { fireEvent.click(button()) })
    expect(onResend).toHaveBeenCalledTimes(1)
    expect(button().textContent).toBe('Resend code in 30s')
    expect(button().disabled).toBe(true)
  })

  it('follows the wait time the server asks for when it refuses', async () => {
    const onResend = vi.fn().mockRejectedValue(Object.assign(new Error('wait'), { retryAfter: 17 }))
    show({ onResend, initialSeconds: 0 })
    await act(async () => { fireEvent.click(button()) })
    expect(button().textContent).toBe('Resend code in 17s')
  })
})

describe('ResendCodeButton long waits', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('shows minutes and seconds when the server asks for a long wait', async () => {
    show({ onResend: vi.fn(), initialSeconds: 900 })
    expect(button().textContent).toBe('Resend code in 15:00')
    await pass(835)
    expect(button().textContent).toBe('Resend code in 65s')
  })
})
