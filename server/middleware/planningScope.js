// server/middleware/planningScope.js
'use strict';

const { resolveScope } = require('../service/planning/scopeResolver');

/**
 * Middleware that resolves and attaches planning scope to req.planningScope.
 */
async function attachScope(req, res, next) {
  try {
    if (!req.user) {
      req.planningScope = {
        is_admin: false,
        roles: [],
        email: '',
        schools: [],
        departments: [],
        warnings: ['UNAUTHENTICATED'],
      };
      return next();
    }

    req.planningScope = await resolveScope(req.user);
    next();
  } catch (err) {
    console.error('[attachScope] Failed to resolve planning scope:', err.message);
    return res.status(500).json({
      code: 'SCOPE_ERROR',
      message: 'Failed to resolve planning access scope',
    });
  }
}

module.exports = {
  attachScope,
};
