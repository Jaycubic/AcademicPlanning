// Student login for the Program Change portal. The emailed code is 8 digits (rust-electives-service rejects any
// other length before looking at the database), so the form must accept, send and require exactly 8 digits.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import axios from 'axios'
import StudentLogin from '../StudentLogin'

vi.mock('axios')

const CHALLENGE = '11111111-2222-3333-4444-555555555555'

const renderLogin = (onSignedIn = vi.fn()) => {
  render(<ChakraProvider><StudentLogin onSignedIn={onSignedIn} /></ChakraProvider>)
  return onSignedIn
}

async function reachCodeStep() {
  fireEvent.change(screen.getByPlaceholderText('e.g. 20220101'), { target: { value: '20220101' } })
  fireEvent.click(screen.getByRole('button', { name: /send verification code/i }))
  return screen.findByPlaceholderText('12345678')
}

describe('Program Change student login', () => {
  beforeEach(() => {
    localStorage.clear()
    axios.post = vi.fn(async (url) => {
      if (url.endsWith('/auth/request-code')) return { data: { data: { challengeId: CHALLENGE, resendAfterSeconds: 60 } } }
      if (url.endsWith('/auth/verify-code')) return { data: { data: { sessionToken: 'tok-123' } } }
      throw new Error(`unexpected ${url}`)
    })
  })

  it('asks for an 8-digit code, not 6', async () => {
    renderLogin()
    await reachCodeStep()
    expect(screen.getByText(/8-digit verification code/i)).toBeInTheDocument()
  })

  it('accepts all 8 digits and ignores letters/spaces', async () => {
    renderLogin()
    const input = await reachCodeStep()
    fireEvent.change(input, { target: { value: '12 34ab5678999' } })
    expect(input.value).toBe('12345678')
  })

  it('keeps Verify disabled until 8 digits are entered (a 6-digit code never reaches the server)', async () => {
    renderLogin()
    const input = await reachCodeStep()
    fireEvent.change(input, { target: { value: '123456' } })
    expect(screen.getByRole('button', { name: /verify & sign in/i })).toBeDisabled()
    expect(axios.post.mock.calls.filter(([u]) => u.endsWith('/auth/verify-code'))).toHaveLength(0)
  })

  it('sends the 8-digit code with the challenge id, stores the session token and signs in', async () => {
    const onSignedIn = renderLogin()
    const input = await reachCodeStep()
    fireEvent.change(input, { target: { value: '12345678' } })
    fireEvent.click(screen.getByRole('button', { name: /verify & sign in/i }))
    await waitFor(() => expect(onSignedIn).toHaveBeenCalled())
    const [, body] = axios.post.mock.calls.find(([u]) => u.endsWith('/auth/verify-code'))
    expect(body).toEqual({ studentId: '20220101', challengeId: CHALLENGE, code: '12345678' })
    expect(localStorage.getItem('electives_session_token')).toBe('tok-123')
  })
})
