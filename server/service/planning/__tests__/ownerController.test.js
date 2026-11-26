// server/service/planning/__tests__/ownerController.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

const Op = {
  or: Symbol('or'),
  and: Symbol('and'),
  iLike: Symbol('iLike'),
  ne: Symbol('ne'),
};

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain) {
  if (request === 'sequelize') return 'mock-sequelize';
  return origResolve.call(this, request, parent, isMain);
};

const dataTypesHandler = {
  get: () => new Proxy((...args) => 'MOCK_TYPE', dataTypesHandler),
};
const DataTypes = new Proxy({}, dataTypesHandler);

require.cache['mock-sequelize'] = {
  id: 'mock-sequelize',
  filename: 'mock-sequelize',
  loaded: true,
  exports: { Op, DataTypes },
};

const fakeModule = (exportsObj) => ({
  id: 'mock',
  filename: 'mock',
  loaded: true,
  exports: exportsObj,
});

const createModelMock = () => {
  const m = {
    hasMany: () => {},
    belongsTo: () => {},
    findAndCountAll: async () => ({ count: 0, rows: [] }),
  };
  return m;
};

require.cache[require.resolve('../../../config/connection')] = fakeModule({
  define: () => createModelMock(),
});
require.cache[require.resolve('../../../models/Department')] = fakeModule({ findAll: async () => [] });
require.cache[require.resolve('../../../models/School')] = fakeModule({ findAll: async () => [] });
require.cache[require.resolve('../../../models/Area')] = fakeModule({ findAll: async () => [] });
require.cache[require.resolve('../auditLogger')] = fakeModule({ logAudit: async () => {} });

const { PlanCourseOwner } = require('../../../models/planning');
const ownerController = require('../../../modules/planning/controllers/planning/ownerController');

test('ownerController.listOwners: filters unresolved=true correctly', async () => {
  let capturedQuery = null;
  const originalFindAndCountAll = PlanCourseOwner.findAndCountAll;

  PlanCourseOwner.findAndCountAll = async (options) => {
    capturedQuery = options;
    return {
      count: 2,
      rows: [
        { course_code: 'BIO101', department_id: null, school_id: null },
        { course_code: 'HIST101', department_id: 1, school_id: null },
      ],
    };
  };

  try {
    const req = {
      query: {
        unresolved: 'true',
        q: 'BIO',
        department: 'Life Sciences',
        page: '1',
        limit: '20',
      },
    };

    let sentData = null;
    const res = {
      json(payload) {
        sentData = payload;
        return this;
      },
    };

    await ownerController.listOwners(req, res);

    assert.ok(capturedQuery);
    assert.equal(capturedQuery.limit, 20);
    assert.equal(capturedQuery.offset, 0);

    const andConditions = capturedQuery.where[Op.and];
    assert.ok(Array.isArray(andConditions));
    assert.equal(andConditions.length, 3);

    // Verify unresolved condition
    const unresolvedCond = andConditions.find(c => c[Op.or] && c[Op.or].some(sc => sc.department_id === null));
    assert.ok(unresolvedCond, 'Must include unresolved condition checking null department_id or school_id');

    // Verify response envelope
    assert.equal(sentData.meta.total, 2);
    assert.equal(sentData.data.length, 2);
  } finally {
    PlanCourseOwner.findAndCountAll = originalFindAndCountAll;
  }
});

test('ownerController.listOwners: filters unresolved=false correctly', async () => {
  let capturedQuery = null;
  const originalFindAndCountAll = PlanCourseOwner.findAndCountAll;

  PlanCourseOwner.findAndCountAll = async (options) => {
    capturedQuery = options;
    return { count: 10, rows: [] };
  };

  try {
    const req = {
      query: {
        unresolved: 'false',
      },
    };

    let sentData = null;
    const res = {
      json(payload) {
        sentData = payload;
        return this;
      },
    };

    await ownerController.listOwners(req, res);

    assert.ok(capturedQuery);
    const andConditions = capturedQuery.where[Op.and];
    assert.ok(Array.isArray(andConditions));
    assert.ok(andConditions.some(c => c.department_id && c.school_id));
    assert.equal(sentData.meta.total, 10);
  } finally {
    PlanCourseOwner.findAndCountAll = originalFindAndCountAll;
  }
});
