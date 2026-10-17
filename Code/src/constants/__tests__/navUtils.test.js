// src/constants/__tests__/navUtils.test.js
import { describe, it, expect } from 'vitest';
import { isChildActive, findActiveGroup, pickLandingHref } from '../navUtils';

describe('navUtils', () => {
  it('isChildActive: does not match partial href when not a subpath', () => {
    const child = { name: 'Annexure', href: '/annexure' };
    expect(isChildActive(child, '/annexure')).toBe(true);
    expect(isChildActive(child, '/annexureStudent')).toBe(false);
    expect(isChildActive(child, '/annexure/123')).toBe(true);
  });

  it('isChildActive: respects activePrefixes', () => {
    const child = {
      name: 'Planning Grid',
      href: '/planning/grid',
      activePrefixes: ['/planning/grid'],
    };
    expect(isChildActive(child, '/planning/grid')).toBe(true);
    expect(isChildActive(child, '/planning/grid/anything')).toBe(true);
    expect(isChildActive(child, '/planning/console')).toBe(false);
  });

  it('findActiveGroup: correctly identifies active group', () => {
    const navData = [
      {
        type: 'group',
        name: 'Academic Planning',
        children: [
          { name: 'Course Allocation', href: '/annexureStudent', activePrefixes: ['/annexureStudent'] },
          { name: 'Planning Grid', href: '/planning/grid', activePrefixes: ['/planning/grid'] },
        ],
      },
      {
        type: 'group',
        name: 'Planning References',
        children: [
          { name: 'Annexure Records', href: '/annexure' },
        ],
      },
    ];

    expect(findActiveGroup(navData, '/annexure')?.name).toBe('Planning References');
    expect(findActiveGroup(navData, '/annexureStudent')?.name).toBe('Academic Planning');
    expect(findActiveGroup(navData, '/planning/grid/42')?.name).toBe('Academic Planning');
    expect(findActiveGroup(navData, '/dashboard')).toBeUndefined();
  });

  it('findActiveGroup: supports direct single-item nav entries', () => {
    const navData = [
      { name: 'Academic Planning', href: '/planning', activePrefixes: ['/planning'] },
      { name: 'Annexure', href: '/annexure' },
    ];

    expect(findActiveGroup(navData, '/planning/2026/sectioning')?.name).toBe('Academic Planning');
    expect(findActiveGroup(navData, '/annexure')).toBeUndefined();
  });

  it('pickLandingHref: returns role landing child or falls back', () => {
    const group = {
      children: [
        { name: 'Admin Console', href: '/planning/console', roles: ['admin'], landingRoles: ['admin'] },
        { name: 'Workspace', href: '/planning/workspace', roles: ['admin', 'Faculty'], landingRoles: ['Faculty'] },
        { name: 'General', href: '/planning/general', roles: ['user'] },
      ],
    };

    expect(pickLandingHref(group, 'admin')).toBe('/planning/console');
    expect(pickLandingHref(group, 'Faculty')).toBe('/planning/workspace');
    expect(pickLandingHref(group, 'user')).toBe('/planning/general');
    expect(pickLandingHref(group, 'UnknownRole')).toBe('/planning/console');
  });
});
