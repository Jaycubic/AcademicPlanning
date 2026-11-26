// server/controllers/PgMscAudit/PgCoreCourseAuditController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../../../../config/connection');
const PgDegreeProgressAudit = require('../../../../models/PgDegreeProgressAudit');
const PgAcademicYears = require('../../../../models/PgAcademicYears');
const PgCoreCourseMandatoryCache = require('../../../../models/PgMscAudit/PgCoreCourseMandatoryCache');
const PgCoreCourseShortfall = require('../../../../models/PgMscAudit/PgCoreCourseShortfall');
const { getAuditManager } = require('../../../../utils/AuditManager');
const auditEngine = require('../../../../service/audit/auditEngine');

/**
 * Normalizes term/sem strings for logic filtering.
 */
function normalizePeriod(s) {
  if (!s) return '';
  const termMatch = s.toString().match(/Term\s*-?\s*(\d+)/i);
  if (termMatch) return `Term-${termMatch[1]}`;
  const semMatch = s.toString().match(/Sem(ester)?\s*-?\s*(\d+)/i);
  if (semMatch) return `Sem-${semMatch[2]}`;
  return s.trim();
}

/**
 * Returns all periods inclusive from the start (Term-1 or Sem-1) up to the selected period.
 */
function getInclusivePeriods(selectedPeriod) {
  const norm = normalizePeriod(selectedPeriod);
  const match = norm.match(/(Term|Sem)-(\d+)/i);
  if (!match) return [norm];

  const type = match[1]; // Term or Sem
  const num = parseInt(match[2]);
  const periods = [];
  for (let i = 1; i <= num; i++) {
    periods.push(`${type}-${i}`);
  }
  return periods;
}

const PgCoreCourseAuditController = {
  async getUniqueBatches(req, res) {
    try {
      const search = req.query.search || '';
      const where = { class_year: { [Op.not]: null } };
      if (search) where.class_year[Op.iLike] = `%${search}%`;

      const values = await PgDegreeProgressAudit.findAll({
        attributes: [[fn('DISTINCT', col('class_year')), 'class_year']],
        where,
        order: [[col('class_year'), 'ASC']],
        raw: true,
      });

      const uniqueBatches = values.map(v => v.class_year).filter(val => val && val !== '');
      console.log(`[PG Core Audit] Fetched ${uniqueBatches.length} unique batches.`);
      res.json(uniqueBatches);
    } catch (error) {
      console.error('[PG Core Audit] Error fetching unique batches:', error);
      res.status(500).json({ message: 'Error fetching unique batches', error: error.message });
    }
  },

  async getValidAcademicYears(req, res) {
    try {
      const { batch } = req.query;
      console.log(`[PG Core Audit] Fetching valid academic years for batch: ${batch}`);
      if (!batch) return res.status(400).json({ message: 'Batch required' });

      const batchInfo = await PgAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) {
        console.warn(`[PG Core Audit] No academic years found in pg_academic_years for batch: ${batch}`);
        return res.status(404).json({ message: 'Batch not found' });
      }

      console.log(`[PG Core Audit] Found ${batchInfo.valid_academic_years?.length || 0} years for ${batch}`);
      res.json(batchInfo.valid_academic_years);
    } catch (error) {
      console.error('[PG Core Audit] Error fetching valid academic years:', error);
      res.status(500).json({ message: 'Error fetching valid academic years', error: error.message });
    }
  },

  async getValidPeriods(req, res) {
    try {
      const { batch, academicYear } = req.query;
      console.log(`[PG Core Audit] Fetching valid periods for batch: ${batch}, year: ${academicYear}`);
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and academicYear required' });

      let yearIndex = 0;
      try {
        const batchInfo = await PgAcademicYears.findOne({ where: { batch } });
        const validYears = batchInfo?.valid_academic_years || [];
        yearIndex = validYears.indexOf(academicYear);
        if (yearIndex === -1) yearIndex = 0; // fallback
      } catch (err) {
        console.warn('Could not fetch year index safely, defaulting to 0');
      }

      const isMsc = batch.startsWith('MSC');
      const isPgpei = batch.startsWith('PGPEI');

      let periods = [];
      if (isMsc) {
        const allSems = ['Sem 1', 'Sem 2', 'Sem 3', 'Sem 4'];
        periods = yearIndex === 0 ? allSems.slice(0, 2) : (yearIndex === 1 ? allSems.slice(2, 4) : allSems);
      } else if (isPgpei) {
        periods = ['Term-1', 'Term-2', 'Term-3', 'Term-4'];
      } else {
        // Regular PG: 8 Terms
        const allTerms = ['Term-1', 'Term-2', 'Term-3', 'Term-4', 'Term-5', 'Term-6', 'Term-7', 'Term-8'];
        periods = yearIndex === 0 ? allTerms.slice(0, 4) : (yearIndex === 1 ? allTerms.slice(4, 8) : allTerms);
      }

      console.log(`[PG Core Audit] Returning ${periods.length} periods for ${batch}`);
      res.json(periods);
    } catch (error) {
      console.error('[PG Core Audit] Error fetching valid periods:', error);
      res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
    }
  },

  async triggerCoreCourseAudit(req, res) {
    const DEBUG_STUDENT = '240079'; // ← remove after investigation
    const { batch, academicYear, period } = req.body;
    if (!batch || !academicYear || !period) {
      return res.status(400).json({ message: 'Batch, Academic Year, and Period are required' });
    }

    const auditManager = getAuditManager();
    let isLocked = false;

    try {
      if (!(await auditManager.acquireLock('PG_CORE', batch))) {
        return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
      }
      isLocked = true;

      console.log(`[PG Core Audit] Starting audit for ${batch} | ${period}...`);
      
      // 1. Truncate previous results for this context
      await PgCoreCourseShortfall.destroy({
        where: { batch, academic_year: academicYear, period: period }
      });

      // 2. Identify Inclusive Periods
      const targetPeriods = getInclusivePeriods(period);
      console.log(`[PG Core Audit] Inclusive target periods: ${targetPeriods.join(', ')}`);

      // 3. Fetch Student Records
      const allStudentRecords = await PgDegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
        },
        attributes: ['student_id', 'student_name', 'major', 'course_code', 'grade_result', 'grade'],
        raw: true,
      });

      if (allStudentRecords.length === 0) {
        return res.json({ message: 'No records found for this batch', flaggedCount: 0 });
      }

      // DEBUG: check if our target student was fetched at all
      const debugRaw = allStudentRecords.filter(r => String(r.student_id) === DEBUG_STUDENT);
      if (debugRaw.length === 0) {
        console.log(`[DEBUG ${DEBUG_STUDENT}] ❌ Student NOT found in PgDegreeProgressAudit for batch=${batch}. Check enrollment_status (Withdrawn/Inactive filter may be excluding them).`);
      } else {
        console.log(`[DEBUG ${DEBUG_STUDENT}] ✅ Found ${debugRaw.length} raw records. Statuses/grades:`);
        debugRaw.forEach(r => console.log(`  course=${r.course_code}  grade_result=${r.grade_result}  grade=${r.grade}  enrollment_status=${r.enrollment_status}`));
      }

      // 4. Fetch the mandates from cache
      const globalMandates = [];
      const cacheData = await PgCoreCourseMandatoryCache.findAll({
        where: {
          batch,
          academic_year: academicYear,
          period: { [Op.in]: targetPeriods }
        },
        raw: true
      });

      cacheData.forEach(c => {
        if (!c.mandatory_courses) return;
        const courses = c.mandatory_courses.split(',').map(s => s.trim().toUpperCase());
        globalMandates.push({
          batch: c.batch,
          academic_year: c.academic_year,
          period: c.period,
          major: c.major,
          minor: '', // PG Cores are evaluated at major-level
          rule: 'All', // Enforce all courses
          mapped_courses: courses,
          short_name: c.short_name || 'Core'
        });
      });

      const params = {
        global_mandates: globalMandates
      };

      // Build unique students list required by the Rust engine as its 2nd argument
      const uniqueStudentsMap = {};
      allStudentRecords.forEach(r => {
        if (!uniqueStudentsMap[r.student_id]) {
          uniqueStudentsMap[r.student_id] = {
            student_id: r.student_id,
            student_name: r.student_name,
            major: r.major || '',
            minor: ''
          };
        }
      });
      const uniqueStudents = Object.values(uniqueStudentsMap);

      const flaggedStr = await auditEngine.runPgGlobalMandateAudit(
        JSON.stringify(allStudentRecords),
        JSON.stringify(uniqueStudents),
        JSON.stringify(params)
      );
      const flaggedStudents = JSON.parse(flaggedStr);

      let flaggedCount = 0;
      const results = [];

      for (const f of flaggedStudents) {
        await PgCoreCourseShortfall.upsert({
          student_id: f.student_id,
          student_name: f.student_name,
          batch,
          academic_year: academicYear,
          period: period,
          major: f.major,
          minor: f.minor,
          missing_courses: f.missing_courses,
          failed_courses: f.failed_courses
        });
        flaggedCount++;
        results.push({ student_id: f.student_id, student_name: f.student_name, missing: f.missing_courses, failed: f.failed_courses });
      }

      auditManager.updateProgress('PG_CORE', batch, 100);
      res.json({ message: 'PG Core Course audit completed', flaggedCount, flaggedStudents: results });

    } catch (error) {
      console.error('[PG Core Audit] Critical error:', error);
      res.status(500).json({ message: 'Error triggering PG Core Audit', error: error.message });
    } finally {
      if (isLocked) {
        auditManager.releaseLock('PG_CORE', batch);
      }
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, period, page = 1, limit = 100, search = '' } = req.query;
      console.log(`[PG Core Audit] Fetch audit data: batch=${batch}, year=${academicYear}, period=${period}, search=${search}`);

      const where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;
      if (period) where.period = period;

      if (search) {
        where[Op.or] = [
          { student_name: { [Op.iLike]: `%${search}%` } },
          { student_id: { [Op.iLike]: `%${search}%` } }
        ];
      }

      const offset = (parseInt(page) - 1) * parseInt(limit);
      const limitVal = parseInt(limit);

      const { count, rows } = await PgCoreCourseShortfall.findAndCountAll({
        where,
        order: [['student_id', 'ASC']],
        limit: limitVal,
        offset: offset,
        raw: true
      });

      res.json({
        total: count,
        data: rows,
        page: parseInt(page),
        totalPages: Math.ceil(count / limitVal)
      });
    } catch (error) {
      console.error('Error fetching Core Audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  }
};

module.exports = PgCoreCourseAuditController;
