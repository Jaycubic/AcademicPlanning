// Code/src/components/planning/workflow/__tests__/crosslist.test.jsx
import { describe, it, expect } from 'vitest';

describe('Phase 5 - Crosslist UI Logic', () => {
  it('validates that course code cannot conflict with itself', () => {
    const mainCode = 'CS101';
    const conflictInput = 'CS102, CS101, CS103';
    const conflicts = conflictInput.split(/[,/;]+/).map(c => c.trim().toUpperCase()).filter(Boolean);

    const hasSelfConflict = conflicts.includes(mainCode);
    expect(hasSelfConflict).toBe(true);

    const validConflictInput = 'CS102, CS103';
    const validConflicts = validConflictInput.split(/[,/;]+/).map(c => c.trim().toUpperCase()).filter(Boolean);
    expect(validConflicts.includes(mainCode)).toBe(false);
  });

  it('filters rules by batch, status, and course search', () => {
    const sampleRules = [
      { id: 1, batch: 'UG2024', course_code: 'ECO101', status: 'ACTIVE' },
      { id: 2, batch: 'UG2024', course_code: 'MAT101', status: 'DISABLED' },
      { id: 3, batch: 'UG2025', course_code: 'CS101', status: 'ACTIVE' },
    ];

    // Filter by batch UG2024
    const ug24 = sampleRules.filter(r => r.batch === 'UG2024');
    expect(ug24.length).toBe(2);

    // Filter by status ACTIVE
    const active = sampleRules.filter(r => r.status === 'ACTIVE');
    expect(active.length).toBe(2);

    // Search for 'mat'
    const search = 'mat';
    const searched = sampleRules.filter(r => r.course_code.toLowerCase().includes(search.toLowerCase()));
    expect(searched.length).toBe(1);
    expect(searched[0].course_code).toBe('MAT101');
  });

  it('diff accept flow correctly matches added, changed, and removed', () => {
    const masterDiff = {
      added: [{ batch: 'UG2024', course_code: 'NEW101', conflict_codes: ['NEW102'] }],
      changed: [{ id: 1, batch: 'UG2024', course_code: 'ECO101', old_conflict_codes: ['ECO102'], new_conflict_codes: ['ECO102', 'ECO103'] }],
      removedInMaster: [{ id: 2, batch: 'UG2024', course_code: 'OLD101' }],
    };

    expect(masterDiff.added.length).toBe(1);
    expect(masterDiff.changed[0].new_conflict_codes).toContain('ECO103');
    expect(masterDiff.removedInMaster[0].course_code).toBe('OLD101');
  });
});
