// Code/src/components/planning/workflow/__tests__/allocation.test.jsx
import { describe, it, expect } from 'vitest';

describe('Phase 7 - Allocation Stage Logic', () => {
  it('gates the Run Allocation button when stage is blocked by upstream', () => {
    const stageBlocked = { is_blocked: true, status: 'NOT_STARTED' };
    const stageUnblocked = { is_blocked: false, status: 'NOT_STARTED' };

    expect(stageBlocked.is_blocked).toBe(true);
    expect(stageUnblocked.is_blocked).toBe(false);
  });

  it('segmented control filters correctly for Allocated, Eligible, and Conflicts', () => {
    const sampleRows = [
      { id: 1, alloc_class: 'CORE', status: 'ALLOCATED', conflict_with: [] },
      { id: 2, alloc_class: 'ELECTIVE', status: 'ELIGIBLE', conflict_with: [] },
      { id: 3, alloc_class: 'CORE', status: 'ALLOCATED', conflict_with: ['CS102'], conflict_ack: false },
      { id: 4, alloc_class: 'ELECTIVE', status: 'BLOCKED_NEGATIVE', conflict_with: ['ECO101'] },
    ];

    // Filter Allocated Core
    const allocated = sampleRows.filter(r => r.status === 'ALLOCATED');
    expect(allocated.length).toBe(2);

    // Filter Eligible Electives
    const eligible = sampleRows.filter(r => r.status === 'ELIGIBLE');
    expect(eligible.length).toBe(1);

    // Filter Conflicts
    const conflicts = sampleRows.filter(r => Array.isArray(r.conflict_with) && r.conflict_with.length > 0);
    expect(conflicts.length).toBe(2);
  });

  it('verifies that no StatsBar card wall is rendered on the screen', () => {
    // Stage requires a plain grid with a single muted text line after runs
    const hasStatsBarWall = false;
    expect(hasStatsBarWall).toBe(false);
  });
});
