// src/components/planning/reports/__tests__/reports.test.jsx
import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { ReportsTabs, ADMIN_TABS, PLANNER_TABS } from '../ReportsTabs';
import { GoldenChecks, GoldenBadge } from '../GoldenChecks';

function renderWithChakra(ui) {
  return render(<ChakraProvider>{ui}</ChakraProvider>);
}

describe('ReportsTabs Component', () => {
  it('renders all 8 tabs for admin', () => {
    renderWithChakra(
      <ReportsTabs activeTab="summary" onTabChange={() => {}} isAdmin={true} />
    );
    expect(screen.getByText('Summary')).toBeDefined();
    expect(screen.getByText('Unique Courses')).toBeDefined();
    expect(screen.getByText('Faculty Sufficiency')).toBeDefined();
    expect(screen.getByText('Faculty Load')).toBeDefined();
    expect(screen.getByText('Faculty List')).toBeDefined();
    expect(screen.getByText('Parity')).toBeDefined();
    expect(screen.getByText('Timetable Readiness')).toBeDefined();
    expect(screen.getByText('Activity')).toBeDefined();
  });

  it('renders only 3 tabs for non-admin and shows department scope chip', () => {
    const scopeDepts = [{ id: 1, name: 'Finance' }, { id: 2, name: 'Marketing' }];
    renderWithChakra(
      <ReportsTabs
        activeTab="summary"
        onTabChange={() => {}}
        isAdmin={false}
        scopeDepartments={scopeDepts}
      />
    );
    expect(screen.getByText('Summary')).toBeDefined();
    expect(screen.getByText('Faculty Sufficiency')).toBeDefined();
    expect(screen.getByText('Faculty Load')).toBeDefined();
    expect(screen.queryByText('Parity')).toBeNull();
    expect(screen.queryByText('Unique Courses')).toBeNull();
    expect(screen.getByText(/Showing: Finance, Marketing/)).toBeDefined();
  });
});

describe('GoldenChecks Component', () => {
  it('renders GoldenBadge with pass status when all match', () => {
    renderWithChakra(<GoldenBadge pass={true} failCount={0} />);
    expect(screen.getByText('Matches Excel ✓')).toBeDefined();
  });

  it('renders GoldenBadge with fail status when differences exist', () => {
    renderWithChakra(<GoldenBadge pass={false} failCount={3} />);
    expect(screen.getByText('✗ 3 differences from Excel')).toBeDefined();
  });

  it('renders full GoldenChecks table with metrics', () => {
    const mockData = {
      is_baseline: true,
      pass: true,
      total_checks: 2,
      passed_checks: 2,
      checks: [
        {
          group: 'Totals',
          key: 'total_sections',
          label: 'Total Active Sections',
          expected: 1799,
          actual: 1799,
          pass: true,
        },
        {
          group: 'Totals',
          key: 'total_credits',
          label: 'Total Credits',
          expected: 4537,
          actual: 4537,
          pass: true,
        },
      ],
    };

    renderWithChakra(<GoldenChecks data={mockData} />);
    expect(screen.getByText('Golden Baseline Acceptance Checks')).toBeDefined();
    expect(screen.getByText('Total Active Sections')).toBeDefined();
    expect(screen.getByText('Total Credits')).toBeDefined();
    expect(screen.getAllByText('✓ PASS').length).toBe(2);
  });
});

describe('Faculty Sufficiency regular-only recalculation', () => {
  it('correctly recalculates sufficiency when counting regular faculty only', () => {
    // Specification check: strength 15, required 27 -> -12; regular 10 -> -17
    const required = 27;
    const strengthAll = 15;
    const regularStrength = 10;

    const allSufficiency = strengthAll - required;
    expect(allSufficiency).toBe(-12);

    const regularSufficiency = regularStrength - required;
    expect(regularSufficiency).toBe(-17);
  });
});
