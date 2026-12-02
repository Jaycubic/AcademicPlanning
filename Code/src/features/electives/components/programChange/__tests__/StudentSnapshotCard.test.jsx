// Profile card: a missing minor reads "Undeclared Minor"; a missing 2nd major hides that block entirely.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import StudentSnapshotCard from '../StudentSnapshotCard'

const snap = (student) => ({ student: { studentId: '240951', batch: 'UGLE2024', ...student } })
const renderCard = (student) => render(<ChakraProvider><StudentSnapshotCard snapshot={snap(student)} /></ChakraProvider>)

describe('StudentSnapshotCard', () => {
  it('shows "Undeclared Minor" when the student has no minor', () => {
    renderCard({ major: 'Computer Science and Design', minor: null })
    expect(screen.getByText('Undeclared Minor')).toBeTruthy()
    expect(screen.queryByText('—')).toBeNull()
  })

  it('treats a blank minor as undeclared', () => {
    renderCard({ major: 'Computer Science and Design', minor: '   ' })
    expect(screen.getByText('Undeclared Minor')).toBeTruthy()
  })

  it('does not render the 2nd major block at all when there is none', () => {
    renderCard({ major: 'Computer Science and Design', secondaryMajor: null })
    expect(screen.queryByText(/2nd major/i)).toBeNull()
  })

  it('shows the 2nd major and the minor when both exist', () => {
    renderCard({ major: 'Psychology', secondaryMajor: 'Economics', minor: 'Finance' })
    expect(screen.getByText(/2nd major/i)).toBeTruthy()
    expect(screen.getByText('Economics')).toBeTruthy()
    expect(screen.getByText('Finance')).toBeTruthy()
    expect(screen.queryByText('Undeclared Minor')).toBeNull()
  })
})
