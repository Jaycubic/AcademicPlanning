// server/service/planning/electives/studentElectiveService.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const {
  PlanCycle,
  PlanAllocation,
  PlanCourseDecision,
} = require('../../../models/planning');
const sequelize = PlanAllocation.sequelize;
const logger = require('../../../utils/logger');

/**
 * Returns available planning cycles for a student that have published/open
 * elective selection windows.
 */
async function getStudentCycles(studentId) {
  if (!studentId) return [];

  // 1. Find all cycles that have an elective_selection configuration
  const cycles = await PlanCycle.findAll({
    where: {
      status: { [Op.ne]: 'ARCHIVED' },
    },
    order: [['id', 'DESC']],
  });

  const availableCycles = [];

  for (const cycle of cycles) {
    let dbConfig = null;
    try {
      const [dbConfigRows] = await sequelize.query(
        `SELECT * FROM app.plan_elective_selection_config WHERE planning_cycle_id = :cycleId LIMIT 1`,
        { replacements: { cycleId: cycle.id }, type: QueryTypes.SELECT }
      );
      dbConfig = dbConfigRows || null;
    } catch (err) {
      // app.plan_elective_selection_config table not present yet; seamlessly use cycle.config.elective_selection
    }
    const jsonConfig = cycle.config?.elective_selection || {};
    const config = {
      ...jsonConfig,
      ...(dbConfig || {}),
    };

    if (!config || !['PUBLISHED', 'OPEN'].includes(config.status)) {
      continue;
    }

    // 2. Check if student has allocations in this cycle
    const sid = String(studentId).trim();
    const studentAllocations = await PlanAllocation.findAll({
      where: {
        cycle_id: cycle.id,
        [Op.or]: [
          { student_id: sid },
          sequelize.where(sequelize.fn('TRIM', sequelize.col('student_id')), sid),
        ],
      },
      attributes: ['batch', 'semester_norm', 'alloc_class', 'status'],
      raw: true,
    });

    if (!studentAllocations || studentAllocations.length === 0) {
      continue;
    }

    const studentBatches = [...new Set(studentAllocations.map(a => a.batch))];
    const studentTerms = [...new Set(studentAllocations.map(a => a.semester_norm).filter(Boolean))];

    // 3. Audience check
    const targetMode = config.target_mode || 'BATCHES';
    const targetBatches = Array.isArray(config.target_batches) ? config.target_batches : [];
    const targetStudents = Array.isArray(config.target_students) ? config.target_students : [];
    const targetTerms = Array.isArray(config.target_terms) ? config.target_terms : [];

    let isTargeted = false;
    if (targetMode === 'ALL') {
      isTargeted = true;
    } else if (targetMode === 'STUDENTS') {
      isTargeted = targetStudents.some(s => String(s).trim().toUpperCase() === sid.toUpperCase());
    } else {
      const cleanTargetBatches = targetBatches.map(b => String(b).replace(/\s+/g, '').toUpperCase());
      isTargeted = studentBatches.some(b => {
        const cleanB = String(b).replace(/\s+/g, '').toUpperCase();
        return cleanTargetBatches.includes(cleanB);
      });
    }

    if (!isTargeted) continue;

    // Determine effective terms: intersection of student's terms and target_terms
    const matchingTerms = targetTerms.length > 0
      ? studentTerms.filter(t => targetTerms.includes(t))
      : studentTerms;
    const activeTerms = matchingTerms.length > 0 ? matchingTerms : studentTerms;

    if (activeTerms.length === 0) continue;

    const now = new Date();
    const openTime = new Date(config.opens_at || now);
    const closeTime = new Date(config.closes_at || (now.getTime() + 7 * 86400000));
    const isOpen = config.status === 'OPEN' || (config.status === 'PUBLISHED' && now >= openTime && now < closeTime);

    availableCycles.push({
      id: String(cycle.id),
      planningCycleId: cycle.id,
      title: `${cycle.academic_year} Elective Selection`,
      academicYear: cycle.academic_year,
      displayTitle: `${cycle.academic_year} Elective Selection`,
      status: config.status,
      isOpen,
      opensAt: config.opens_at,
      closesAt: config.closes_at,
      displayTimezone: config.display_timezone || 'Asia/Kolkata',
      terms: activeTerms,
      selectedTerm: activeTerms[0] || null,
      batches: studentBatches,
    });
  }

  return availableCycles;
}

/**
 * Retrieves student elective options, current selections, and credit summary
 * for a specific planning cycle and term.
 */
async function getStudentOptions(cycleId, studentId, termParam = null) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const config = cycle.config?.elective_selection || {};
  const targetTerms = config.target_terms || [];

  // Determine active term
  let activeTerm = termParam;
  if (!activeTerm) {
    // Pick the first available term for this student in targetTerms
    const firstTerm = await PlanAllocation.findOne({
      where: {
        cycle_id: cycleId,
        student_id: studentId,
        alloc_class: 'ELECTIVE',
        ...(targetTerms.length > 0 ? { semester_norm: { [Op.in]: targetTerms } } : {}),
      },
      attributes: ['semester_norm'],
      raw: true,
    });
    activeTerm = firstTerm?.semester_norm || targetTerms[0] || null;
  }

  // 1. Fetch CORE courses for this student and term to calculate core credits
  const coreAllocations = await PlanAllocation.findAll({
    where: {
      cycle_id: cycleId,
      student_id: studentId,
      alloc_class: 'CORE',
      ...(activeTerm ? { semester_norm: activeTerm } : {}),
      status: { [Op.in]: ['ALLOCATED', 'FORCED', 'SELECTED'] },
    },
    raw: true,
  });

  const coreCredits = coreAllocations.reduce((sum, a) => sum + (parseFloat(a.credits) || 0), 0);

  // 2. Fetch ELECTIVE allocations for this student and term
  const electiveAllocations = await PlanAllocation.findAll({
    where: {
      cycle_id: cycleId,
      student_id: studentId,
      alloc_class: 'ELECTIVE',
      ...(activeTerm ? { semester_norm: activeTerm } : {}),
    },
    raw: true,
  });

  // 3. Fetch course decisions for these electives
  const courseCodes = [...new Set(electiveAllocations.map(a => a.course_code))];
  const decisions = await PlanCourseDecision.findAll({
    where: {
      cycle_id: cycleId,
      course_code: { [Op.in]: courseCodes },
      ...(activeTerm ? { semester_norm: activeTerm } : {}),
    },
    raw: true,
  });

  const decisionMap = new Map();
  decisions.forEach(d => {
    decisionMap.set(
      `${d.batch}||${d.semester_norm}||${String(d.course_code).trim().toUpperCase()}`,
      d.decision
    );
  });

  // 4. Categorize options
  const options = [];
  const savedChoices = [];

  let selectedCredits = 0;
  let availableElectiveCredits = 0;

  for (const alloc of electiveAllocations) {
    const decKey = `${alloc.batch}||${alloc.semester_norm}||${String(alloc.course_code).trim().toUpperCase()}`;
    const decision = decisionMap.get(decKey);
    const isDropped = decision === 'DROPPED';
    const isFrozen = decision === 'FROZEN';

    const creditsNum = parseFloat(alloc.credits) || 0;
    const isSelected = alloc.status === 'SELECTED';
    const isForced = alloc.status === 'FORCED';

    const item = {
      allocationId: alloc.id,
      courseCode: alloc.course_code,
      title: alloc.course_title || alloc.course_code,
      credits: creditsNum,
      department: alloc.department,
      area: alloc.area,
      category: alloc.category,
      attribute: alloc.attribute,
      term: alloc.semester_norm,
      status: alloc.status,
      alreadySelected: isSelected || isForced,
      isForced: isForced,
      isDropped: isDropped,
      isFrozen: isFrozen,
    };

    if (isSelected || isForced) {
      selectedCredits += creditsNum;
      savedChoices.push(item);
    } else if (alloc.status === 'ELIGIBLE' && decision !== 'DROPPED' && decision !== 'FROZEN') {
      availableElectiveCredits += creditsNum;
      options.push(item);
    }
  }

  // Determine minimum target credits from policy (default 18.0)
  const minTarget = 18.0;
  const projectedTotal = coreCredits + selectedCredits;
  const shortfall = Math.max(0, minTarget - projectedTotal);

  return {
    cycleId: String(cycleId),
    term: activeTerm,
    targetTerms,
    options,
    savedChoices,
    credits: {
      coreCredits,
      selectedCredits,
      projectedTotal,
      minimumTargetCredits: minTarget,
      shortfall,
      availableElectiveCredits,
    },
    window: {
      status: config.status || 'DRAFT',
      opensAt: config.opens_at,
      closesAt: config.closes_at,
      maximumElectives: config.maximum_elective_count || null,
    },
  };
}

/**
 * Retrieves current student selection state.
 */
async function getStudentSelection(cycleId, studentId, termParam = null) {
  const optionsData = await getStudentOptions(cycleId, studentId, termParam);
  const selectedCodes = optionsData.savedChoices.map(c => c.courseCode);

  let state = 'NONE';
  if (optionsData.savedChoices.length > 0) {
    state = optionsData.savedChoices.some(c => c.status === 'SELECTED') ? 'SUBMITTED' : 'FORCED';
  }

  return {
    cycleId: String(cycleId),
    term: optionsData.term,
    state,
    selectedCodes,
    savedChoices: optionsData.savedChoices,
    credits: optionsData.credits,
  };
}

/**
 * Saves draft elective choices for a student without finalizing.
 */
async function saveStudentDraft(cycleId, studentId, termParam, courseCodes, idempotencyKey = null) {
  return await mutateStudentSelection(cycleId, studentId, termParam, courseCodes, 'DRAFT', idempotencyKey);
}

/**
 * Finalizes and commits student elective selections atomically.
 */
async function submitStudentSelection(cycleId, studentId, termParam, courseCodes, idempotencyKey = null) {
  return await mutateStudentSelection(cycleId, studentId, termParam, courseCodes, 'SUBMITTED', idempotencyKey);
}

/**
 * Internal shared mutation logic for draft and submit.
 */
async function mutateStudentSelection(cycleId, studentId, termParam, requestedCodes = [], actionType = 'SUBMITTED', idempotencyKey = null) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const config = cycle.config?.elective_selection || {};
  if (config.status !== 'OPEN') {
    const error = new Error('The elective selection window is not currently open.');
    error.status = 400;
    throw error;
  }

  const now = new Date();
  const openTime = new Date(config.opens_at || now);
  const closeTime = new Date(config.closes_at || (now.getTime() + 7 * 86400000));
  if (now < openTime || now >= closeTime) {
    const error = new Error('The elective selection deadline has passed or has not opened yet.');
    error.status = 400;
    throw error;
  }

  const activeTerm = termParam || config.target_terms?.[0];

  // Perform atomic update inside transaction
  return await sequelize.transaction(async (t) => {
    // 1. Fetch all student elective allocations for this term with a lock
    const allocs = await PlanAllocation.findAll({
      where: {
        cycle_id: cycleId,
        student_id: studentId,
        alloc_class: 'ELECTIVE',
        ...(activeTerm ? { semester_norm: activeTerm } : {}),
      },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (allocs.length === 0) {
      const error = new Error('No elective options found for this student in the specified term.');
      error.status = 400;
      throw error;
    }

    // 2. Fetch course decisions to make sure requested courses are ACTIVE
    const decisions = await PlanCourseDecision.findAll({
      where: {
        cycle_id: cycleId,
        course_code: { [Op.in]: requestedCodes },
        ...(activeTerm ? { semester_norm: activeTerm } : {}),
      },
      transaction: t,
    });

    const decisionsByScope = new Map(decisions.map(d => [
      `${d.batch}||${d.semester_norm}||${String(d.course_code).trim().toUpperCase()}`,
      d.decision,
    ]));
    const activeCodes = new Set(allocs
      .filter(alloc => {
        const key = `${alloc.batch}||${alloc.semester_norm}||${String(alloc.course_code).trim().toUpperCase()}`;
        return ['ELIGIBLE', 'SELECTED', 'FORCED'].includes(alloc.status)
          && decisionsByScope.get(key) === 'ACTIVE';
      })
      .map(alloc => String(alloc.course_code).trim().toUpperCase()));

    for (const courseCode of requestedCodes) {
      if (!activeCodes.has(String(courseCode).trim().toUpperCase())) {
        const error = new Error(`Course ${courseCode} is not currently offered for selection.`);
        error.status = 400;
        throw error;
      }
    }

    // 3. Process allocation transitions
    const requestedSet = new Set(requestedCodes);

    for (const alloc of allocs) {
      if (alloc.status === 'FORCED') {
        // Locked by admin — student cannot deselect
        continue;
      }

      if (requestedSet.has(alloc.course_code)) {
        // Transition to SELECTED
        if (alloc.status !== 'SELECTED') {
          await alloc.update({
            status: 'SELECTED',
            status_reason: actionType === 'SUBMITTED' ? 'STUDENT_SUBMITTED' : 'STUDENT_DRAFT',
            decided_at: now,
          }, { transaction: t });
        }
      } else {
        // Transition back to ELIGIBLE if was previously SELECTED
        if (alloc.status === 'SELECTED') {
          await alloc.update({
            status: 'ELIGIBLE',
            status_reason: 'STUDENT_DESELECTED',
            decided_at: now,
          }, { transaction: t });
        }
      }
    }

    // Return refreshed options and state
    return {
      success: true,
      cycleId: String(cycleId),
      term: activeTerm,
      state: actionType === 'SUBMITTED' ? 'SUBMITTED' : 'DRAFT',
      selectedCodes: requestedCodes,
      message: actionType === 'SUBMITTED'
        ? 'Your elective selections have been successfully submitted!'
        : 'Your draft selections have been saved.',
    };
  });
}

module.exports = {
  getStudentCycles,
  getStudentOptions,
  getStudentSelection,
  saveStudentDraft,
  submitStudentSelection,
};
