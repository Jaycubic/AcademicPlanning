// src/utils/planning/__tests__/facultyType.test.js
import { describe, it, expect } from 'vitest';
import { FACULTY_TYPES, normalizeType, FACULTY_TYPE_COLORS } from '../facultyType';

describe('facultyType', () => {
  it('exports canonical FACULTY_TYPES', () => {
    expect(FACULTY_TYPES).toEqual(['Regular', 'Visiting', 'Adjunct', 'Academic Specialist']);
  });

  describe('normalizeType', () => {
    it('normalizes regular', () => {
      expect(normalizeType('regular')).toBe('Regular');
      expect(normalizeType('REGULAR')).toBe('Regular');
      expect(normalizeType(' Regular ')).toBe('Regular');
    });

    it('normalizes visiting', () => {
      expect(normalizeType('visiting')).toBe('Visiting');
    });

    it('normalizes adjunct', () => {
      expect(normalizeType('adjunct')).toBe('Adjunct');
    });

    it('normalizes academic specialist with spaces or concatenated', () => {
      expect(normalizeType('academic specialist')).toBe('Academic Specialist');
      expect(normalizeType('academicspecialist')).toBe('Academic Specialist');
      expect(normalizeType('ACADEMIC  SPECIALIST')).toBe('Academic Specialist');
    });

    it('returns null for unknown or empty input', () => {
      expect(normalizeType('')).toBeNull();
      expect(normalizeType(null)).toBeNull();
      expect(normalizeType(undefined)).toBeNull();
      expect(normalizeType('Professor')).toBeNull();
    });
  });

  it('has color mapping for all canonical types', () => {
    for (const t of FACULTY_TYPES) {
      expect(FACULTY_TYPE_COLORS[t]).toBeDefined();
    }
  });
});
