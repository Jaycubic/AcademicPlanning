'use strict';
// Lists active staff users for the Program Change approver-pool picker. Only id, username, email and department are
// selected (never password or token columns). The search term is a bound parameter.

const MAX_LIMIT = 1000;

async function listActiveUsers(db, { search = '', limit } = {}) {
  const safeLimit = Number.isInteger(limit) && limit > 0 && limit <= MAX_LIMIT ? limit : MAX_LIMIT;
  const rows = await db.query(
    `SELECT id, username, email, department
       FROM app.users
      WHERE is_active = true
        AND (:search = '' OR username ILIKE '%' || :search || '%' OR email ILIKE '%' || :search || '%')
      ORDER BY username
      LIMIT :limit`,
    { replacements: { search: String(search ?? '').trim(), limit: safeLimit }, type: 'SELECT' }
  );
  return rows.map((r) => ({ id: r.id, username: r.username, email: r.email, department: r.department ?? null }));
}

module.exports = { listActiveUsers, MAX_LIMIT };
