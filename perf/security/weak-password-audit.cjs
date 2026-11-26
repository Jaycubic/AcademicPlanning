#!/usr/bin/env node
// Count accounts whose bcrypt hash matches a well-known default password (run on the CLONE only,
// cwd = ~/acp-stress/app/server). Prints user ids, usernames and roles, never a password or hash.
'use strict';
const path = require('path');
const req = (m) => require(path.join(process.cwd(), 'node_modules', m));
req('dotenv').config();
if (process.env.DBP_NAME !== 'academicplanning2') { console.error(`refusing: DBP_NAME=${process.env.DBP_NAME}`); process.exit(2); }

const bcrypt = req('bcrypt');
const { Client } = req('pg');
const DEFAULTS = ['12345678', '123456', 'password', 'Password@123', 'flame@123', 'Flame@123', 'flame123', 'admin', 'admin123', 'Welcome@123'];

(async () => {
  const c = new Client({ host: process.env.DBP_HOST, port: +process.env.DBP_PORT || 5432, user: process.env.DBP_USER, password: process.env.DBP_PASSWORD, database: process.env.DBP_NAME });
  await c.connect();
  const { rows } = await c.query('select u.id, u.username, r.name as role, u.password from app.users u left join app.roles r on r.id = u.role_id');
  const hits = [];
  for (const u of rows) {
    if (!u.password || !/^\$2[aby]\$/.test(u.password)) { hits.push({ id: u.id, username: u.username, role: u.role, issue: 'not a bcrypt hash' }); continue; }
    for (const p of DEFAULTS) {
      if (await bcrypt.compare(p, u.password)) { hits.push({ id: u.id, username: u.username, role: u.role, issue: 'well-known default password' }); break; }
    }
    if (u.username && await bcrypt.compare(u.username, u.password)) hits.push({ id: u.id, username: u.username, role: u.role, issue: 'password equals username' });
  }
  console.log(JSON.stringify({ accounts: rows.length, flagged: hits.length, hits }, null, 1));
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
