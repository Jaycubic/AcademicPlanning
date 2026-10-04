// src/utils/planning/__tests__/reportFormat.test.js
import { describe, it, expect } from 'vitest';
import {
  formatNumber,
  formatCredits,
  formatDelta,
  formatPercent,
} from '../reportFormat';

describe('reportFormat', () => {
  describe('formatNumber', () => {
    it('formats numbers with thousands separators', () => {
      expect(formatNumber(1799)).toBe('1,799');
      expect(formatNumber(4537)).toBe('4,537');
      expect(formatNumber(0)).toBe('0');
    });

    it('handles null and undefined with fallback', () => {
      expect(formatNumber(null)).toBe('—');
      expect(formatNumber(undefined)).toBe('—');
      expect(formatNumber('', '0')).toBe('0');
    });
  });

  describe('formatCredits', () => {
    it('formats integer and decimal credits cleanly', () => {
      expect(formatCredits(12)).toBe('12');
      expect(formatCredits(12.5)).toBe('12.5');
      expect(formatCredits(3.0)).toBe('3');
    });

    it('handles empty or null credits', () => {
      expect(formatCredits(null)).toBe('0');
    });
  });

  describe('formatDelta', () => {
    it('adds plus sign for positive numbers and preserves minus for negative', () => {
      expect(formatDelta(4)).toBe('+4');
      expect(formatDelta(1.5)).toBe('+1.5');
      expect(formatDelta(-2)).toBe('-2');
      expect(formatDelta(0)).toBe('0');
    });
  });

  describe('formatPercent', () => {
    it('formats percentages with optional decimal points', () => {
      expect(formatPercent(85)).toBe('85%');
      expect(formatPercent(85.5, 1)).toBe('85.5%');
      expect(formatPercent(null)).toBe('0%');
    });
  });
});
