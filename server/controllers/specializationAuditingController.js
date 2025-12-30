// server/controllers/specializationAuditingController.js
// Controller for Specialization auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const MandatoryCoursesCache = require('../models/MandatoryCoursesCache');
const SpecializationMajorShortfall = require('../models/SpecializationMajorShortfall');
const SpecializationMinorShortfall = require('../models/SpecializationMinorShortfall');

// Helper Methods
function getMyTermRange(yearIndex, period) {
  let minTerm, maxTerm;
  if (period.startsWith('Sem ')) {
    const semNum = parseInt(period.split(' ')[1]);
    minTerm = (semNum - 1) * 2 + 1;
    maxTerm = minTerm + 1;
  } else {
    throw new Error('Invalid period format');
  }
  return { minTerm, maxTerm };
}

function normalizeSemester(semester) {
  return semester.replace(/^(Sem\s*-?\s*)?(\d+)$/, 'Sem $2').trim();
}

async function getMandatoryCourses(batch, academicYear, semester, specialization, category) {
  const normalizedSem = normalizeSemester(semester);
  const cache = await MandatoryCoursesCache.findOne({
    where: {
      batch,
      academic_year: academicYear,
      semester: normalizedSem,
      specialization,
      category,
    },
  });
  return cache ? cache.mandatory_courses : [];
}

const specializationAuditingController = {
  async getUniqueBatches(req, res) {
    try {
      const search = req.query.search || '';
      const where = { class_year: { [Op.not]: null } };
      if (search) where.class_year[Op.iLike] = `%${search}%`;

      const values = await DegreeProgressAudit.findAll({
        attributes: [[fn('DISTINCT', col('class_year')), 'class_year']],
        where,
        order: [[col('class_year'), 'ASC']],
        raw: true,
      });

      const uniqueBatches = values.map(v => v.class_year).filter(val => val && val !== '');
      res.json(uniqueBatches);
    } catch (error) {
      console.error('Error fetching unique batches:', error);
      res.status(500).json({ message: 'Error fetching unique batches', error: error.message });
    }
  },

  async getValidAcademicYears(req, res) {
    try {
      const { batch } = req.query;
      if (!batch) return res.status(400).json({ message: 'Batch required' });

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      res.json(batchInfo.valid_academic_years);
    } catch (error) {
      console.error('Error fetching valid academic years:', error);
      res.status(500).json({ message: 'Error fetching valid academic years', error: error.message });
    }
  },

  async getValidPeriods(req, res) {
    try {
      const { batch, academicYear } = req.query;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and academicYear required' });

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      const validYears = batchInfo.valid_academic_years;
      const yearIndex = validYears.indexOf(academicYear);
      if (yearIndex === -1) return res.status(400).json({ message: 'Invalid academic year for batch' });

      let periods = [];
      if (yearIndex === 0) {
        // Year 1: No specialization, but return empty or message
        return res.json([]);
      } else {
        const semNum = (yearIndex * 2) + 1;
        periods = [`Sem ${semNum}`, `Sem ${semNum + 1}`];
      }

      res.json(periods);
    } catch (error) {
      console.error('Error fetching valid periods:', error);
      res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
    }
  },

  getMyTermRange(yearIndex, period) {
    let minTerm, maxTerm;
    if (period.startsWith('Sem ')) {
      const semNum = parseInt(period.split(' ')[1]);
      minTerm = (semNum - 1) * 2 + 1;
      maxTerm = minTerm + 1;
    } else {
      throw new Error('Invalid period format');
    }
    return { minTerm, maxTerm };
  },

  normalizeSemester(semester) {
    // Normalize 'Sem 3', 'Sem-3', 'Sem3' to 'Sem 3'
    return semester.replace(/^(Sem\s*-?\s*)?(\d+)$/, 'Sem $2').trim();
  },

  async getMandatoryCourses(batch, academicYear, semester, specialization, category) {
    const normalizedSem = this.normalizeSemester(semester);
    const cache = await MandatoryCoursesCache.findOne({
      where: {
        batch,
        academic_year: academicYear,
        semester: normalizedSem,
        specialization,
        category,
      },
    });
    return cache ? cache.mandatory_courses : [];
  },

  async triggerSpecializationAudit(req, res) {
    console.log('[Specialization Audit] Triggered.', req.body);
    try {
      const { batch, academicYear, semester } = req.body;
      if (!batch || !academicYear || !semester) {
        return res.status(400).json({ message: 'Batch, academicYear, and semester required for audit' });
      }

      // Safe Truncate
      await sequelize.query('TRUNCATE TABLE "app"."specialization_major_shortfall" RESTART IDENTITY CASCADE;');
      await sequelize.query('TRUNCATE TABLE "app"."specialization_minor_shortfall" RESTART IDENTITY CASCADE;');
      console.log(`[Specialization Audit] Truncated tables.`);

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      // Determine Start/End Years
      const batchMatch = batch.match(/(20\d{2})/);
      if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
      const batchStartYear = parseInt(batchMatch[1], 10);
      
      const normalizedYear = academicYear.replace(/[–—]/g, '-');
      const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);

      // Loop Logic:
      // We iterate from batchStartYear to selectedYearStart.
      // For each year, we check all applicable semesters.
      // E.g. Year 1: No spec. Year 2: Sem 3, Sem 4.
      
      let majorFlagged = 0, minorFlagged = 0;
      const majorResults = [], minorResults = [];

      for (let y = batchStartYear; y <= selectedYearStart; y++) {
         const loopYearStr = `${y}-${y + 1}`;
         console.log(`[Specialization Audit] Checking range: ${loopYearStr}...`);

         // Determine which semesters belong to this year
         // Year 1 (Index 0): No Spec.
         // Year 2 (Index 1): Sem 3, 4
         // Year 3 (Index 2): Sem 5, 6
         
         const yearIndex = y - batchStartYear;
         if (yearIndex === 0) {
            console.log(`[Specialization Audit] Skipping Year 1 (${loopYearStr}) - No Specialization.`);
            continue;
         }

         const semStart = (yearIndex * 2) + 1; // e.g. Year 2 -> Sem 3
         const semEnd = semStart + 1;          // e.g. Year 2 -> Sem 4
         
         // Terms to check in this year:
         const semestersToCheck = [];
         
         // If loopYear < selectedYear, check BOTH semantics (Completed Year)
         // If loopYear == selectedYear, check UP TO selected Semester
         
         if (y < selectedYearStart) {
           semestersToCheck.push(`Sem ${semStart}`, `Sem ${semEnd}`);
         } else {
           // Current Selected Year
           // If selected semester is Sem X, we check all semesters in this year <= Sem X
           // Parse selected semester number
           const selectedSemNum = parseInt(semester.replace(/\D/g, ''));
           
           if (semStart <= selectedSemNum) semestersToCheck.push(`Sem ${semStart}`);
           if (semEnd <= selectedSemNum) semestersToCheck.push(`Sem ${semEnd}`);
         }

         if (semestersToCheck.length === 0) continue;
         
         console.log(`[Specialization Audit] Auditing semesters in ${loopYearStr}: ${semestersToCheck.join(', ')}`);

         // Run checks for each semester
         for (const currentSem of semestersToCheck) {
            const { minTerm, maxTerm } = getMyTermRange(yearIndex, currentSem);
            
             // Get students 
            const students = await DegreeProgressAudit.findAll({
              where: {
                class_year: batch,
                enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
              },
              attributes: ['student_id', 'student_name', 'major', 'minor'],
              group: ['student_id', 'student_name', 'major', 'minor'],
              raw: true,
            });
            
            for (const student of students) {
              const { student_id, student_name, major, minor } = student;

              // Get student's specialization courses in period
              const specCourses = await DegreeProgressAudit.findAll({
                where: {
                  student_id,
                  pe_group_name: 'Specialization Courses',
                  [Op.and]: [
                    sequelize.where(sequelize.cast(sequelize.col('my_term'), 'integer'), {
                      [Op.between]: [minTerm, maxTerm]
                    })
                  ]
                },
                attributes: ['course_code', 'grade_result'],
                raw: true,
              });

              const enrolledCourses = new Set(specCourses.map(c => c.course_code));
              const grades = {};
              specCourses.forEach(c => {
                grades[c.course_code] = c.grade_result;
              });

              // Major Audit
              if (major && major !== 'Undeclared Major') {
                const mandatory = await getMandatoryCourses(batch, loopYearStr, currentSem, major, 'Major');
                if (mandatory.length > 0) {
                  const missing = mandatory.filter(code => !enrolledCourses.has(code));
                  const failed = mandatory
                    .filter(code => enrolledCourses.has(code) && grades[code] && grades[code] !== 'Pass')
                    .map(code => code);

                  if (missing.length > 0 || failed.length > 0) {
                    await SpecializationMajorShortfall.upsert({
                      student_id,
                      student_name,
                      batch,
                      academic_year: normalizedYear, // Persist as Current View Shortfall
                      semester: currentSem, // Keep source semester
                      major,
                      missing_courses: missing,
                      failed_courses: failed,
                    });
                    
                    // Deduplicate results for response ?? Or allow multiple
                    majorFlagged++;
                    majorResults.push({ student_id, student_name, major, semester: currentSem, missing_courses: missing, failed_courses: failed });
                  }
                }
              }

              // Minor Audit
              if (minor && minor !== 'Undeclared Minor') {
                const mandatory = await getMandatoryCourses(batch, loopYearStr, currentSem, minor, 'Minor');
                if (mandatory.length > 0) {
                  const missing = mandatory.filter(code => !enrolledCourses.has(code));
                  const failed = mandatory
                    .filter(code => enrolledCourses.has(code) && grades[code] && grades[code] !== 'Pass')
                    .map(code => code);

                  if (missing.length > 0 || failed.length > 0) {
                    await SpecializationMinorShortfall.upsert({
                      student_id,
                      student_name,
                      batch,
                      academic_year: normalizedYear,
                      semester: currentSem,
                      minor,
                      missing_courses: missing,
                      failed_courses: failed,
                    });
                    minorFlagged++;
                    minorResults.push({ student_id, student_name, minor, semester: currentSem, missing_courses: missing, failed_courses: failed });
                  }
                }
              }
            } // end student loop
         } // end semester loop
      } // end year loop

      console.log(`[Specialization Audit] Finished. Major Flagged: ${majorFlagged}, Minor Flagged: ${minorFlagged}`);
      if (majorFlagged === 0 && minorFlagged === 0) console.log(`[Specialization Audit] Result: 0 shortfalls found.`);

      // Socket update
      try {
        const { getIo } = require('../socket');
        const io = getIo();
        io.emit('auditUpdate', { type: 'SPECIALIZATION', batch, academicYear: normalizedYear, semester });
      } catch (e) { console.error('Socket emit failed', e); }

      res.json({
        message: 'Specialization audit completed',
        flaggedMajor: majorFlagged,
        flaggedMinor: minorFlagged,
        majorResults,
        minorResults,
      });
    } catch (error) {
      console.error('[Specialization Audit] CRTICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, semester, page = 1, limit = 100, search = '' } = req.query;
      
      const where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;
      if (semester) where.semester = semester;
      
      if (search) {
        where.student_name = { [Op.iLike]: `%${search}%` };
      }

      const offset = (parseInt(page) - 1) * parseInt(limit);
      const limitVal = parseInt(limit);

      // Fetch Major and Minor shortfalls
      const [majorRows, minorRows] = await Promise.all([
        SpecializationMajorShortfall.findAll({ where, raw: true }),
        SpecializationMinorShortfall.findAll({ where, raw: true })
      ]);

      // Add type identifier
      const combined = [
        ...majorRows.map(r => ({ ...r, type: 'Major', specialization: r.major })),
        ...minorRows.map(r => ({ ...r, type: 'Minor', specialization: r.minor }))
      ];

      // Sort
      combined.sort((a, b) => a.student_name.localeCompare(b.student_name));

      const uniqueStudents = new Set(combined.map(s => s.student_id));
      const totalCount = uniqueStudents.size;
      const paginatedData = combined.slice(offset, offset + limitVal);

      // Stats
      const stats = {
        totalShortfalls: totalCount,
        majorShortfalls: majorRows.length,
        minorShortfalls: minorRows.length
      };

      res.json({
        data: paginatedData,
        stats,
        total: totalCount,
        page: parseInt(page),
        pages: Math.ceil(totalCount / limitVal)
      });
    } catch (error) {
      console.error('Error fetching specialization audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },

  async getFlaggedStudents(req, res) {
    try {
      const { type, batch, academicYear, semester } = req.query;  // type: 'major' or 'minor'
      // Old simple endpoint, keeping for compatibility if needed, but getAuditData is preferred
      if (!type) return res.status(400).json({ message: 'Type (major/minor) required' });

      let model, where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;
      if (semester) where.semester = semester;

      if (type === 'major') {
        model = SpecializationMajorShortfall;
      } else if (type === 'minor') {
        model = SpecializationMinorShortfall;
      } else {
        return res.status(400).json({ message: 'Invalid type' });
      }

      const students = await model.findAll({ where, order: [['student_name', 'ASC']] });
      res.json(students);
    } catch (error) {
      console.error('Error fetching flagged specialization students:', error);
      res.status(500).json({ message: 'Error fetching flagged students', error: error.message });
    }
  },
};

module.exports = specializationAuditingController;