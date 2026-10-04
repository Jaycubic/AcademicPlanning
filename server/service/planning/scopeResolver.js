// server/service/planning/scopeResolver.js
'use strict';

const sequelize = require('../../config/connection');
const User = require('../../models/User');
const School = require('../../models/School');
const Department = require('../../models/Department');
const { isActiveToken } = require('./activeFlag');

// Cache mapping userId -> { data, expiresAt }
const scopeCache = new Map();
const SCOPE_TTL_MS = 60 * 1000; // 60 seconds

/**
 * Clears scope cache for a specific user or entirely.
 * @param {string|number} [userId]
 */
function clearScopeCache(userId) {
  if (userId !== undefined && userId !== null) {
    scopeCache.delete(String(userId));
  } else {
    scopeCache.clear();
  }
}

/**
 * Resolves user identity into planning access scope (Admin, Dean, HOD).
 *
 * @param {object} user - req.user from JWT payload ({ userId, username, role })
 * @returns {Promise<{ is_admin: boolean, roles: string[], email: string, schools: object[], departments: object[], warnings: string[] }>}
 */
async function resolveScope(user) {
  if (!user) {
    return {
      is_admin: false,
      roles: [],
      email: '',
      schools: [],
      departments: [],
      warnings: ['UNAUTHENTICATED'],
    };
  }

  const cacheKey = String(user.userId || user.id || 'anonymous');
  const cached = scopeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const isAdmin = user.role === 'admin';
  const warnings = [];

  // 1. Load User email
  let userEmail = '';
  try {
    const userRecord = await User.findOne({
      where: {
        ...(user.userId ? { user_id: user.userId } : { id: user.id }),
      },
      attributes: ['id', 'user_id', 'email', 'is_active'],
    });

    if (userRecord && userRecord.email) {
      userEmail = String(userRecord.email).trim().toLowerCase();
    }
  } catch (err) {
    console.error('[scopeResolver] Error loading user record:', err.message);
  }

  if (!userEmail) {
    warnings.push('USER_HAS_NO_EMAIL');
    const emptyResult = {
      is_admin: isAdmin,
      roles: isAdmin ? ['ADMIN'] : [],
      email: '',
      schools: [],
      departments: [],
      warnings,
    };
    scopeCache.set(cacheKey, { data: emptyResult, expiresAt: Date.now() + SCOPE_TTL_MS });
    return emptyResult;
  }

  // 2. Query HOD records
  const hodDeptIds = new Set();
  try {
    const hodRows = await sequelize.query(
      `SELECT department_id, active 
       FROM app.hod 
       WHERE lower(trim(email)) = :email`,
      {
        replacements: { email: userEmail },
        type: sequelize.QueryTypes.SELECT,
      }
    );

    for (const row of hodRows) {
      if (row.department_id && isActiveToken(row.active)) {
        hodDeptIds.add(Number(row.department_id));
      }
    }
  } catch (err) {
    console.error('[scopeResolver] Error querying HOD:', err.message);
  }

  // 3. Query Dean records (schools where email is listed in school.email_id)
  const deanSchoolIds = new Set();
  const deanDeptIds = new Set();
  try {
    const deanSchoolRows = await sequelize.query(
      `SELECT id, code, description, email_id 
       FROM app.school 
       WHERE :email = ANY(string_to_array(lower(regexp_replace(coalesce(email_id, ''), '\\s', '', 'g')), ','))`,
      {
        replacements: { email: userEmail },
        type: sequelize.QueryTypes.SELECT,
      }
    );

    for (const s of deanSchoolRows) {
      deanSchoolIds.add(Number(s.id));
    }

    if (deanSchoolIds.size > 0) {
      const deanDepts = await Department.findAll({
        where: {
          school_id: Array.from(deanSchoolIds),
        },
        attributes: ['id'],
        raw: true,
      });
      for (const d of deanDepts) {
        deanDeptIds.add(Number(d.id));
      }
    }
  } catch (err) {
    console.error('[scopeResolver] Error querying Dean schools:', err.message);
  }

  // 4. Union: department_ids = hodDepts ∪ deanDepts
  const allDeptIds = new Set([...hodDeptIds, ...deanDeptIds]);

  // Load department details
  let departmentObjects = [];
  const deptSchoolIds = new Set();
  if (allDeptIds.size > 0) {
    const deptRows = await Department.findAll({
      where: {
        id: Array.from(allDeptIds),
      },
      attributes: ['id', 'description', 'school_id'],
      order: [['id', 'ASC']],
      raw: true,
    });

    departmentObjects = deptRows.map(d => {
      const dId = Number(d.id);
      if (d.school_id) deptSchoolIds.add(Number(d.school_id));
      return {
        id: dId,
        description: d.description,
        school_id: d.school_id ? Number(d.school_id) : null,
        is_hod: hodDeptIds.has(dId),
        is_dean: deanDeptIds.has(dId),
      };
    });
  }

  // 5. School IDs = deanSchools ∪ schools of hodDepts
  const allSchoolIds = new Set([...deanSchoolIds, ...deptSchoolIds]);
  let schoolObjects = [];
  if (allSchoolIds.size > 0) {
    const schoolRows = await School.findAll({
      where: {
        id: Array.from(allSchoolIds),
      },
      attributes: ['id', 'code', 'description'],
      order: [['id', 'ASC']],
      raw: true,
    });

    schoolObjects = schoolRows.map(s => ({
      id: Number(s.id),
      code: s.code,
      description: s.description,
    }));
  }

  // Determine roles
  const roles = [];
  if (isAdmin) roles.push('ADMIN');
  if (deanSchoolIds.size > 0) roles.push('DEAN');
  if (hodDeptIds.size > 0) roles.push('HOD');

  const result = {
    is_admin: isAdmin,
    roles,
    email: userEmail,
    schools: schoolObjects,
    departments: departmentObjects,
    warnings,
  };

  scopeCache.set(cacheKey, { data: result, expiresAt: Date.now() + SCOPE_TTL_MS });
  return result;
}

module.exports = {
  resolveScope,
  clearScopeCache,
};
