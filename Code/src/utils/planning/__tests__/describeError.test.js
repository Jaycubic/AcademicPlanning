// src/utils/planning/__tests__/describeError.test.js
import { describe, it, expect } from 'vitest'
import { describeError } from '../describeError'

describe('describeError', () => {
  it('maps NETWORK error', () => {
    const r = describeError({ code: 'NETWORK', status: 0 })
    expect(r.status).toBe('error')
    expect(r.title).toMatch(/connection/i)
  })
  it('maps CYCLE_LOCKED', () => {
    const r = describeError({ code: 'CYCLE_LOCKED', status: 409 })
    expect(r.status).toBe('warning')
  })
  it('maps ENGINE_DOWN', () => {
    const r = describeError({ code: 'ENGINE_DOWN', status: 503 })
    expect(r.status).toBe('error')
    expect(r.description).toMatch(/sectioning/i)
  })
  it('maps STALE', () => {
    const r = describeError({ code: 'STALE', status: 409 })
    expect(r.status).toBe('warning')
  })
  it('falls back to HTTP 403 when code unknown', () => {
    const r = describeError({ code: 'SOME_UNKNOWN', status: 403 })
    expect(r.title).toMatch(/access denied/i)
  })
  it('returns generic error for completely unknown codes', () => {
    const r = describeError({ code: 'TOTALLY_UNKNOWN', status: 500, message: 'oops' })
    expect(r.status).toBe('error')
  })
})
