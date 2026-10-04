// server/service/planning/__tests__/scopeResolver.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveScope, clearScopeCache } = require('../scopeResolver');
const { isActiveToken } = require('../activeFlag');

test('scopeResolver: unauthenticated user returns empty scope with UNAUTHENTICATED warning', async () => {
  clearScopeCache();
  const scope = await resolveScope(null);
  assert.equal(scope.is_admin, false);
  assert.deepEqual(scope.roles, []);
  assert.deepEqual(scope.schools, []);
  assert.deepEqual(scope.departments, []);
  assert.ok(scope.warnings.includes('UNAUTHENTICATED'));
});

test('scopeResolver: user with no email returns warning USER_HAS_NO_EMAIL', async () => {
  clearScopeCache();
  // Using an id that does not exist in DB
  const user = { userId: 99999999, username: 'noemail_user', role: 'user' };
  const scope = await resolveScope(user);
  assert.equal(scope.is_admin, false);
  assert.deepEqual(scope.roles, []);
  assert.ok(scope.warnings.includes('USER_HAS_NO_EMAIL'));
});

test('scopeResolver: admin with no email retains admin status', async () => {
  clearScopeCache();
  const user = { userId: 99999998, username: 'admin_noemail', role: 'admin' };
  const scope = await resolveScope(user);
  assert.equal(scope.is_admin, true);
  assert.deepEqual(scope.roles, ['ADMIN']);
  assert.ok(scope.warnings.includes('USER_HAS_NO_EMAIL'));
});

test('scopeResolver: cache caches per user ID and clearScopeCache clears it', async () => {
  clearScopeCache();
  const user = { userId: 99999997, username: 'cached_user', role: 'user' };
  const scope1 = await resolveScope(user);
  const scope2 = await resolveScope(user);
  assert.equal(scope1, scope2); // Same object reference from in-memory cache

  clearScopeCache(99999997);
  const scope3 = await resolveScope(user);
  assert.notEqual(scope1, scope3); // New object reference generated
});

test('activeFlag: isActiveToken supports various tokens and custom config', () => {
  assert.equal(isActiveToken('yes'), true);
  assert.equal(isActiveToken('YES'), true);
  assert.equal(isActiveToken('y'), true);
  assert.equal(isActiveToken('true'), true);
  assert.equal(isActiveToken(true), true);
  assert.equal(isActiveToken('1'), true);
  assert.equal(isActiveToken(1), true);
  assert.equal(isActiveToken('active'), true);
  assert.equal(isActiveToken('Active'), true);

  assert.equal(isActiveToken('no'), false);
  assert.equal(isActiveToken('0'), false);
  assert.equal(isActiveToken('false'), false);
  assert.equal(isActiveToken(false), false);
  assert.equal(isActiveToken(null), false);
  assert.equal(isActiveToken(undefined), false);

  // Custom tokens via array
  assert.equal(isActiveToken('enabled', ['enabled', 'on']), true);
  assert.equal(isActiveToken('yes', ['enabled', 'on']), false);

  // Custom tokens via cycle.config object
  const cycleConfig = {
    strength_filter: { active_values: ['confirmed', 'active'] },
  };
  assert.equal(isActiveToken('confirmed', cycleConfig), true);
  assert.equal(isActiveToken('yes', cycleConfig), false);
});
