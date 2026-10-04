// server/service/planning/sectionOps.js
'use strict';

const { lettersFor, loadLetterSource } = require('./sectionLetters');
const { resolveRule, buildSectionId } = require('./sectionIdBuilder');
const { normalizeSemester } = require('./normalizers');
const { logAudit } = require('./auditLogger');

function getModels() {
  const models = require('../../models/planning');
  const SectionCoding = require('../../models/SectionCoding');
  return { ...models, SectionCoding };
}

/**
 * Tokenizes letter string into consecutive identical letter tokens.
 * "MNAABBCCDD" -> ['M', 'N', 'AA', 'BB', 'CC', 'DD']
 * "ABCD" -> ['A', 'B', 'C', 'D']
 * "AA" -> ['AA']
 * @param {string|null|undefined} letterStr
 * @returns {string[]}
 */
function tokenize(letterStr) {
  if (!letterStr || typeof letterStr !== 'string') return [];
  const upper = letterStr.trim().toUpperCase();
  const tokens = upper.match(/([A-Z])\1*/g);
  return tokens || [];
}

/**
 * Extracts section letters from a section ID (e.g. 'UGSEM3A' -> 'A', 'UGTERM4ABCD' -> 'ABCD').
 * @param {string|null|undefined} sectionId
 * @returns {string}
 */
function extractLettersFromSectionId(sectionId) {
  if (!sectionId || typeof sectionId !== 'string') return '';
  const match = sectionId.trim().toUpperCase().match(/(?:SEM|TERM|T)\d+([A-Z]*)$/i);
  return match && match[1] ? match[1] : '';
}

/**
 * Splits capacity/enrolled evenly across count sections, ceil first.
 * e.g. 150 split 4 ways -> [38, 38, 37, 37]
 * 101 split 2 ways -> [51, 50]
 * 150 split 6 ways -> [25, 25, 25, 25, 25, 25]
 * @param {number} total
 * @param {number} count
 * @returns {number[]}
 */
function splitCapacityEven(total, count) {
  if (count <= 0) return [];
  const safeTotal = Math.max(0, parseInt(total, 10) || 0);
  const base = Math.floor(safeTotal / count);
  const extra = safeTotal % count;
  const result = [];
  for (let i = 0; i < count; i++) {
    result.push(i < extra ? base + 1 : base);
  }
  return result;
}

/**
 * Pure helper to assign letters and section IDs to a list of sections.
 * @param {object} params
 * @param {Array<object>} params.sections - array of active section objects in seq order
 * @param {Set<string>} [params.used] - initial set of used letter tokens
 * @param {string[]|null} [params.source] - custom letters source or null
 * @param {object|null} params.rule - matched section ID rule
 * @param {object|null} params.parsed - parsed semester object
 * @param {'NONE'|'A'} [params.singleSectionSuffix='NONE']
 * @returns {{ sections: Array<object>, warnings: string[] }}
 */
function assignLetters({
  sections = [],
  used = new Set(),
  source = null,
  rule = null,
  parsed = null,
  singleSectionSuffix = 'NONE',
}) {
  const warnings = [];
  const usedTokens = new Set(used);

  // Pre-seed usedTokens with letters from locked sections and merged sections
  for (const sec of sections) {
    if (sec.is_merged && sec.section_letters) {
      for (const t of tokenize(sec.section_letters)) {
        usedTokens.add(t);
      }
    } else if (sec.locked && sec.section_letters) {
      for (const t of tokenize(sec.section_letters)) {
        usedTokens.add(t);
      }
    }
  }

  const total = sections.length;
  let letterIdx = 0;

  function getNextFreeLetter() {
    while (true) {
      const candidate = source && letterIdx < source.length ? source[letterIdx] : lettersFor(letterIdx);
      letterIdx++;
      if (!usedTokens.has(candidate)) {
        usedTokens.add(candidate);
        return candidate;
      }
    }
  }

  const assigned = [];
  for (const sec of sections) {
    const copy = { ...sec };

    // 1. Locked manual section with section_id: skip renumbering
    if (copy.locked && copy.source === 'MANUAL' && copy.section_id) {
      assigned.push(copy);
      continue;
    }

    // 2. Merged section: keep its merged letters, ensure section_id carries them
    if (copy.is_merged) {
      if (rule && parsed && copy.section_letters) {
        copy.section_id = buildSectionId(rule, parsed, copy.section_letters, {
          totalSections: 2,
          singleSectionSuffix: 'A',
        });
      }
      assigned.push(copy);
      continue;
    }

    // 3. Single section with suffix 'NONE'
    if (total === 1 && singleSectionSuffix === 'NONE') {
      const oldId = copy.section_id;
      copy.section_letters = null;
      if (rule && parsed) {
        copy.section_id = buildSectionId(rule, parsed, null, {
          totalSections: 1,
          singleSectionSuffix: 'NONE',
        });
      }
      assigned.push(copy);
      continue;
    }

    // 4. Multi-section or single section with suffix 'A'
    const oldId = copy.section_id;
    const letter = getNextFreeLetter();
    copy.section_letters = letter;
    if (rule && parsed) {
      copy.section_id = buildSectionId(rule, parsed, letter, {
        totalSections: total,
        singleSectionSuffix,
      });
    }

    // Check if a previously bare ID was renamed to ...A
    if (oldId && copy.section_id && oldId !== copy.section_id && !oldId.endsWith('A') && copy.section_id.endsWith('A')) {
      warnings.push(`Section ${oldId} was renamed to ${copy.section_id}`);
    }

    assigned.push(copy);
  }

  // Check for duplicate section_id among active sections
  const idMap = new Map();
  for (const sec of assigned) {
    if (sec.section_id) {
      if (idMap.has(sec.section_id)) {
        const err = new Error(`Duplicate section ID generated: ${sec.section_id}`);
        err.http = 409;
        err.code = 'DUPLICATE_SECTION_ID';
        throw err;
      }
      idMap.set(sec.section_id, true);
    }
  }

  return { sections: assigned, warnings };
}

/**
 * Recomputes and updates section IDs for all active sections of an offering.
 * Transactional — single source of truth for section IDs in Node.
 * @param {number} offeringId
 * @param {object} transaction - Sequelize transaction
 * @returns {Promise<{ warnings: string[], sections: Array<object> }>}
 */
async function recomputeIds(offeringId, transaction) {
  const { PlanOffering, PlanSection, PlanSectionIdRule, PlanCycle, SectionCoding } = getModels();
  const offering = await PlanOffering.findByPk(offeringId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!offering) {
    const err = new Error(`Offering ${offeringId} not found`);
    err.http = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  const cycle = await PlanCycle.findByPk(offering.cycle_id, { transaction });
  const singleSectionSuffix = cycle?.config?.single_section_suffix || 'NONE';

  const sections = await PlanSection.findAll({
    where: {
      offering_id: offeringId,
      status: 'ACTIVE',
    },
    order: [['seq', 'ASC'], ['id', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (sections.length === 0) {
    return { warnings: [], sections: [] };
  }

  const rules = await PlanSectionIdRule.findAll({
    where: { enabled: true },
    order: [['priority', 'ASC']],
    transaction,
  });

  const letterSource = await loadLetterSource(SectionCoding);
  const parsed = normalizeSemester(offering.semester);
  const rule = resolveRule(rules, offering.batch, parsed);

  const rawSections = sections.map(s => s.toJSON());
  const { sections: assigned, warnings } = assignLetters({
    sections: rawSections,
    used: new Set(),
    source: letterSource,
    rule,
    parsed,
    singleSectionSuffix,
  });

  for (let i = 0; i < sections.length; i++) {
    const dbSec = sections[i];
    const newSec = assigned[i];
    if (dbSec.section_id !== newSec.section_id || dbSec.section_letters !== newSec.section_letters) {
      dbSec.section_id = newSec.section_id;
      dbSec.section_letters = newSec.section_letters;
      dbSec.updated_at = new Date();
      await dbSec.save({ transaction });
    }
  }

  return { warnings, sections: assigned };
}

/**
 * Adds a new section to an offering.
 * @param {object} params
 * @param {number} params.offeringId
 * @param {number} params.capacity
 * @param {string} [params.letters]
 * @param {object} params.user
 * @param {object} params.transaction
 * @returns {Promise<{ section: object, warnings: string[] }>}
 */
async function addSection({ offeringId, capacity, letters, user, transaction }) {
  const { PlanOffering, PlanSection } = getModels();
  const offering = await PlanOffering.findByPk(offeringId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!offering) {
    const err = new Error(`Offering ${offeringId} not found`);
    err.http = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  const allSections = await PlanSection.findAll({
    where: { offering_id: offeringId },
    attributes: ['seq'],
    transaction,
  });

  const maxSeq = allSections.reduce((max, s) => Math.max(max, s.seq || 0), 0);
  const newSeq = maxSeq + 1;

  const newSection = await PlanSection.create({
    cycle_id: offering.cycle_id,
    offering_id: offering.id,
    batch: offering.batch,
    semester: offering.semester,
    course_code: offering.course_code,
    seq: newSeq,
    capacity: parseInt(capacity, 10),
    enrolled: 0,
    major_attribute: offering.major_attribute,
    minor_attribute: offering.minor_attribute,
    section_letters: letters ? letters.trim().toUpperCase() : null,
    source: 'MANUAL',
    locked: false,
    status: 'ACTIVE',
  }, { transaction });

  const { warnings } = await recomputeIds(offering.id, transaction);
  await newSection.reload({ transaction });

  await logAudit({
    cycleId: offering.cycle_id,
    entity: 'SECTION',
    entityId: newSection.id,
    action: 'CREATE',
    before: null,
    after: newSection.toJSON(),
    user,
  });

  return { section: newSection, warnings };
}

/**
 * Cancels or hard-deletes a section.
 * @param {object} params
 * @param {number} params.sectionPk
 * @param {boolean} [params.hard=false]
 * @param {object} params.user
 * @param {object} params.transaction
 * @returns {Promise<{ deleted: boolean, hard: boolean, section?: object }>}
 */
async function cancelSection({ sectionPk, hard = false, user, transaction }) {
  const { PlanSection, PlanSectionFaculty } = getModels();
  const section = await PlanSection.findByPk(sectionPk, {
    include: [{ model: PlanSectionFaculty, as: 'faculty' }],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!section) {
    const err = new Error(`Section ${sectionPk} not found`);
    err.http = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  const beforeState = section.toJSON();

  if (hard) {
    const facultyCount = section.faculty ? section.faculty.length : 0;
    if (facultyCount > 0 || (section.enrolled && section.enrolled > 0)) {
      const err = new Error('Cannot hard delete section with faculty assignments or enrolled students.');
      err.http = 409;
      err.code = 'HAS_DEPENDENTS';
      throw err;
    }

    await section.destroy({ transaction });

    await logAudit({
      cycleId: section.cycle_id,
      entity: 'SECTION',
      entityId: section.id,
      action: 'DELETE',
      before: beforeState,
      after: null,
      user,
    });

    return { deleted: true, hard: true };
  }

  // Soft cancel: status='CANCELLED'. Keep faculty rows.
  section.status = 'CANCELLED';
  section.updated_at = new Date();
  await section.save({ transaction });

  await logAudit({
    cycleId: section.cycle_id,
    entity: 'SECTION',
    entityId: section.id,
    action: 'UPDATE',
    before: beforeState,
    after: section.toJSON(),
    user,
  });

  return { deleted: true, hard: false, section };
}

/**
 * Merges two or more sections into a single combined section.
 * @param {object} params
 * @param {number[]} params.sectionPks
 * @param {number} [params.capacity]
 * @param {number} [params.facultyFromPk]
 * @param {boolean} [params.dropFaculty=false]
 * @param {object} params.user
 * @param {object} params.transaction
 * @returns {Promise<object>} fresh kept section
 */
async function mergeSections({
  sectionPks = [],
  capacity,
  facultyFromPk,
  dropFaculty = false,
  user,
  transaction,
}) {
  const { PlanOffering, PlanSection, PlanSectionFaculty, PlanSectionIdRule } = getModels();
  if (!Array.isArray(sectionPks) || sectionPks.length < 2) {
    const err = new Error('Merge requires at least two section IDs.');
    err.http = 409;
    err.code = 'MERGE_INVALID';
    throw err;
  }

  const sections = await PlanSection.findAll({
    where: { id: sectionPks },
    include: [{ model: PlanSectionFaculty, as: 'faculty' }],
    order: [['seq', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (sections.length !== sectionPks.length) {
    const err = new Error('One or more sections to merge were not found.');
    err.http = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  const offeringId = sections[0].offering_id;
  for (const sec of sections) {
    if (sec.offering_id !== offeringId || sec.status !== 'ACTIVE' || sec.is_merged) {
      const err = new Error('All sections to merge must be ACTIVE, belonging to the same offering, and not already merged.');
      err.http = 409;
      err.code = 'MERGE_INVALID';
      throw err;
    }
  }

  // Lock offering
  const offering = await PlanOffering.findByPk(offeringId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  // Identify kept section
  let keptSection = null;
  if (facultyFromPk) {
    keptSection = sections.find(s => s.id === parseInt(facultyFromPk, 10));
  }
  if (!keptSection) {
    keptSection = sections[0]; // lowest seq
  }

  // Check faculty conflicts
  const keptFaculty = keptSection.faculty || [];
  const keptPrimary = keptFaculty.find(f => f.role === 'PRIMARY');
  const conflicts = [];

  for (const sec of sections) {
    if (sec.id === keptSection.id) continue;
    const secFaculty = sec.faculty || [];
    const secPrimary = secFaculty.find(f => f.role === 'PRIMARY');

    if (secPrimary) {
      const isDiff = !keptPrimary ||
        secPrimary.faculty_id !== keptPrimary.faculty_id ||
        secPrimary.faculty_name_raw !== keptPrimary.faculty_name_raw;
      if (isDiff) {
        conflicts.push({
          section_pk: sec.id,
          section_id: sec.section_id,
          faculty_name: secPrimary.faculty_name_raw,
          faculty_id: secPrimary.faculty_id,
        });
      }
    }
  }

  if (conflicts.length > 0 && dropFaculty !== true) {
    const err = new Error('Merged sections have conflicting faculty assignments.');
    err.http = 409;
    err.code = 'MERGE_FACULTY_CONFLICT';
    err.conflicts = conflicts;
    throw err;
  }

  // Build merged letter tokens
  const allTokens = [];
  for (const sec of sections) {
    const tokens = sec.merged_letters && sec.merged_letters.length > 0
      ? sec.merged_letters
      : tokenize(sec.section_letters || extractLettersFromSectionId(sec.section_id));
    allTokens.push(...tokens);
  }

  const mergedLettersStr = allTokens.join('');
  const sumCapacity = sections.reduce((acc, s) => acc + (s.capacity || 0), 0);
  const sumEnrolled = sections.reduce((acc, s) => acc + (s.enrolled || 0), 0);

  const rules = await PlanSectionIdRule.findAll({
    where: { enabled: true },
    order: [['priority', 'ASC']],
    transaction,
  });
  const parsed = normalizeSemester(offering.semester);
  const rule = resolveRule(rules, offering.batch, parsed);
  const mergedSectionId = buildSectionId(rule, parsed, mergedLettersStr, {
    totalSections: 2,
    singleSectionSuffix: 'A',
  });

  const beforeKept = keptSection.toJSON();

  // Update kept section
  keptSection.is_merged = true;
  keptSection.merged_letters = allTokens;
  keptSection.section_letters = mergedLettersStr;
  keptSection.section_id = mergedSectionId;
  keptSection.capacity = capacity !== undefined && capacity !== null ? parseInt(capacity, 10) : sumCapacity;
  keptSection.enrolled = sumEnrolled;
  keptSection.source = 'MANUAL';
  keptSection.locked = true;
  keptSection.updated_at = new Date();
  await keptSection.save({ transaction });

  await logAudit({
    cycleId: offering.cycle_id,
    entity: 'SECTION',
    entityId: keptSection.id,
    action: 'UPDATE',
    before: beforeKept,
    after: keptSection.toJSON(),
    user,
  });

  // Hard-delete merged-away sections (audit before-state with faculty)
  for (const sec of sections) {
    if (sec.id === keptSection.id) continue;
    const beforeSec = sec.toJSON();
    await logAudit({
      cycleId: offering.cycle_id,
      entity: 'SECTION',
      entityId: sec.id,
      action: 'DELETE',
      before: beforeSec,
      after: null,
      user,
    });
    await sec.destroy({ transaction });
  }

  return keptSection;
}

/**
 * Unmerges a previously merged section into individual sections.
 * @param {object} params
 * @param {number} params.sectionPk
 * @param {object} params.user
 * @param {object} params.transaction
 * @returns {Promise<object[]>} fresh unmerged sections
 */
async function unmergeSection({ sectionPk, user, transaction }) {
  const { PlanOffering, PlanSection } = getModels();
  const section = await PlanSection.findByPk(sectionPk, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!section) {
    const err = new Error(`Section ${sectionPk} not found`);
    err.http = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  if (!section.is_merged) {
    const err = new Error('Section is not a merged section.');
    err.http = 409;
    err.code = 'MERGE_INVALID';
    throw err;
  }

  const offering = await PlanOffering.findByPk(section.offering_id, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  const tokens = section.merged_letters || tokenize(section.section_letters);
  if (tokens.length < 2) {
    const err = new Error('Merged section has fewer than 2 tokens to unmerge.');
    err.http = 409;
    err.code = 'MERGE_INVALID';
    throw err;
  }

  const splitCaps = splitCapacityEven(section.capacity, tokens.length);
  const splitEnrolls = splitCapacityEven(section.enrolled, tokens.length);

  const allSections = await PlanSection.findAll({
    where: { offering_id: offering.id },
    attributes: ['seq'],
    transaction,
  });
  let maxSeq = allSections.reduce((max, s) => Math.max(max, s.seq || 0), 0);

  const beforeState = section.toJSON();

  // First token updates existing row
  section.is_merged = false;
  section.merged_letters = null;
  section.section_letters = tokens[0];
  section.capacity = splitCaps[0];
  section.enrolled = splitEnrolls[0];
  section.source = 'MANUAL';
  section.locked = false;
  section.updated_at = new Date();
  await section.save({ transaction });

  await logAudit({
    cycleId: offering.cycle_id,
    entity: 'SECTION',
    entityId: section.id,
    action: 'UPDATE',
    before: beforeState,
    after: section.toJSON(),
    user,
  });

  // Additional tokens inserted as new sections
  for (let i = 1; i < tokens.length; i++) {
    maxSeq++;
    const newSec = await PlanSection.create({
      cycle_id: offering.cycle_id,
      offering_id: offering.id,
      batch: offering.batch,
      semester: offering.semester,
      course_code: offering.course_code,
      seq: maxSeq,
      capacity: splitCaps[i],
      enrolled: splitEnrolls[i],
      major_attribute: offering.major_attribute,
      minor_attribute: offering.minor_attribute,
      section_letters: tokens[i],
      source: 'MANUAL',
      locked: false,
      is_merged: false,
      merged_letters: null,
      status: 'ACTIVE',
    }, { transaction });

    await logAudit({
      cycleId: offering.cycle_id,
      entity: 'SECTION',
      entityId: newSec.id,
      action: 'CREATE',
      before: null,
      after: newSec.toJSON(),
      user,
    });
  }

  await recomputeIds(offering.id, transaction);
  return await PlanSection.findAll({
    where: { offering_id: offering.id, status: 'ACTIVE' },
    order: [['seq', 'ASC']],
    transaction,
  });
}

/**
 * Compacts letters of active, unlocked sections to A, B, C... in seq order.
 * @param {object} params
 * @param {number} params.offeringId
 * @param {boolean} [params.preview=false]
 * @param {object} params.user
 * @param {object} params.transaction
 * @returns {Promise<object>}
 */
async function reletterOffering({ offeringId, preview = false, user, transaction }) {
  const { PlanOffering, PlanSection, PlanSectionIdRule, SectionCoding } = getModels();
  const offering = await PlanOffering.findByPk(offeringId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!offering) {
    const err = new Error(`Offering ${offeringId} not found`);
    err.http = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  const sections = await PlanSection.findAll({
    where: { offering_id: offeringId, status: 'ACTIVE' },
    order: [['seq', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  const rules = await PlanSectionIdRule.findAll({
    where: { enabled: true },
    order: [['priority', 'ASC']],
    transaction,
  });
  const parsed = normalizeSemester(offering.semester);
  const rule = resolveRule(rules, offering.batch, parsed);
  const letterSource = await loadLetterSource(SectionCoding);

  // Used tokens from locked or merged sections
  const used = new Set();
  for (const sec of sections) {
    if (sec.locked || sec.is_merged) {
      for (const t of tokenize(sec.section_letters)) {
        used.add(t);
      }
    }
  }

  let letterIdx = 0;
  function getNextFree() {
    while (true) {
      const candidate = letterSource && letterIdx < letterSource.length ? letterSource[letterIdx] : lettersFor(letterIdx);
      letterIdx++;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
  }

  const changes = [];
  for (const sec of sections) {
    if (sec.locked || sec.is_merged) continue;

    const oldId = sec.section_id;
    const newLetter = getNextFree();
    const newId = buildSectionId(rule, parsed, newLetter, {
      totalSections: sections.length,
      singleSectionSuffix: 'A',
    });

    if (oldId !== newId || sec.section_letters !== newLetter) {
      changes.push({
        section_pk: sec.id,
        old_id: oldId,
        new_id: newId,
        old_letters: sec.section_letters,
        new_letters: newLetter,
      });

      if (!preview) {
        const before = sec.toJSON();
        sec.section_id = newId;
        sec.section_letters = newLetter;
        sec.updated_at = new Date();
        await sec.save({ transaction });

        await logAudit({
          cycleId: offering.cycle_id,
          entity: 'SECTION',
          entityId: sec.id,
          action: 'UPDATE',
          before,
          after: sec.toJSON(),
          user,
        });
      }
    }
  }

  return { preview, changes };
}

module.exports = {
  tokenize,
  extractLettersFromSectionId,
  splitCapacityEven,
  assignLetters,
  recomputeIds,
  addSection,
  cancelSection,
  mergeSections,
  unmergeSection,
  reletterOffering,
};
