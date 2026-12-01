import { describe, it, expect } from 'vitest'
import { describeHeadcount } from '../courseReviewHeadcount'

describe('describeHeadcount', () => {
  it('shows the number when students are counted', () => {
    expect(describeHeadcount({ headcount: 12, blocked_negative: 0 })).toEqual({ value: 12, flag: null, note: null })
  })

  it('flags Negative Prerequisite instead of a bare zero when every student is blocked', () => {
    const out = describeHeadcount({ headcount: 0, blocked_negative: 89 })
    expect(out.flag).toBe('Negative prerequisite')
    expect(out.value).toBeNull()
    expect(out.note).toBe('89 students blocked')
  })

  it('uses the singular for one blocked student', () => {
    expect(describeHeadcount({ headcount: 0, blocked_negative: 1 }).note).toBe('1 student blocked')
  })

  it('still counts students and mentions the blocked ones when only some are blocked', () => {
    expect(describeHeadcount({ headcount: 3, blocked_negative: 9 })).toEqual({ value: 3, flag: null, note: '9 blocked by negative prerequisite' })
  })

  it('shows a plain zero when nothing is counted and nobody is blocked', () => {
    expect(describeHeadcount({ headcount: 0, blocked_negative: 0 })).toEqual({ value: 0, flag: null, note: null })
    expect(describeHeadcount({})).toEqual({ value: 0, flag: null, note: null })
  })
})
