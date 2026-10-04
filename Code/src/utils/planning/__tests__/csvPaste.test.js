// src/utils/planning/__tests__/csvPaste.test.js
import { describe, it, expect } from 'vitest'
import { parsePasted } from '../csvPaste'

const COLS = ['batch', 'course_code', 'area', 'capacity']

describe('csvPaste.parsePasted', () => {
  it('parses tab-delimited Excel paste', () => {
    const text = 'UGLE2026\tACCT201\tFinance\t40\nUGLE2027\tMGMT301\tManagement\t35'
    const { rows, errors } = parsePasted(text, COLS)
    expect(errors).toHaveLength(0)
    expect(rows).toHaveLength(2)
    expect(rows[0].batch).toBe('UGLE2026')
    expect(rows[0].capacity).toBe('40')
    expect(rows[1].course_code).toBe('MGMT301')
  })

  it('parses comma-delimited text', () => {
    const text = 'UGLE2026,ACCT201,Finance,40'
    const { rows, errors } = parsePasted(text, COLS)
    expect(errors).toHaveLength(0)
    expect(rows[0].area).toBe('Finance')
  })

  it('skips empty lines', () => {
    const text = 'UGLE2026\tACCT201\tFinance\t40\n\nUGLE2027\tMGMT301\tManagement\t35'
    const { rows } = parsePasted(text, COLS)
    expect(rows).toHaveLength(2)
  })

  it('reports error for too many columns', () => {
    const text = 'A\tB\tC\tD\tE'
    const { rows, errors } = parsePasted(text, COLS)
    expect(errors).toHaveLength(1)
    expect(errors[0].line).toBe(1)
    expect(rows).toHaveLength(0)
  })

  it('trims cell values', () => {
    const text = '  UGLE2026  \t  ACCT201  \tFinance\t40'
    const { rows } = parsePasted(text, COLS)
    expect(rows[0].batch).toBe('UGLE2026')
    expect(rows[0].course_code).toBe('ACCT201')
  })

  it('returns empty result for empty text', () => {
    const { rows, errors } = parsePasted('', COLS)
    expect(rows).toHaveLength(0)
    expect(errors).toHaveLength(0)
  })
})
