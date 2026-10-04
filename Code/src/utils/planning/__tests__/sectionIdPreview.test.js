// src/utils/planning/__tests__/sectionIdPreview.test.js
import { describe, it, expect } from 'vitest'
import { resolveRule, buildSectionId, previewSectionId } from '../sectionIdPreview'

const RULES = [
  {
    batch_regex: '^UGLE',
    unit_regex: '.*',
    program_prefix: 'UG',
    unit_token: 'BATCH',
    number_mode: 'SEQUENTIAL',
    enabled: true,
    priority: 1,
  },
  {
    batch_regex: '^PGLA',
    unit_regex: '.*',
    program_prefix: 'PG',
    unit_token: 'BATCH',
    number_mode: 'SEQUENTIAL',
    enabled: true,
    priority: 2,
  },
  {
    batch_regex: '^EXEC',
    unit_regex: '.*',
    program_prefix: 'EX',
    unit_token: 'UNIT_CODE',
    number_mode: 'FIXED',
    fixed_number: '01',
    enabled: true,
    priority: 3,
  },
  {
    batch_regex: '.*',
    unit_regex: '.*',
    program_prefix: 'GEN',
    unit_token: 'BATCH',
    number_mode: 'SEQUENTIAL',
    enabled: true,
    priority: 99,
  },
]

describe('resolveRule', () => {
  it('matches UG batch to rule 1', () => {
    const rule = resolveRule(RULES, { batch: 'UGLE2026', unitCode: 'ACCT201' })
    expect(rule?.program_prefix).toBe('UG')
  })

  it('matches PG batch to rule 2', () => {
    const rule = resolveRule(RULES, { batch: 'PGLA2025', unitCode: 'MBA501' })
    expect(rule?.program_prefix).toBe('PG')
  })

  it('skips disabled rules', () => {
    const rulesWithDisabled = [
      { ...RULES[0], enabled: false },
      ...RULES.slice(1),
    ]
    const rule = resolveRule(rulesWithDisabled, { batch: 'UGLE2026', unitCode: 'ACCT201' })
    // Falls through to the catch-all at priority 99
    expect(rule?.program_prefix).toBe('GEN')
  })

  it('returns null when no rule matches (impossible with catch-all, but tested with empty)', () => {
    const rule = resolveRule([], { batch: 'UGLE2026', unitCode: 'ACCT201' })
    expect(rule).toBeNull()
  })

  it('handles invalid regex gracefully (skips rule)', () => {
    const badRule = { ...RULES[0], batch_regex: '[invalid((' }
    const rule = resolveRule([badRule, RULES[3]], { batch: 'UGLE2026', unitCode: 'ACCT201' })
    expect(rule?.program_prefix).toBe('GEN')
  })
})

describe('buildSectionId', () => {
  it('builds UGLE2026Sem3A for SEQUENTIAL BATCH token', () => {
    const rule = RULES[0] // UG, BATCH, SEQUENTIAL
    const id = buildSectionId(rule, { batch: 'UGLE2026', semesterNo: 3, letters: 'A', unitCode: 'ACCT201' })
    // prefix=UG, unit=UGLE2026 (BATCH), num=3, letter=A
    expect(id).toBe('UGUGLE20263A')
  })

  it('builds EXEC section ID with UNIT_CODE FIXED', () => {
    const rule = RULES[2] // EX, UNIT_CODE, FIXED=01
    const id = buildSectionId(rule, { batch: 'EXEC2025', semesterNo: 1, letters: 'B', unitCode: 'LDSP401' })
    // prefix=EX, unit=LDSP401, num=01, letter=B
    expect(id).toBe('EXLDSP40101B')
  })

  it('returns null for null rule', () => {
    expect(buildSectionId(null, {})).toBeNull()
  })
})

describe('previewSectionId', () => {
  it('returns matched rule and id', () => {
    const { id, matchedRule } = previewSectionId(RULES, {
      batch: 'UGLE2026', semesterNo: 3, letters: 'A', unitCode: 'ACCT201',
    })
    expect(matchedRule?.program_prefix).toBe('UG')
    expect(id).toBeTruthy()
  })

  it('returns null id when no rules match', () => {
    const { id, matchedRule } = previewSectionId([], { batch: 'XYZ', unitCode: 'ABC' })
    expect(matchedRule).toBeNull()
    expect(id).toBeNull()
  })
})
