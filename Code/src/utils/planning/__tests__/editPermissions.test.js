// src/utils/planning/__tests__/editPermissions.test.js
import { describe, it, expect } from 'vitest'
import { canEditFaculty, canSubmit, canReview } from '../editPermissions'

const baseCycle = {
  id: 1,
  status: 'FACULTY_ENTRY',
  is_baseline: false,
}

const adminScope = {
  is_admin: true,
  departments: [{ id: 10, name: 'Finance' }],
  schools: [{ id: 1, name: 'Business' }],
  can: { review: true, submit: true, edit: true },
}

const hodScope = {
  is_admin: false,
  departments: [{ id: 10, name: 'Finance' }],
  schools: [],
  can: { review: false, submit: true, edit: true },
}

describe('canEditFaculty', () => {
  it('allows admin in FACULTY_ENTRY', () => {
    expect(canEditFaculty({ scope: adminScope, cycle: baseCycle, submission: null, departmentId: 99 })).toMatchObject({ allowed: true })
  })

  it('allows HOD for their own department', () => {
    expect(canEditFaculty({ scope: hodScope, cycle: baseCycle, submission: null, departmentId: 10 })).toMatchObject({ allowed: true })
  })

  it('blocks HOD for another department', () => {
    expect(canEditFaculty({ scope: hodScope, cycle: baseCycle, submission: null, departmentId: 99 })).toMatchObject({ allowed: false })
  })

  it('blocks when cycle is LOCKED', () => {
    const locked = { ...baseCycle, status: 'LOCKED' }
    expect(canEditFaculty({ scope: adminScope, cycle: locked, submission: null, departmentId: 10 })).toMatchObject({ allowed: false })
  })

  it('blocks when cycle is baseline', () => {
    const baseline = { ...baseCycle, is_baseline: true }
    expect(canEditFaculty({ scope: adminScope, cycle: baseline, submission: null, departmentId: 10 })).toMatchObject({ allowed: false })
  })

  it('blocks when submission is SUBMITTED', () => {
    const submitted = { status: 'SUBMITTED' }
    expect(canEditFaculty({ scope: hodScope, cycle: baseCycle, submission: submitted, departmentId: 10 })).toMatchObject({ allowed: false })
  })

  it('blocks when cycle is DRAFT', () => {
    const draft = { ...baseCycle, status: 'DRAFT' }
    expect(canEditFaculty({ scope: adminScope, cycle: draft, submission: null, departmentId: 10 })).toMatchObject({ allowed: false })
  })
})

describe('canReview', () => {
  it('allows user with can.review', () => {
    expect(canReview({ scope: adminScope, cycle: { status: 'UNDER_REVIEW' } })).toMatchObject({ allowed: true })
  })

  it('blocks when cycle is DRAFT', () => {
    expect(canReview({ scope: adminScope, cycle: { status: 'DRAFT' } })).toMatchObject({ allowed: false })
  })

  it('blocks non-reviewer scope', () => {
    const limScope = { ...hodScope, can: { review: false } }
    expect(canReview({ scope: limScope, cycle: { status: 'UNDER_REVIEW' } })).toMatchObject({ allowed: false })
  })
})
