// A coach whose account name differs from the class's coach name must be told why the badges do not respond.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import { authService } from '../../../../services/authService'
import { AttendanceCalendar } from '../SportsAttendanceDashboard'

const student = {
  stu_num: 'S1',
  student_name: 'Demo Student',
  calendar: [{
    title: 'Kickboxing (SPKC102)', sports_course: 'SPKC102', term: '2', coach_name: 'Ajinkya Sathe', color: '#c90',
    dates: { '21-10-2026': { attendance: 'A', term: '2' } },
  }],
}

const showAs = (user) => {
  vi.spyOn(authService, 'getCurrentUser').mockReturnValue(user)
  render(<ChakraProvider><AttendanceCalendar studentDetails={student} isOpen onClose={() => {}} /></ChakraProvider>)
}

describe('AttendanceCalendar for a coach who cannot edit a class', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('says whose class it is and which account name is signed in', () => {
    showAs({ role: 'SportsVisitingFaculty', username: 'Ajinkay Sathe' })
    const note = screen.getByTestId('read-only-note')
    expect(note.textContent).toContain('Ajinkya Sathe')
    expect(note.textContent).toContain('Ajinkay Sathe')
    expect(note.textContent).toMatch(/administrator/i)
  })

  it('shows no note to the assigned coach or to an administrator', () => {
    showAs({ role: 'SportsVisitingFaculty', username: 'ajinkya sathe' })
    expect(screen.queryByTestId('read-only-note')).toBeNull()
    cleanup()
    showAs({ role: 'admin', username: 'Someone Else' })
    expect(screen.queryByTestId('read-only-note')).toBeNull()
  })
})
