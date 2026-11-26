// server/controllers/planning/studentElectiveController.js
'use strict';

const studentElectiveService = require('../../../../service/planning/electives/studentElectiveService');
const logger = require('../../../../utils/logger');

function getStudentIdFromReq(req) {
  // If user is authenticated via student session or token
  return req.user?.studentId || req.user?.userId || req.headers['x-student-id'] || req.query.studentId;
}

exports.getCycles = async (req, res) => {
  try {
    const studentId = getStudentIdFromReq(req);
    const cycles = await studentElectiveService.getStudentCycles(studentId);
    return res.json({
      data: { cycles },
    });
  } catch (error) {
    logger.error({ error: error.message }, 'Failed to get student cycles');
    return res.status(error.status || 500).json({
      error: { message: error.message || 'Failed to fetch elective cycles' },
    });
  }
};

exports.getOptions = async (req, res) => {
  try {
    const cycleId = req.params.cycleId || req.params.id;
    const term = req.params.term || req.query.term;
    const studentId = getStudentIdFromReq(req);

    const result = await studentElectiveService.getStudentOptions(cycleId, studentId, term);
    return res.json({
      data: result,
    });
  } catch (error) {
    logger.error({ error: error.message }, 'Failed to get student options');
    return res.status(error.status || 500).json({
      error: { message: error.message || 'Failed to fetch options' },
    });
  }
};

exports.getSelection = async (req, res) => {
  try {
    const cycleId = req.params.cycleId || req.params.id;
    const term = req.params.term || req.query.term;
    const studentId = getStudentIdFromReq(req);

    const result = await studentElectiveService.getStudentSelection(cycleId, studentId, term);
    return res.json({
      data: result,
    });
  } catch (error) {
    logger.error({ error: error.message }, 'Failed to get student selection');
    return res.status(error.status || 500).json({
      error: { message: error.message || 'Failed to fetch selection' },
    });
  }
};

exports.saveDraft = async (req, res) => {
  try {
    const cycleId = req.params.cycleId || req.params.id;
    const term = req.params.term || req.body.term;
    const studentId = getStudentIdFromReq(req);
    const { courseCodes } = req.body;
    const idempotencyKey = req.get('idempotency-key');

    const result = await studentElectiveService.saveStudentDraft(cycleId, studentId, term, courseCodes, idempotencyKey);
    return res.json({
      data: result,
    });
  } catch (error) {
    logger.error({ error: error.message }, 'Failed to save student draft');
    return res.status(error.status || 500).json({
      error: { message: error.message || 'Failed to save draft' },
    });
  }
};

exports.submitSelection = async (req, res) => {
  try {
    const cycleId = req.params.cycleId || req.params.id;
    const term = req.params.term || req.body.term;
    const studentId = getStudentIdFromReq(req);
    const { courseCodes } = req.body;
    const idempotencyKey = req.get('idempotency-key');

    const result = await studentElectiveService.submitStudentSelection(cycleId, studentId, term, courseCodes, idempotencyKey);
    return res.json({
      data: result,
    });
  } catch (error) {
    logger.error({ error: error.message }, 'Failed to submit student selection');
    return res.status(error.status || 500).json({
      error: { message: error.message || 'Failed to submit selection' },
    });
  }
};
