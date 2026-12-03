// "Resend code" must not claim success when the server could not send the email.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { authService } from '../authService'

const reply = (ok, body) => vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) })

describe('authService.resendVerificationCode', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('throws the server explanation when the email was not sent', async () => {
    vi.spyOn(authService, 'getDeviceId').mockResolvedValue('device-1')
    vi.stubGlobal('fetch', reply(false, { code: 'MAIL_BUSY', message: 'The system is working, but the email service is busy right now.' }))
    await expect(authService.resendVerificationCode(1)).rejects.toThrow(/email service is busy/)
  })

  it('returns the reply when the email was sent', async () => {
    vi.spyOn(authService, 'getDeviceId').mockResolvedValue('device-1')
    vi.stubGlobal('fetch', reply(true, { message: 'Verification code resent successfully' }))
    await expect(authService.resendVerificationCode(1)).resolves.toEqual({ message: 'Verification code resent successfully' })
  })
})

describe('authService errors carry what the screen needs', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('a refused resend keeps the wait time', async () => {
    vi.spyOn(authService, 'getDeviceId').mockResolvedValue('device-1')
    vi.stubGlobal('fetch', reply(false, { message: 'Please wait 17 seconds', retryAfter: 17 }))
    await expect(authService.resendVerificationCode(1)).rejects.toMatchObject({ retryAfter: 17 })
  })

  it('a failed login keeps the authenticator offer', async () => {
    vi.spyOn(authService, 'getDeviceId').mockResolvedValue('device-1')
    vi.stubGlobal('fetch', reply(false, { message: 'The system is working, but...', userId: 4, fallbackTicket: 'abc' }))
    await expect(authService.login('a@x.test', 'p')).rejects.toMatchObject({ data: { fallbackTicket: 'abc', userId: 4 } })
  })
})
