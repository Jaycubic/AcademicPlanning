// src/utils/planning/__tests__/feedbackFormat.test.js
import { describe, it, expect } from 'vitest';
import { formatAvg, bandColor, trendIcon, tooltipText } from '../feedbackFormat';

describe('feedbackFormat', () => {
  describe('formatAvg', () => {
    it('formats a float value with default scaleMax=5', () => {
      expect(formatAvg(4.4)).toBe('4.4/5');
      expect(formatAvg(4)).toBe('4.0/5');
    });

    it('formats with custom scaleMax', () => {
      expect(formatAvg(8.5, 10)).toBe('8.5/10');
    });

    it('returns dash for null or NaN', () => {
      expect(formatAvg(null)).toBe('—');
      expect(formatAvg(NaN)).toBe('—');
      expect(formatAvg(undefined)).toBe('—');
    });
  });

  describe('bandColor', () => {
    it('returns green for GOOD', () => {
      expect(bandColor('GOOD')).toBe('green');
    });

    it('returns yellow for OK', () => {
      expect(bandColor('OK')).toBe('yellow');
    });

    it('returns red for LOW', () => {
      expect(bandColor('LOW')).toBe('red');
    });

    it('returns gray for unknown or null', () => {
      expect(bandColor(null)).toBe('gray');
      expect(bandColor(undefined)).toBe('gray');
      expect(bandColor('OTHER')).toBe('gray');
    });
  });

  describe('trendIcon', () => {
    it('returns up trend icon', () => {
      expect(trendIcon('UP')).toEqual({ icon: 'ArrowTrendingUpIcon', color: 'green.500' });
    });

    it('returns down trend icon', () => {
      expect(trendIcon('DOWN')).toEqual({ icon: 'ArrowTrendingDownIcon', color: 'red.500' });
    });

    it('returns default for FLAT or null', () => {
      expect(trendIcon('FLAT')).toEqual({ icon: null, color: 'gray.400' });
      expect(trendIcon(null)).toEqual({ icon: null, color: 'gray.400' });
    });
  });

  describe('tooltipText', () => {
    it('returns default text when null/undefined', () => {
      expect(tooltipText(null)).toBe('No end-term feedback on record (new or visiting faculty)');
    });

    it('formats full light object', () => {
      const light = {
        avg: 4.5,
        scaleMax: 5,
        responses: 212,
        terms: 6,
        latestTerm: '2025-26 Term 2',
      };
      expect(tooltipText(light)).toBe('Latest 2025-26 Term 2: 4.5/5 · 212 responses · 6 terms');
    });
  });
});
