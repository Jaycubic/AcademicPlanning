// server/controllers/creditsAuditingController.js
//
// Credits Audit — Year 4 (and Year 3 exit) graduating students only.
//
// Data source:  DegreeProgressAudit
// Gate table:   FourthYearStudentData (student_cvue_no + batch)
//
// Batch-specific thresholds:
//   UGLE2022  Sem 8  → major ≥ 66,  minor ≥ 31
//   UGLE2023  Sem 6  → major ≥ 49,  minor ≥ 25  (Year-3 exit only)
//   Future batches   → determined at runtime by semester selected:
//                       Sem 8 → Year 4 path (66/31),  Sem 6 → Year 3 path (49/25)
//
// Year-4 gate logic:
//   Sem 8 (Year 4 audit)  → only students IN FourthYearStudentData are audited
//   Sem 6 (Year 3 exit)   → students NOT IN FourthYearStudentData are audited
//                           (continuing students skip this audit; they'll be caught at Sem 8)

const { Op, fn, col } = require('sequelize');
const sequelize         = require('../config/connection');
const DegreeProgressAudit   = require('../models/DegreeProgressAudit');
const BatchAcademicYears     = require('../models/BatchAcademicYears');
const FourthYearStudentData  = require('../models/FourthYearStudentData');
const MajorCreditsShortfall  = require('../models/MajorCreditsShortfall');
const MinorCreditsShortfall  = require('../models/MinorCreditsShortfall');
const { runCreditsAudit }    = require('../audit-engine-native');

// ── Threshold config ──────────────────────────────────────────────────────────
// Keyed by SEMESTER (not batch) — makes it future-proof for new batches.
const THRESHOLD_BY_SEM = {
  'Sem 8': { major_req: 66, minor_req: 31, year_label: 'Year 4' },
  'Sem 6': { major_req: 49, minor_req: 25, year_label: 'Year 3' },
};

// Graduating semesters that this audit supports
const VALID_GRADUATING_SEMS = Object.keys(THRESHOLD_BY_SEM); // ['Sem 8', 'Sem 6']

// ── Helper ────────────────────────────────────────────────────────────────────
function normalizeSem(s) {
  return (s || '').replace(/^(Sem\s*-?\s*)(\d+)$/, 'Sem $2').trim();
}

// ─────────────────────────────────────────────────────────────────────────────
const creditsAuditingController = {

  // ── Unique batches (same source as specialization) ─────────────────────────
  async getUniqueBatches(req, res) {
    try {
      const search = req.query.search || '';
      const where  = { class_year: { [Op.not]: null } };
      if (search) where.class_year = { ...where.class_year, [Op.iLike]: `%${search}%` };

      const values = await DegreeProgressAudit.findAll({
        attributes: [[fn('DISTINCT', col('class_year')), 'class_year']],
        where,
        order: [[col('class_year'), 'ASC']],
        raw: true,
      });

      const uniqueBatches = values
        .map(v => v.class_year)
        .filter(v => v && v !== '');
      res.json(uniqueBatches);
    } catch (err) {
      console.error('[CreditsAudit] getUniqueBatches error:', err);
      res.status(500).json({ message: 'Error fetching batches', error: err.message });
    }
  },

  // ── Valid academic years for a batch ──────────────────────────────────────
  async getValidAcademicYears(req, res) {
    try {
      const { batch } = req.query;
      if (!batch) return res.status(400).json({ message: 'batch required' });

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      res.json(batchInfo.valid_academic_years);
    } catch (err) {
      console.error('[CreditsAudit] getValidAcademicYears error:', err);
      res.status(500).json({ message: 'Error fetching academic years', error: err.message });
    }
  },

  // ── Valid GRADUATING semesters (only Sem 6 and Sem 8) ────────────────────
  async getValidPeriods(req, res) {
    try {
      const { batch, academicYear } = req.query;
      if (!batch || !academicYear) {
        return res.status(400).json({ message: 'batch and academicYear required' });
      }

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      const validYears = batchInfo.valid_academic_years;
      const yearIndex  = validYears.indexOf(academicYear);
      if (yearIndex === -1) {
        return res.status(400).json({ message: 'Invalid academic year for batch' });
      }

      // Year-3 exit = yearIndex 2 (0-indexed) → semesters Sem 5/Sem 6
      // Year-4      = yearIndex 3               → semesters Sem 7/Sem 8
      // Only the final semester of each year is valid for Credits Audit.
      const semEnd = (yearIndex + 1) * 2; // Sem 2, 4, 6, 8 for indices 0-3
      const validGrad = VALID_GRADUATING_SEMS.filter(s => {
        const n = parseInt(s.replace(/\D/g, ''));
        return n === semEnd;
      });

      res.json(validGrad.length > 0 ? validGrad : [`Sem ${semEnd}`]);
    } catch (err) {
      console.error('[CreditsAudit] getValidPeriods error:', err);
      res.status(500).json({ message: 'Error fetching periods', error: err.message });
    }
  },

  // ── Check if batch has mixed students (some in FourthYearStudentData) ────────
  // Returns { isMixed: bool, fourthYearCount: number }
  // Used by the frontend to decide whether to show the Cohort selector.
  async checkCohort(req, res) {
    try {
      const { batch } = req.query;
      if (!batch) return res.status(400).json({ message: 'batch required' });

      const count = await FourthYearStudentData.count({ where: { batch } });

      res.json({
        batch,
        isMixed:        count > 0,
        fourthYearCount: count,
      });
    } catch (err) {
      console.error('[CreditsAudit] checkCohort error:', err);
      res.status(500).json({ message: 'Error checking cohort', error: err.message });
    }
  },

  // ── Get 4th-year student IDs for a batch ─────────────────────────────────
  // Used by the frontend to build the cohort gate list before triggering audits.
  async getFourthYearIds(req, res) {
    try {
      const { batch } = req.query;
      if (!batch) return res.status(400).json({ message: 'batch required' });

      const rows = await FourthYearStudentData.findAll({
        where: { batch },
        attributes: ['StudentCvueNo'],
        raw: true,
      });

      const ids = rows.map(r => String(r.student_cvue_no ?? r.StudentCvueNo));
      res.json({ batch, ids });
    } catch (err) {
      console.error('[CreditsAudit] getFourthYearIds error:', err);
      res.status(500).json({ message: 'Error fetching fourth year IDs', error: err.message });
    }
  },

  // ── Main audit trigger ────────────────────────────────────────────────────
  async triggerCreditsAudit(req, res) {
    try {
      const { batch, academicYear, semester, cohort } = req.body;
      if (!batch || !academicYear || !semester) {
        return res.status(400).json({
          message: 'batch, academicYear, and semester are required',
        });
      }

      const normalizedSem = normalizeSem(semester);

      // ── Guard: only graduating semesters (unless cohort is explicitly set) ───
      if (!THRESHOLD_BY_SEM[normalizedSem] && !cohort) {
        return res.status(400).json({
          message: `Credits Audit only applies to graduating semesters: ${VALID_GRADUATING_SEMS.join(', ')}. Received: ${semester}`,
        });
      }

      // If cohort is set explicitly, determine thresholds from cohort rather than semester
      let major_req, minor_req, year_label;
      if (cohort === 'year3') {
        major_req = 49; minor_req = 25; year_label = 'Year 3 Graduating';
      } else if (cohort === 'year4') {
        major_req = 66; minor_req = 31; year_label = 'Year 4';
      } else {
        ({ major_req, minor_req, year_label } = THRESHOLD_BY_SEM[normalizedSem]);
      }
      const normalizedYear = academicYear.replace(/[–—]/g, '-');
      const semNum         = parseInt(normalizedSem.replace(/\D/g, ''));

      console.log(`[CreditsAudit] Triggered: batch=${batch}, year=${normalizedYear}, sem=${normalizedSem}, req=${major_req}/${minor_req}`);

      // ── Step 1: Load Year-4 gate from FourthYearStudentData ────────────────
      const fourthYearRows = await FourthYearStudentData.findAll({
        where: { batch },
        attributes: ['StudentCvueNo'],
        raw: true,
      });
      // Build a Set of student IDs (as strings) who are continuing to Year 4
      const fourthYearSet = new Set(
        fourthYearRows.map(r => String(r.student_cvue_no ?? r.StudentCvueNo))
      );
      console.log(`[CreditsAudit] Year-4 gate: ${fourthYearSet.size} students in FourthYearStudentData for batch ${batch}`);

      // ── Step 2: Fetch all DegreeProgressAudit records for batch ───────────
      // We fetch ALL records (no my_term filter here) so Rust can de-dup
      // across the student's full history for cumulative credit counting.
      const allRecords = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
          // Only rows with a valid discipline shortname are relevant
          discipline_req_shortname: {
            [Op.in]: ['mjco', 'mjel', 'mnco', 'mnel'],
          },
        },
        attributes: [
          'student_id', 'student_name', 'major', 'minor',
          'my_term', 'course_code', 'course_title', 'course_connection_id',
          'course_credits_earned', 'discipline_req_shortname', 'manual_override',
        ],
        raw: true,
      });

      console.log(`[CreditsAudit] Fetched ${allRecords.length} relevant records for batch ${batch}`);

      // ── Step 3: Apply Year-4 gate — filter to eligible students ──────────
      // Priority: explicit `cohort` param > automatic semester-based logic
      let eligibleRecords;

      if (cohort === 'year4') {
        // Explicit Year 4 cohort: ONLY students in FourthYearStudentData
        eligibleRecords = fourthYearSet.size === 0
          ? allRecords  // batch is definitionally all-Year-4 (e.g. UGLE2022)
          : allRecords.filter(r => fourthYearSet.has(String(r.student_id)));
        console.log(`[CreditsAudit] Explicit Year 4 cohort: ${eligibleRecords.length} records`);
      } else if (cohort === 'year3') {
        // Explicit Year 3 graduating cohort: students NOT in FourthYearStudentData
        eligibleRecords = allRecords.filter(r => !fourthYearSet.has(String(r.student_id)));
        console.log(`[CreditsAudit] Explicit Year 3 cohort: ${eligibleRecords.length} records`);
      } else if (semNum === 8) {
        // Automatic Sem 8 → Year 4
        eligibleRecords = fourthYearSet.size === 0 ? allRecords
          : allRecords.filter(r => fourthYearSet.has(String(r.student_id)));
        console.log(`[CreditsAudit] Sem 8 auto (Year 4): ${eligibleRecords.length} records`);
      } else if (semNum === 6) {
        // Automatic Sem 6 → Year 3 exit
        eligibleRecords = allRecords.filter(r => !fourthYearSet.has(String(r.student_id)));
        console.log(`[CreditsAudit] Sem 6 auto (Year 3 exit): ${eligibleRecords.length} records`);
      } else {
        eligibleRecords = allRecords;
      }

      if (eligibleRecords.length === 0) {
        return res.json({
          message: 'No eligible student records found for this configuration.',
          flaggedMajor: 0,
          flaggedMinor: 0,
        });
      }

      // ── Step 4: Truncate shortfall tables (clean slate each run) ──────────
      await sequelize.query('TRUNCATE TABLE "app"."major_credits_shortfall" RESTART IDENTITY CASCADE;');
      await sequelize.query('TRUNCATE TABLE "app"."minor_credits_shortfall" RESTART IDENTITY CASCADE;');
      console.log('[CreditsAudit] Truncated shortfall tables.');

      // ── Step 5: Run Rust engine ───────────────────────────────────────────
      const params = { semester: normalizedSem, major_req, minor_req };
      const resultStr = runCreditsAudit(
        JSON.stringify(eligibleRecords),
        JSON.stringify(params)
      );
      const { major_shortfalls, minor_shortfalls, total_students } = JSON.parse(resultStr);

      console.log(`[CreditsAudit] Engine done. Students evaluated: ${total_students}. Major flagged: ${major_shortfalls.length}, Minor flagged: ${minor_shortfalls.length}`);

      // ── Step 6: Upsert Major shortfalls ───────────────────────────────────
      for (const sf of major_shortfalls) {
        await MajorCreditsShortfall.upsert({
          student_id:           sf.student_id,
          student_name:         sf.student_name,
          batch,
          academic_year:        normalizedYear,
          semester:             normalizedSem,
          major:                sf.major,
          minor:                sf.minor,
          major_earned_credits: sf.major_earned_credits,
          total_earned_credits: sf.total_earned_credits,
          audit_date:           new Date(),
        });
      }

      // ── Step 7: Upsert Minor shortfalls ───────────────────────────────────
      for (const sf of minor_shortfalls) {
        await MinorCreditsShortfall.upsert({
          student_id:           sf.student_id,
          student_name:         sf.student_name,
          batch,
          academic_year:        normalizedYear,
          semester:             normalizedSem,
          major:                sf.major,
          minor:                sf.minor,
          minor_earned_credits: sf.minor_earned_credits,
          total_earned_credits: sf.total_earned_credits,
          audit_date:           new Date(),
        });
      }

      // ── Step 8: Socket broadcast ──────────────────────────────────────────
      try {
        const { getIo } = require('../socket');
        const io = getIo();
        io.emit('auditUpdate', {
          type: 'CREDITS',
          batch,
          academicYear: normalizedYear,
          semester: normalizedSem,
        });
      } catch (e) {
        console.error('[CreditsAudit] Socket emit failed:', e.message);
      }

      res.json({
        message:       `Credits Audit (${year_label}) completed`,
        batch,
        academicYear:  normalizedYear,
        semester:      normalizedSem,
        year_label,
        thresholds:    { major_req, minor_req },
        totalStudents: total_students,
        flaggedMajor:  major_shortfalls.length,
        flaggedMinor:  minor_shortfalls.length,
      });

    } catch (err) {
      console.error('[CreditsAudit] CRITICAL ERROR:', err);
      res.status(500).json({ message: 'Credits audit failed', error: err.message });
    }
  },

  // ── Get combined audit data (paginated) ──────────────────────────────────
  async getAuditData(req, res) {
    try {
      const { batch, academicYear, semester, page = 1, limit = 100, search = '' } = req.query;

      const where = {};
      if (batch)       where.batch        = batch;
      if (academicYear) where.academic_year = academicYear;
      if (semester)    where.semester     = normalizeSem(semester);
      if (search)      where.student_name = { [Op.iLike]: `%${search}%` };

      const offset   = (parseInt(page) - 1) * parseInt(limit);
      const limitVal = parseInt(limit);

      const [majorRows, minorRows] = await Promise.all([
        MajorCreditsShortfall.findAll({ where, raw: true }),
        MinorCreditsShortfall.findAll({ where, raw: true }),
      ]);

      const combined = [
        ...majorRows.map(r => ({ ...r, shortfall_type: 'Major Credits' })),
        ...minorRows.map(r => ({ ...r, shortfall_type: 'Minor Credits' })),
      ].sort((a, b) => a.student_id.localeCompare(b.student_id));

      const paginatedData = combined.slice(offset, offset + limitVal);

      res.json({
        data:  paginatedData,
        stats: {
          totalShortfalls: combined.length,
          majorShortfalls: majorRows.length,
          minorShortfalls: minorRows.length,
        },
        total: combined.length,
        page:  parseInt(page),
        pages: Math.ceil(combined.length / limitVal),
      });
    } catch (err) {
      console.error('[CreditsAudit] getAuditData error:', err);
      res.status(500).json({ message: 'Error fetching audit data', error: err.message });
    }
  },

  // ── Flagged students (type-filtered) ─────────────────────────────────────
  async getFlaggedStudents(req, res) {
    try {
      const { type, batch, academicYear, semester } = req.query;
      if (!type) return res.status(400).json({ message: 'type (major|minor) required' });

      const where = {};
      if (batch)       where.batch         = batch;
      if (academicYear) where.academic_year = academicYear;
      if (semester)    where.semester      = normalizeSem(semester);

      const model = type === 'major' ? MajorCreditsShortfall : MinorCreditsShortfall;
      const data  = await model.findAll({ where, order: [['student_name', 'ASC']], raw: true });

      res.json(data);
    } catch (err) {
      console.error('[CreditsAudit] getFlaggedStudents error:', err);
      res.status(500).json({ message: 'Error fetching flagged students', error: err.message });
    }
  },

  // ── Summary stats for a batch/semester ───────────────────────────────────
  async getSummary(req, res) {
    try {
      const { batch, academicYear, semester } = req.query;
      const where = {};
      if (batch)       where.batch         = batch;
      if (academicYear) where.academic_year = academicYear;
      if (semester)    where.semester      = normalizeSem(semester);

      const [majorCount, minorCount] = await Promise.all([
        MajorCreditsShortfall.count({ where }),
        MinorCreditsShortfall.count({ where }),
      ]);

      res.json({
        batch,
        academicYear,
        semester,
        thresholds: semester ? THRESHOLD_BY_SEM[normalizeSem(semester)] : null,
        majorShortfalls: majorCount,
        minorShortfalls: minorCount,
        totalShortfalls: majorCount + minorCount,
      });
    } catch (err) {
      console.error('[CreditsAudit] getSummary error:', err);
      res.status(500).json({ message: 'Error fetching summary', error: err.message });
    }
  },
};

module.exports = creditsAuditingController;
