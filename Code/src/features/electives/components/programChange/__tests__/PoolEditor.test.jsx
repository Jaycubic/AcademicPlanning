// The approver-pool editor lists every user from the users table as soon as it opens (no 2-character search needed),
// and typing only narrows that list.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'

vi.mock('../../../services/programChangeService', () => ({
  adminApi: {
    searchUsers: vi.fn(),
    createPool: vi.fn().mockResolvedValue({}),
    updatePool: vi.fn().mockResolvedValue({}),
  },
}))

import { adminApi } from '../../../services/programChangeService'
import PoolEditor from '../PoolEditor'

const USERS = [
  { id: 5, username: 'Program Office', email: 'programoffice@flame.edu.in', department: null },
  { id: 139, username: 'Sandip Yadav', email: 'sandeep.yadav@flame.edu.in', department: 'Business' },
  { id: 159, username: 'Viraj Shah', email: 'viraj@flame.edu.in', department: null },
]

const renderEditor = (props = {}) =>
  render(<ChakraProvider><PoolEditor isOpen onClose={vi.fn()} pool={null} onSaved={vi.fn()} {...props} /></ChakraProvider>)

describe('PoolEditor user list', () => {
  beforeEach(() => {
    adminApi.searchUsers.mockReset()
    // Behaves like GET /admin/users: blank search lists everyone, otherwise filters by username or email.
    adminApi.searchUsers.mockImplementation(async (q) =>
      USERS.filter((u) => !q || `${u.username} ${u.email}`.toLowerCase().includes(q.toLowerCase())))
  })

  it('loads and shows all users on open without typing', async () => {
    renderEditor()
    expect(await screen.findByText('Program Office')).toBeInTheDocument()
    expect(screen.getByText('Sandip Yadav')).toBeInTheDocument()
    expect(screen.getByText('Viraj Shah')).toBeInTheDocument()
    expect(adminApi.searchUsers).toHaveBeenCalledWith('')
  })

  it('narrows the list as the admin types', async () => {
    renderEditor()
    await screen.findByText('Program Office')
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'viraj' } })
    await waitFor(() => expect(screen.queryByText('Program Office')).toBeNull())
    expect(screen.getByText('Viraj Shah')).toBeInTheDocument()
  })

  it('adds a user as a member when clicked', async () => {
    renderEditor()
    fireEvent.click(await screen.findByText('Program Office'))
    expect(await screen.findByText(/Members \(1\)/)).toBeInTheDocument()
  })
})
