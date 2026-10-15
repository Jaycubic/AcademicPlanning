// server/models/planning/__tests__/workflowModels.test.js
'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

describe('Workflow v2 Models & Schema Mapping', () => {
  const migrationsDir = path.resolve(__dirname, '../../../db/migrations/workflow_v2');
  const modelsDir = path.resolve(__dirname, '..');

  function getSqlColumns(filename, tableName) {
    const filePath = path.join(migrationsDir, filename);
    const sql = fs.readFileSync(filePath, 'utf8');
    const tableRegex = new RegExp(`CREATE TABLE IF NOT EXISTS app\\.${tableName}\\s*\\(([\\s\\S]*?)\\);`, 'i');
    const match = sql.match(tableRegex);
    assert.ok(match, `Could not find CREATE TABLE app.${tableName} in ${filename}`);

    const body = match[1];
    const lines = body.split('\n');
    const columns = [];

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('--') || line.startsWith('UNIQUE') || line.startsWith('CONSTRAINT') || line.startsWith('PRIMARY KEY') || line.startsWith('CHECK')) {
        continue;
      }
      const colMatch = line.match(/^([a-z_0-9]+)\s+/i);
      if (colMatch) {
        columns.push(colMatch[1].toLowerCase());
      }
    }
    return columns;
  }

  function getModelDefinition(modelFileName) {
    const filePath = path.join(modelsDir, modelFileName);
    const content = fs.readFileSync(filePath, 'utf8');

    // Extract table name
    const tableMatch = content.match(/tableName:\s*['"]([^'"]+)['"]/);
    assert.ok(tableMatch, `Could not find tableName in ${modelFileName}`);
    const tableName = tableMatch[1];

    // Extract schema
    const schemaMatch = content.match(/schema:\s*['"]([^'"]+)['"]/);
    assert.ok(schemaMatch, `Could not find schema in ${modelFileName}`);
    const schema = schemaMatch[1];

    // Extract define body
    const defineMatch = content.match(/sequelize\.define\(\s*['"][^'"]+['"],\s*\{([\s\S]*?)\},\s*\{/);
    assert.ok(defineMatch, `Could not find sequelize.define in ${modelFileName}`);

    const body = defineMatch[1];
    // Find all top-level attribute names (keys before ': {')
    const attrRegex = /^\s*([a-z_0-9]+):\s*\{/gim;
    const attributes = [];
    let m;
    while ((m = attrRegex.exec(body)) !== null) {
      attributes.push(m[1].toLowerCase());
    }

    return { tableName, schema, attributes };
  }

  const modelSpecs = [
    {
      file: 'PlanStageState.js',
      tableName: 'plan_stage_state',
      migrationFile: '001_stage_state.sql',
    },
    {
      file: 'PlanCrossListingRule.js',
      tableName: 'plan_cross_listing_rule',
      migrationFile: '002_cross_listing_rule.sql',
    },
    {
      file: 'PlanAllocationRun.js',
      tableName: 'plan_allocation_run',
      migrationFile: '003_allocation.sql',
    },
    {
      file: 'PlanAllocation.js',
      tableName: 'plan_allocation',
      migrationFile: '003_allocation.sql',
    },
    {
      file: 'PlanCourseDecision.js',
      tableName: 'plan_course_decision',
      migrationFile: '004_course_decision_and_capacity.sql',
    },
    {
      file: 'PlanCapacityReview.js',
      tableName: 'plan_capacity_review',
      migrationFile: '004_course_decision_and_capacity.sql',
    },
    {
      file: 'PlanElectiveImport.js',
      tableName: 'plan_elective_import',
      migrationFile: '005_elective_import_and_selection.sql',
    },
    {
      file: 'PlanElectiveSelection.js',
      tableName: 'plan_elective_selection',
      migrationFile: '005_elective_import_and_selection.sql',
    },
  ];

  for (const spec of modelSpecs) {
    test(`Model ${spec.file} maps to app.${spec.tableName} matching SQL columns`, () => {
      const modelDef = getModelDefinition(spec.file);
      assert.equal(modelDef.tableName, spec.tableName);
      assert.equal(modelDef.schema, 'app');

      const expectedColumns = getSqlColumns(spec.migrationFile, spec.tableName);

      for (const col of expectedColumns) {
        assert.ok(
          modelDef.attributes.includes(col),
          `Column "${col}" from ${spec.migrationFile} missing in model ${spec.file}`
        );
      }
    });
  }
});
