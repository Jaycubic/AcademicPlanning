// server/routes/fourthYearRoutes.js
const express = require('express');
const router = express.Router();
const { Op } = require('sequelize');
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const FourthYearStudentData = require('../../../models/FourthYearStudentData');
const { importFourthYearData } = require('../controllers/importFourthYearController');

// Helper: format Date object or string as YYYY-MM-DD timezone-neutrally
const toTimezoneNeutralDateString = (d) => {
  if (!d) return null;
  const dateObj = (d instanceof Date) ? d : new Date(d);
  if (isNaN(dateObj.getTime())) return null;

  if (dateObj.getUTCHours() === 0 && dateObj.getUTCMinutes() === 0) {
    const y = dateObj.getUTCFullYear();
    const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } else {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
};

// ── GET /api/fourth-year/students
// Paginated list for the frontend table.
// Supports: ?page=1  &search=name_or_id  &gender=Male|Female
// No batch filter — 4th Year is always one batch.
router.get('/students', validateToken, requireAdmin, async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page  || '1', 10));
    const limit  = 100;
    const offset = (page - 1) * limit;

    const where = {};

    if (req.query.search) {
      const search = req.query.search.trim();
      where[Op.or] = [
        { StudentName   : { [Op.iLike]: `%${search}%` } },
        { StudentCvueNo : isNaN(Number(search)) ? -1 : Number(search) },
      ];
    }

    if (req.query.gender) {
      where.Gender = req.query.gender;
    }

    const students = await FourthYearStudentData.findAll({
      attributes: [
        'StudentCvueNo', 'StudentName', 'Photo',
        'Validity', 'BloodGroup', 'Gender', 'Batch', 'DOB', 'EmailID',
      ],
      where,
      order : [['StudentName', 'ASC']],
      limit,
      offset,
      raw   : true,
    });

    const formattedStudents = students.map(s => ({
      ...s,
      DOB: toTimezoneNeutralDateString(s.DOB),
      Validity: toTimezoneNeutralDateString(s.Validity)
    }));

    res.json(formattedStudents);
  } catch (err) {
    console.error('[4thYear] GET /students error:', err);
    res.status(500).json({ message: 'Failed to fetch 4th Year students', error: err.message });
  }
});

// ── GET /api/fourth-year/total-count
router.get('/total-count', validateToken, requireAdmin, async (req, res) => {
  try {
    const where = {};

    if (req.query.search) {
      const search = req.query.search.trim();
      where[Op.or] = [
        { StudentName   : { [Op.iLike]: `%${search}%` } },
        { StudentCvueNo : isNaN(Number(search)) ? -1 : Number(search) },
      ];
    }

    if (req.query.gender) {
      where.Gender = req.query.gender;
    }

    const total = await FourthYearStudentData.count({ where });
    res.json({ total });
  } catch (err) {
    console.error('[4thYear] GET /total-count error:', err);
    res.status(500).json({ message: 'Failed to count 4th Year students', error: err.message });
  }
});

// ── POST /api/fourth-year/import
// Triggers the Google Sheet import (truncate + fresh insert).
router.post('/import', validateToken, requireAdmin, async (req, res) => {
  try {
    const result = await importFourthYearData();
    if (result.success) {
      res.json(result);
    } else {
      res.status(500).json(result);
    }
  } catch (err) {
    console.error('[4thYear] POST /import error:', err);
    res.status(500).json({ message: 'Import failed', error: err.message });
  }
});

module.exports = router;
