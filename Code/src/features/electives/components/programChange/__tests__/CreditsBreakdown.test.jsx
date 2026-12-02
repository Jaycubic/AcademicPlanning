// The credits card must never present "no audit data" as a real zero: students whose batch has no
// degree-progress-audit rows get a clear message; students with audit rows get the full breakdown.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'
import CreditsBreakdown from '../CreditsBreakdown'

const renderCard = (credits) => render(<ChakraProvider><CreditsBreakdown credits={credits} /></ChakraProvider>)

describe('CreditsBreakdown', () => {
  it('explains that no degree audit is available instead of showing zeros', () => {
    renderCard({ totalEarned: 0, totalEnrolled: 0, totalRequired: null, byRequirement: [] })
    expect(screen.getByText(/degree progress audit is not available/i)).toBeTruthy()
    expect(screen.queryByText('Credits Earned')).toBeNull()
  })

  it('shows totals and the per-requirement breakdown when audit data exists', () => {
    renderCard({
      totalEarned: 62,
      totalEnrolled: 16,
      totalRequired: 120,
      byRequirement: [
        { shortName: 'Core', earned: 40, enrolled: 8 },
        { shortName: 'Elective', earned: 22, enrolled: 8 },
      ],
    })
    expect(screen.getByText('62')).toBeTruthy()
    expect(screen.getByText('Credits Earned')).toBeTruthy()
    expect(screen.getByText('Core')).toBeTruthy()
    expect(screen.queryByText(/not available/i)).toBeNull()
  })

  it('treats a student who is only enrolled (nothing earned yet) as having audit data', () => {
    renderCard({ totalEarned: 0, totalEnrolled: 12, totalRequired: null, byRequirement: [{ shortName: 'Core', earned: 0, enrolled: 12 }] })
    expect(screen.getByText('Credits Earned')).toBeTruthy()
    expect(screen.queryByText(/not available/i)).toBeNull()
  })
})
