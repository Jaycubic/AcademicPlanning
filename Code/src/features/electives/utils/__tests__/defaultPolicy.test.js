import { describe, it, expect } from 'vitest'
import { pickDefaultPolicyId, DEFAULT_POLICY_NAME } from '../defaultPolicy'

const P = (id, name, isActive = true) => ({ id, name, isActive })

describe('pickDefaultPolicyId', () => {
  it('prefers the Majority Vote (more than 50%) default policy even when it is not first', () => {
    const list = [P('a', 'Aardvark policy'), P('b', DEFAULT_POLICY_NAME), P('c', 'Zebra policy')]
    expect(pickDefaultPolicyId(list)).toBe('b')
  })

  it('matches the name ignoring case and surrounding spaces', () => {
    expect(pickDefaultPolicyId([P('a', 'Other'), P('b', `  ${DEFAULT_POLICY_NAME.toUpperCase()} `)])).toBe('b')
  })

  it('ignores an inactive default policy and falls back to the first active policy', () => {
    expect(pickDefaultPolicyId([P('a', 'First'), P('b', DEFAULT_POLICY_NAME, false)])).toBe('a')
  })

  it('falls back to the first policy when there is no default, and to empty when there are none', () => {
    expect(pickDefaultPolicyId([P('a', 'First'), P('b', 'Second')])).toBe('a')
    expect(pickDefaultPolicyId([])).toBe('')
    expect(pickDefaultPolicyId(undefined)).toBe('')
  })
})
