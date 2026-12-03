// An administrator sets up the authenticator app: password again, scan, confirm one code.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import { authService } from '../../../services/authService'
import AuthenticatorSetupModal from '../AuthenticatorSetupModal'

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AAAA') } }))

const show = () => render(<ChakraProvider><AuthenticatorSetupModal isOpen onClose={() => {}} /></ChakraProvider>)
const type = (label, value) => fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { value } })
const press = (name) => fireEvent.click(screen.getByRole('button', { name }))

describe('AuthenticatorSetupModal', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('walks from password to QR code to confirmed', async () => {
    vi.spyOn(authService, 'authenticatorStatus').mockResolvedValue({ configured: false })
    const setup = vi.spyOn(authService, 'authenticatorSetup').mockResolvedValue({ secret: 'JBSWY3DP', otpauthUrl: 'otpauth://totp/x' })
    const confirm = vi.spyOn(authService, 'authenticatorConfirm').mockResolvedValue({ configured: true })
    show()
    await screen.findByText(/not set up yet/i)
    type(/current password/i, 'pw-1')
    press('Continue')
    expect(await screen.findByText('JBSWY3DP')).toBeTruthy()
    expect((await screen.findByAltText(/qr code/i)).getAttribute('src')).toContain('data:image/png')
    expect(setup).toHaveBeenCalledWith('pw-1')
    type(/code from the app/i, '123456')
    press('Confirm')
    expect(await screen.findByText(/authenticator app is ready/i)).toBeTruthy()
    expect(confirm).toHaveBeenCalledWith('123456')
  })

  it('says so when it is already set up, and shows the server reason for a refusal', async () => {
    vi.spyOn(authService, 'authenticatorStatus').mockResolvedValue({ configured: true })
    vi.spyOn(authService, 'authenticatorSetup').mockRejectedValue(new Error('Password is incorrect'))
    show()
    await screen.findByText(/already set up/i)
    type(/current password/i, 'bad')
    press('Continue')
    expect(await screen.findByText('Password is incorrect')).toBeTruthy()
  })
})
