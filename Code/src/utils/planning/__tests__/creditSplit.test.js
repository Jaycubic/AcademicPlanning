// src/utils/planning/__tests__/creditSplit.test.js
import { describe, it, expect } from 'vitest'
import { defaultCredits, splitFor, isValidStep, clamp } from '../creditSplit'

describe('creditSplit', () => {
  describe('splitFor', () => {
    it('3 credits with pf=2 → sf=1', () => {
      const { pf, sf } = splitFor(3, 2)
      expect(pf).toBe(2)
      expect(sf).toBe(1)
    })

    it('4 credits with pf=1.5 → sf=2.5', () => {
      const { pf, sf } = splitFor(4, 1.5)
      expect(pf).toBe(1.5)
      expect(sf).toBeCloseTo(2.5)
    })

    it('invariant: pf + sf always equals C', () => {
      for (const C of [1, 2, 3, 4, 5, 6]) {
        for (let pf = 0.5; pf < C; pf += 0.5) {
          const result = splitFor(C, pf)
          expect(result.pf + result.sf).toBeCloseTo(C)
        }
      }
    })
  })

  describe('isValidStep', () => {
    it('accepts multiples of 0.5', () => {
      expect(isValidStep(0.5)).toBe(true)
      expect(isValidStep(1)).toBe(true)
      expect(isValidStep(1.5)).toBe(true)
      expect(isValidStep(3)).toBe(true)
    })

    it('rejects 0.25', () => {
      expect(isValidStep(0.25)).toBe(false)
    })

    it('rejects 0.1', () => {
      expect(isValidStep(0.1)).toBe(false)
    })

    it('rejects negative', () => {
      expect(isValidStep(-1)).toBe(false)
    })

    it('rejects NaN', () => {
      expect(isValidStep(NaN)).toBe(false)
    })
  })

  describe('defaultCredits', () => {
    it('returns full credits when no SF', () => {
      expect(defaultCredits(3, false)).toBe(3)
    })

    it('returns roughly half when SF exists', () => {
      const half = defaultCredits(4, true)
      expect(half).toBe(2)
    })
  })

  describe('clamp', () => {
    it('clamps to min', () => expect(clamp(-5, 0, 10)).toBe(0))
    it('clamps to max', () => expect(clamp(15, 0, 10)).toBe(10))
    it('passes through in-range values', () => expect(clamp(5, 0, 10)).toBe(5))
  })
})
