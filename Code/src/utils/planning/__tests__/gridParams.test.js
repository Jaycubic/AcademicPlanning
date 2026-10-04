// src/utils/planning/__tests__/gridParams.test.js
import { describe, it, expect } from 'vitest'
import { buildGridParams } from '../gridParams'

describe('buildGridParams', () => {
  it('returns empty object for defaults', () => {
    const p = buildGridParams()
    expect(p).toEqual({})
  })

  it('includes search as q', () => {
    const p = buildGridParams({ search: '  ACCT  ' })
    expect(p.q).toBe('ACCT')
  })

  it('joins array filters with comma', () => {
    const p = buildGridParams({ filters: { batch: ['UGLE2026', 'UGLE2027'] } })
    expect(p.batch).toBe('UGLE2026,UGLE2027')
  })

  it('drops empty array filters', () => {
    const p = buildGridParams({ filters: { batch: [] } })
    expect(p.batch).toBeUndefined()
  })

  it('drops null/undefined filters', () => {
    const p = buildGridParams({ filters: { batch: null, semester: undefined } })
    expect(p.batch).toBeUndefined()
    expect(p.semester).toBeUndefined()
  })

  it('includes sortField and sortDir', () => {
    const p = buildGridParams({ sortField: 'capacity', sortDir: 'DESC' })
    expect(p.sortField).toBe('capacity')
    expect(p.sortDir).toBe('DESC')
  })

  it('omits page=1 (default)', () => {
    const p = buildGridParams({ page: 1 })
    expect(p.page).toBeUndefined()
  })

  it('includes non-default page', () => {
    const p = buildGridParams({ page: 3 })
    expect(p.page).toBe(3)
  })
})
