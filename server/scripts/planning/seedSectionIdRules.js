// server/scripts/planning/seedSectionIdRules.js
'use strict';

/**
 * Task 6: Seed Section ID Rules
 * Idempotent: deletes previous rows with notes LIKE 'seed:%' and inserts standard rulebook rows.
 */

const { Op } = require('sequelize');
const sequelize = require('../../config/connection');
const { PlanSectionIdRule } = require('../../models/planning');

const SEED_RULES = [
  {
    priority: 10,
    batch_regex: '^UGLE\\d{4}/BDES\\d{4}$',
    unit_regex: 'TERM',
    program_prefix: 'UG',
    unit_token: 'TERM',
    number_mode: 'FIXED',
    fixed_number: 4,
    enabled: true,
    notes: 'seed:excel-2027-28',
  },
  {
    priority: 20,
    batch_regex: '^(UGLE|BDES)\\d{4}$',
    unit_regex: 'TERM',
    program_prefix: 'UG',
    unit_token: 'TERM',
    number_mode: 'FROM_SEMESTER',
    fixed_number: null,
    enabled: true,
    notes: 'seed:excel-2027-28',
  },
  {
    priority: 30,
    batch_regex: '^(UGLE|BDES)\\d{4}$',
    unit_regex: 'SEM',
    program_prefix: 'UG',
    unit_token: 'SEM',
    number_mode: 'FROM_SEMESTER',
    fixed_number: null,
    enabled: true,
    notes: 'seed:excel-2027-28',
  },
  {
    priority: 40,
    batch_regex: '^PG[BC]\\d{4}$',
    unit_regex: 'TERM',
    program_prefix: 'PG',
    unit_token: 'TERM',
    number_mode: 'FROM_SEMESTER',
    fixed_number: null,
    enabled: true,
    notes: 'seed:excel-2027-28',
  },
  {
    priority: 50,
    batch_regex: '^PGPEI\\d{4}$',
    unit_regex: 'TERM',
    program_prefix: 'PGPEI',
    unit_token: 'T',
    number_mode: 'FROM_SEMESTER',
    fixed_number: null,
    enabled: true,
    notes: 'seed:excel-2027-28',
  },
  {
    priority: 60,
    batch_regex: '^MSC\\d{4}$',
    unit_regex: 'SEM',
    program_prefix: 'MSC',
    unit_token: 'SEM',
    number_mode: 'FROM_SEMESTER',
    fixed_number: null,
    enabled: true,
    notes: 'seed:excel-2027-28',
  },
  {
    priority: 70,
    batch_regex: '^PHD\\d{4}$',
    unit_regex: 'SEM',
    program_prefix: 'PHD',
    unit_token: 'SEM',
    number_mode: 'FROM_SEMESTER',
    fixed_number: null,
    enabled: true,
    notes: 'seed:excel-2027-28',
  },
];

async function seed() {
  const t = await sequelize.transaction();
  try {
    console.log('Seeding section ID rules...');

    // Delete existing seeds
    const deletedCount = await PlanSectionIdRule.destroy({
      where: {
        notes: { [Op.like]: 'seed:%' },
      },
      transaction: t,
    });
    console.log(`Removed ${deletedCount} existing seed rule(s).`);

    // Insert new seeds
    const created = await PlanSectionIdRule.bulkCreate(SEED_RULES, {
      transaction: t,
      returning: true,
    });

    await t.commit();
    console.log(`Successfully seeded ${created.length} section ID rules.`);
    await sequelize.close();
  } catch (err) {
    await t.rollback();
    console.error('Failed to seed section ID rules:', err);
    try {
      await sequelize.close();
    } catch {}
    process.exit(1);
  }
}

if (require.main === module) {
  seed();
}

module.exports = { seed, SEED_RULES };
