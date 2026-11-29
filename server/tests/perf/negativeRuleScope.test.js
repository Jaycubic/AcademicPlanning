'use strict';
// Negative prerequisites must follow the rule's Major / Minor scope strictly:
//   major only        -> every student of that major (whatever their minor)
//   minor only        -> every student of that minor (whatever their major)
//   major AND minor   -> only students holding BOTH
//   neither           -> INVALID record: applies to nobody
// The DB stores "not set" as '' (empty string), not NULL.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  scopeValue, ruleAppliesToStudent, addNegativeRule, batchMatches,
} = require('../../utils/negativeRuleScope');

test('scopeValue treats blank / Undeclared / whitespace as not set', () => {
  assert.equal(scopeValue(''), null);
  assert.equal(scopeValue('   '), null);
  assert.equal(scopeValue(null), null);
  assert.equal(scopeValue(undefined), null);
  assert.equal(scopeValue('Undeclared Major'), null);
  assert.equal(scopeValue('  Business   Analytics  & AI '), 'Business Analytics & AI');
});

test('major-only rule applies to every student of that major, with or without a minor', () => {
  const rule = { major: 'Economics', minor: '' };
  assert.equal(ruleAppliesToStudent(rule, 'Economics', ''), true);
  assert.equal(ruleAppliesToStudent(rule, 'Economics', 'Psychology'), true);
  assert.equal(ruleAppliesToStudent(rule, 'Finance', ''), false);
  assert.equal(ruleAppliesToStudent(rule, '', 'Psychology'), false);
});

test('minor-only rule applies to every student of that minor, whatever their major', () => {
  const rule = { major: '', minor: 'Psychology' };
  assert.equal(ruleAppliesToStudent(rule, 'Economics', 'Psychology'), true);
  assert.equal(ruleAppliesToStudent(rule, '', 'Psychology'), true);
  assert.equal(ruleAppliesToStudent(rule, 'Economics', 'Music'), false);
  assert.equal(ruleAppliesToStudent(rule, 'Economics', ''), false);
});

test('major+minor rule applies only when BOTH match', () => {
  const rule = { major: 'Economics', minor: 'Psychology' };
  assert.equal(ruleAppliesToStudent(rule, 'Economics', 'Psychology'), true);
  assert.equal(ruleAppliesToStudent(rule, 'Economics', 'Music'), false);
  assert.equal(ruleAppliesToStudent(rule, 'Economics', ''), false);
  assert.equal(ruleAppliesToStudent(rule, 'Finance', 'Psychology'), false);
});

test('a rule with neither major nor minor is invalid and applies to nobody', () => {
  assert.equal(ruleAppliesToStudent({ major: '', minor: '' }, 'Economics', 'Music'), false);
  assert.equal(ruleAppliesToStudent({ major: null, minor: null }, '', ''), false);
});

test('matching is exact on name (no partial / case-folded matches) but ignores stray spaces', () => {
  const rule = { major: 'Economics', minor: '' };
  assert.equal(ruleAppliesToStudent(rule, 'Economics ', ''), true);
  assert.equal(ruleAppliesToStudent(rule, 'Economics  and Finance', ''), false);
  assert.equal(ruleAppliesToStudent(rule, 'economics', ''), false);
});

test('batchMatches is exact on the batch code (UGLE2023 is not UGLE2024, nor a substring)', () => {
  assert.equal(batchMatches('UGLE2023', 'UGLE2023'), true);
  assert.equal(batchMatches(' UGLE2023 ', 'UGLE2023'), true);
  assert.equal(batchMatches('UGLE2024', 'UGLE2023'), false);
  assert.equal(batchMatches('UGLE20231', 'UGLE2023'), false);
  assert.equal(batchMatches('', 'UGLE2023'), false);
  assert.equal(batchMatches(null, 'UGLE2023'), false);
});

test('addNegativeRule: major-only rule lands in the major map with no minor scope, and is bidirectional', () => {
  const maps = { majorNegMap: {}, minorNegMap: {} };
  addNegativeRule(maps, { major: 'Economics', minor: '', mainCourse: 'ECON101', replacements: ['ECON102'] });
  assert.deepEqual(maps.minorNegMap, {});
  assert.deepEqual(maps.majorNegMap.Economics.ECON101, [{ minor: null, replacements: ['ECON102'] }]);
  assert.deepEqual(maps.majorNegMap.Economics.ECON102, [{ minor: null, replacements: ['ECON101'] }]);
});

test('addNegativeRule: minor-only rule lands only in the minor map', () => {
  const maps = { majorNegMap: {}, minorNegMap: {} };
  addNegativeRule(maps, { major: '', minor: 'Psychology', mainCourse: 'PSY101', replacements: ['PSY102'] });
  assert.deepEqual(maps.majorNegMap, {});
  assert.deepEqual(maps.minorNegMap.Psychology.PSY101, [{ major: null, replacements: ['PSY102'] }]);
});

test('addNegativeRule: major+minor rule is recorded in both maps with the other side as scope', () => {
  const maps = { majorNegMap: {}, minorNegMap: {} };
  addNegativeRule(maps, { major: 'Economics', minor: 'Psychology', mainCourse: 'X1', replacements: ['X2'] });
  assert.deepEqual(maps.majorNegMap.Economics.X1, [{ minor: 'Psychology', replacements: ['X2'] }]);
  assert.deepEqual(maps.minorNegMap.Psychology.X1, [{ major: 'Economics', replacements: ['X2'] }]);
});

test('addNegativeRule: a rule with neither major nor minor is ignored, duplicates are not repeated', () => {
  const maps = { majorNegMap: {}, minorNegMap: {} };
  addNegativeRule(maps, { major: '', minor: '', mainCourse: 'A', replacements: ['B'] });
  assert.deepEqual(maps, { majorNegMap: {}, minorNegMap: {} });
  addNegativeRule(maps, { major: 'M', minor: '', mainCourse: 'A', replacements: ['B'] });
  addNegativeRule(maps, { major: 'M', minor: '', mainCourse: 'A', replacements: ['B'] });
  assert.equal(maps.majorNegMap.M.A.length, 1);
});

// ── clash detection used by the negative-prerequisite worker ──
const { findNegativeClashes } = require('../../utils/negativeRuleScope');

const rule = (major, minor, course, others) => ({ major, minor, course_code: course, negative_prerequisites: others });

test('findNegativeClashes: a major-only rule flags every student of that major, with any minor', () => {
  const rules = [rule('Economics', '', 'ECON101', 'ECON102')];
  const both = new Set(['ECON101', 'ECON102']);
  assert.deepEqual(findNegativeClashes(both, rules, 'Economics', 'Music'), ['ECON101 and ECON102']);
  assert.deepEqual(findNegativeClashes(both, rules, 'Economics', ''), ['ECON101 and ECON102']);
  assert.deepEqual(findNegativeClashes(both, rules, 'Finance', ''), []);
});

test('findNegativeClashes: a major+minor rule flags only students holding both', () => {
  const rules = [rule('Economics', 'Psychology', 'X1', 'X2')];
  const both = new Set(['X1', 'X2']);
  assert.equal(findNegativeClashes(both, rules, 'Economics', 'Psychology').length, 1);
  assert.equal(findNegativeClashes(both, rules, 'Economics', 'Music').length, 0);
  assert.equal(findNegativeClashes(both, rules, 'Finance', 'Psychology').length, 0);
});

test('findNegativeClashes: several rules for the same course do not overwrite each other', () => {
  const rules = [
    rule('Economics', '', 'C1', 'C2'),
    rule('Finance', '', 'C1', 'C3'),
  ];
  assert.deepEqual(findNegativeClashes(new Set(['C1', 'C2']), rules, 'Economics', ''), ['C1 and C2']);
  assert.deepEqual(findNegativeClashes(new Set(['C1', 'C3']), rules, 'Finance', ''), ['C1 and C3']);
  assert.deepEqual(findNegativeClashes(new Set(['C1', 'C3']), rules, 'Economics', ''), []);
});

test('findNegativeClashes: a rule with no major and no minor is invalid and never flags anyone', () => {
  const rules = [rule('', '', 'FINC221', 'FINC202')];
  assert.deepEqual(findNegativeClashes(new Set(['FINC221', 'FINC202']), rules, 'Economics', 'Music'), []);
  assert.deepEqual(findNegativeClashes(new Set(['FINC221', 'FINC202']), rules, '', ''), []);
});

test('findNegativeClashes: slash lists and lower-case codes are handled', () => {
  const rules = [rule('M', '', 'finc221', 'FINC202/finc203')];
  assert.deepEqual(findNegativeClashes(new Set(['FINC221', 'FINC203']), rules, 'M', ''), ['FINC203 and FINC221']);
});

test('findNegativeClashes: reports each clash once even when both directions are stored', () => {
  const rules = [rule('M', '', 'A', 'B'), rule('M', '', 'B', 'A')];
  assert.deepEqual(findNegativeClashes(new Set(['A', 'B']), rules, 'M', ''), ['A and B']);
});
