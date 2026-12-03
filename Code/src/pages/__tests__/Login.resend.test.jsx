// The code screen: countdown from the server, authenticator link only when offered, and a way forward when mail fails.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import { MemoryRouter } from 'react-router-dom'
import { authService } from '../../services/authService'
import Login from '../Login'

const pass = (s) => act(async () => { await vi.advanceTimersByTimeAsync(s * 1000) })
const press = async (name) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })) }) }
const signIn = async () => {
  render(<ChakraProvider><MemoryRouter><Login /></MemoryRouter></ChakraProvider>)
  fireEvent.change(screen.getByPlaceholderText('Enter your email'), { target: { value: 'a@x.test' } })
  await press('Login')
}

describe('Login code screen', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(authService, 'init').mockResolvedValue() })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

  it('shows the countdown and no authenticator link for other roles', async () => {
    vi.spyOn(authService, 'login').mockResolvedValue({ message: 'verify', userId: 7, resendAfter: 30 })
    await signIn()
    expect(screen.getByRole('button', { name: 'Resend code in 30s' }).disabled).toBe(true)
    expect(screen.queryByText(/authenticator app instead/i)).toBeNull()
  })

  it('does not restart the countdown when an admin looks at the authenticator screen and comes back', async () => {
    vi.spyOn(authService, 'login').mockResolvedValue({ message: 'verify', userId: 1, resendAfter: 30, fallbackTicket: 't' })
    await signIn()
    await pass(20)
    await press(/authenticator app instead/i)
    await pass(5)
    await press(/emailed code instead/i)
    expect(screen.getByRole('button', { name: 'Resend code in 5s' })).toBeTruthy()
  })

  it('keeps a way forward when the email could not be sent', async () => {
    const failure = Object.assign(new Error('The system is working, but mail failed'), { data: { userId: 1, fallbackTicket: 't' } })
    vi.spyOn(authService, 'login').mockRejectedValue(failure)
    await signIn()
    expect(screen.getByText('The system is working, but mail failed')).toBeTruthy()
    expect(screen.queryByText(/has been sent to/i)).toBeNull()
    expect(screen.getByRole('button', { name: 'Resend Verification Code' }).disabled).toBe(false)
    expect(screen.getByRole('button', { name: /authenticator app instead/i })).toBeTruthy()
  })
})
