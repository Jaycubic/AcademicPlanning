#!/usr/bin/env node
// Runs the legacy string-built sports_attendance WHERE clause and the parameterised one on the CLONE for
// real filter values taken from the data, and asserts identical result sets.
// cwd = ~/acp-stress/app/server (branch checkout). Refuses anything but academicplanning2.
'use strict';
const path = require('path');
const req = (m) => require(path.join(process.cwd(), 'node_modules', m));
req('dotenv').config();
if (process.env.DBP_NAME !== 'academicplanning2') { console.error('refusing: clone only'); process.exit(2); }
const { Client } = req('pg');
const { buildSportsAttendanceFilter } = require(path.join(process.cwd(), 'utils', 'sportsAttendanceFilter'));

const RX = (n) => `REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\${n}', 'g')`;
function legacy(f) { // verbatim logic of the pre-fix controller
  const c = [];
  const list = (s) => s.split(',').map((x) => `'${x.trim()}'`).join(',');
  if (f.search) c.push(`(sa.stu_num ILIKE '%${f.search}%' OR sa.student_name ILIKE '%${f.search}%' OR ${RX(1)} ILIKE '%${f.search}%' OR ${RX(4)} ILIKE '%${f.search}%')`);
  if (f.coach_name) c.push(`sa.coach_name = '${f.coach_name}'`);
  if (f.sport_name) c.push(`${RX(4)} = '${f.sport_name}'`);
  if (f.course_codes) c.push(`${RX(1)} IN (${list(f.course_codes)})`);
  if (f.sections) c.push(`${RX(2)} IN (${list(f.sections)})`);
  if (f.academic_years) c.push(`${RX(3)} IN (${list(f.academic_years)})`);
  if (f.sport_names) c.push(`${RX(4)} IN (${list(f.sport_names)})`);
  if (f.terms) c.push(`term IN (${list(f.terms)})`);
  if (f.sports_courses) c.push(`sa.sports_course IN (${list(f.sports_courses)})`);
  if (f.academic_year) c.push(`${RX(3)} = '${f.academic_year}'`);
  if (f.section) c.push(`${RX(2)} = '${f.section}'`);
  return c;
}
// :name replacements -> $n parameters for node-postgres
function toPg(conds, repl) {
  const params = [];
  const sql = conds.join(' AND ').replace(/:(\w+)/g, (m, k) => {
    if (!(k in repl)) return m;
    const v = repl[k];
    if (Array.isArray(v)) return v.map((x) => { params.push(x); return `$${params.length}`; }).join(',');
    params.push(v); return `$${params.length}`;
  });
  return { sql, params };
}

(async () => {
  const c = new Client({ host: process.env.DBP_HOST, port: +process.env.DBP_PORT || 5432, user: process.env.DBP_USER, password: process.env.DBP_PASSWORD, database: process.env.DBP_NAME });
  await c.connect();
  const pick = async (sql) => (await c.query(sql)).rows.map((r) => Object.values(r)[0]).filter(Boolean);
  const courses = await pick('select distinct sports_course from app.sports_attendance where sports_course is not null limit 6');
  const coaches = await pick('select distinct coach_name from app.sports_attendance where coach_name is not null limit 3');
  const terms = await pick('select distinct term from app.sports_attendance where term is not null limit 3');
  const parts = courses.map((s) => s.match(/^(.*?)-(.*?)-(.*?)-(.*)$/)).filter(Boolean);
  const stu = await pick('select stu_num from app.sports_attendance limit 1');
  const cases = [
    {},
    { search: stu[0].slice(0, 4) },
    { search: parts[0] ? parts[0][4].slice(0, 3) : 'a' },
    { coach_name: coaches[0] },
    { sport_name: parts[0] && parts[0][4] },
    { course_codes: parts.slice(0, 2).map((p) => p[1]).join(',') },
    { sections: parts.slice(0, 2).map((p) => p[2]).join(', ') },
    { academic_years: parts[0] && parts[0][3] },
    { sport_names: parts.slice(0, 3).map((p) => p[4]).join(',') },
    { terms: terms.join(',') },
    { sports_courses: courses.slice(0, 3).join(',') },
    { academic_year: parts[1] && parts[1][3], section: parts[1] && parts[1][2] },
    { coach_name: coaches[1], terms: terms[0], sport_name: parts[2] && parts[2][4] },
  ];
  let ok = 0;
  // One snapshot for both queries: the stress instance's crons rewrite sports_attendance concurrently.
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  for (const f of cases) {
    const base = 'select id from app.sports_attendance sa';
    const l = legacy(f);
    const oldRows = (await c.query(`${base} ${l.length ? 'WHERE ' + l.join(' AND ') : ''} order by id`)).rows.map((r) => r.id);
    const { conditions, replacements } = buildSportsAttendanceFilter(f);
    const q = toPg(conditions, replacements);
    const newRows = (await c.query(`${base} ${conditions.length ? 'WHERE ' + q.sql : ''} order by id`, q.params)).rows.map((r) => r.id);
    const same = oldRows.length === newRows.length && oldRows.every((v, i) => v === newRows[i]);
    console.log(`${same ? 'SAME' : 'DIFF'} rows=${String(oldRows.length).padStart(6)} ${JSON.stringify(f)}`);
    if (same) ok++;
  }
  await c.query('COMMIT');
  console.log(`${ok}/${cases.length} filter combinations return identical rows`);
  await c.end();
  process.exit(ok === cases.length ? 0 : 1);
})().catch((e) => { console.error(e.message); process.exit(1); });
