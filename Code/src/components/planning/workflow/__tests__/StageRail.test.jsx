// Code/src/components/planning/workflow/__tests__/StageRail.test.jsx
import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { StageRail } from '../StageRail.jsx';

describe('StageRail Component', () => {
  const sampleStages = [
    {
      stage_key: 'SETUP',
      label: 'Setup & Scope',
      order: 1,
      status: 'COMPLETED',
      data_version: 1,
      is_blocked: false,
      is_stale: false,
    },
    {
      stage_key: 'CROSSLIST',
      label: 'Cross-Listing',
      order: 2,
      status: 'IN_PROGRESS',
      data_version: 1,
      is_blocked: false,
      is_stale: true,
    },
    {
      stage_key: 'ALLOCATION',
      label: 'Allocation',
      order: 3,
      status: 'NOT_STARTED',
      data_version: 0,
      is_blocked: true,
      is_stale: false,
      upstream: ['SETUP', 'CROSSLIST'],
    },
  ];

  it('renders all stages with their labels and step numbers', () => {
    const onSelect = () => {};
    render(
      <StageRail
        stages={sampleStages}
        activeStageKey="SETUP"
        onSelectStage={onSelect}
      />
    );

    expect(screen.getByText('1.')).toBeDefined();
    expect(screen.getByText('Setup & Scope')).toBeDefined();
    expect(screen.getByText('2.')).toBeDefined();
    expect(screen.getByText('Cross-Listing')).toBeDefined();
    expect(screen.getByText('3.')).toBeDefined();
    expect(screen.getByText('Allocation')).toBeDefined();
  });

  it('triggers onSelectStage when a stage is clicked', () => {
    let selected = null;
    render(
      <StageRail
        stages={sampleStages}
        activeStageKey="SETUP"
        onSelectStage={(key) => { selected = key; }}
      />
    );

    const crosslistBtn = screen.getByText('Cross-Listing').closest('button');
    fireEvent.click(crosslistBtn);
    expect(selected).toBe('CROSSLIST');
  });

  it('displays version badge when data_version > 0', () => {
    render(
      <StageRail
        stages={sampleStages}
        activeStageKey="SETUP"
        onSelectStage={() => {}}
      />
    );

    expect(screen.getAllByText('v1').length).toBe(2);
  });
});
