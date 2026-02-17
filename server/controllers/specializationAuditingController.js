// server/controllers/specializationAuditingController.js
// Controller for Specialization auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const MandatoryCoursesCache = require('../models/MandatoryCoursesCache');
const SpecializationMajorShortfall = require('../models/SpecializationMajorShortfall');
const SpecializationMinorShortfall = require('../models/SpecializationMinorShortfall');
const NegativePrerequisite = require('../models/NegativePrerequisite');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');
const PrerequisitesCoursesCache = require('../models/PrerequisitesCoursesCache');
const Annexure = require('../models/Annexure');

// Helper Methods
function getMyTermRange(yearIndex, period) {
  let targetTerm;
  if (period.startsWith('Sem ')) {
    const semNum = parseInt(period.split(' ')[1]);

    // New Mapping based on User Instruction:
    switch (semNum) {
      case 3: targetTerm = 4; break;
      case 4: targetTerm = 5; break;
      case 5: targetTerm = 7; break;
      case 6: targetTerm = 8; break;
      case 7: targetTerm = 9; break;
      case 8: targetTerm = 10; break;
      default:
        targetTerm = (semNum - 1) * 2 + 1; // Original logic for 1 & 2
        break;
    }
  } else if (period.startsWith('Term-')) {
    const termNum = parseInt(period.split('-')[1]);
    // Per user: term 3 and term 4 corresponds to Sem 2 -> value 2
    if (termNum === 3 || termNum === 4) targetTerm = 2;
    // fallback for terms 1 & 2 (though not audited)
    else targetTerm = 1;
  } else {
    throw new Error('Invalid period format: ' + period);
  }
  // Min and Max are the same because Specialization Audit targets specific mapped terms
  return { minTerm: targetTerm, maxTerm: targetTerm };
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

// Helper: robust parsing of mandatory courses from DB (Array or String)
function parseMandatoryCourses(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    // Remove braces { } if postgres array string, and split
    const cleaned = raw.replace(/^\{|\}$/g, '');
    if (!cleaned) return [];
    return cleaned.split(',').map(s => s.trim().replace(/^"|"$/g, '')); // Handle quotes if present
  }
  return [];
}

// Helper: etc.
function getLookupBatch(batch) {
  if (!batch) return '';
  // User Requirement: "Data fixed to use Uniform BDES", so no replacement needed.
  return batch;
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
        // Year 1 Case: Specialization Audit specifically for Term 3 and Term 4 (Semester 2)
        periods = ['Term-3', 'Term-4'];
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
    return getMyTermRange(yearIndex, period);
  },

  normalizeSemester(semester) {
    // Normalize 'Sem 3', 'Sem-3', 'Sem3' to 'Sem 3'
    return normalizeSemester(semester);
  },

  async getMandatoryCourses(batch, academicYear, semester, specialization, category) {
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

      const lookupBatch = getLookupBatch(batch);
      console.log(`[Specialization Audit] Batch: ${batch}, Lookup Batch: ${lookupBatch}`);

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      // Special Case Year 1: Check if declarations are done
      const validAcademicYears = batchInfo.valid_academic_years;
      const currentYearIndex = validAcademicYears.indexOf(academicYear);
      if (currentYearIndex === 0) {
        // Year 1: only audit if declarations have been made (check StudentsMajorMinor)
        const declarationsCount = await StudentsMajorMinor.count({
          where: {
            batch: batch,
            major: { [Op.and]: [{ [Op.not]: null }, { [Op.not]: '' }] }
          }
        });

        if (declarationsCount === 0) {
            console.log(`[Specialization Audit] No declarations in Master table for ${batch}. Checking Raw Audit Data...`);
            // Fallback: Check DegreeProgressAudit for any valid major
            const rawDeclarationsCount = await DegreeProgressAudit.count({
                where: {
                    class_year: batch,
                    major: { 
                        [Op.and]: [
                            { [Op.not]: null }, 
                            { [Op.not]: '' },
                            { [Op.notILike]: '%Undeclared Major%' } // Ignore default text
                        ] 
                    }
                }
            });

            if (rawDeclarationsCount === 0) {
                 console.log(`[Specialization Audit] Batch ${batch} has no declared majors in Raw Data either. Skipping audit.`);
                 return res.json({ message: 'Audit skipped: No major declarations found for Year 1 student list.' });
            }
             console.log(`[Specialization Audit] Found ${rawDeclarationsCount} potential declarations in Raw Data for ${batch}. Proceeding.`);
        } else {
             console.log(`[Specialization Audit] Batch ${batch} has ${declarationsCount} major declarations in Year 1. Proceeding.`);
        }
      }

      // Determine Start/End Years
      const batchMatch = batch.match(/(20\d{2})/);
      if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
      const batchStartYear = parseInt(batchMatch[1], 10);

      const normalizedYear = academicYear.replace(/[–—]/g, '-');
      const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);
      console.log(`[Specialization Audit] Normalized Year: ${normalizedYear}, Start: ${selectedYearStart}`);

      // 1. Fetch ALL Students & Their FULL Course History 
      // We do this ONCE to avoid repeated DB queries inside loops.
      console.log('[Specialization Audit] Fetching student course history...');

      const allStudentRecords = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
        },
        attributes: ['student_id', 'student_name', 'major', 'minor', 'course_code', 'grade_result'],
        raw: true,
      });
      console.log(`[Specialization Audit] Fetched ${allStudentRecords.length} records from DegreeProgressAudit for batch ${batch}.`);

      // Transform into a Map: StudentID -> { info, courses: { Code: Grade } }
      const studentMap = {};
      
      const cleanStr = (val) => {
          if (!val) return '';
          let s = val.toString();
          // Remove "Undeclared Major/Minor" text specifically as it causes pollution in wrong columns
          s = s.replace(/Undeclared Major/gi, '').replace(/Undeclared Minor/gi, '');
          // Replace newlines with space, remove specific hex garbage if any (seen in export)
          s = s.replace(/[\r\n]+/g, ' ').replace(/_x[0-9A-Fa-f]{4}_/g, '');
          return s.trim();
      };

      allStudentRecords.forEach(r => {
        if (!studentMap[r.student_id]) {
          studentMap[r.student_id] = {
            student_name: r.student_name,
            major: cleanStr(r.major),
            minor: cleanStr(r.minor),
            courses: {}
          };
        }
        // Store best grade? Or just any grade?
        // Logic: If we encounter 'Pass', we overwrite. If currently 'Fail' and we find 'null' (Enrolled), we overwrite.
        // Hierarchy: Pass > Enrolled (null) > Fail > Undefined
        const currentGrade = studentMap[r.student_id].courses[r.course_code];
        const newGrade = r.grade_result;

        let shouldUpdate = false;
        if (!currentGrade) shouldUpdate = true; // First entry
        else if (currentGrade !== 'Pass') {
          if (newGrade === 'Pass') shouldUpdate = true; // Upgrade to Pass
          else if (newGrade === null) shouldUpdate = true; // Upgrade to Enrolled (from something else? usually fail)
        }

        if (shouldUpdate) {
          studentMap[r.student_id].courses[r.course_code] = newGrade;
        }
      });

      console.log(`[Specialization Audit] Loaded history for ${Object.keys(studentMap).length} students.`);

      // Fetch ALL Prerequisite courses cache for this Batch
      const prereqCacheData = await PrerequisitesCoursesCache.findAll({
        where: { batch: lookupBatch },
        raw: true
      });
      // Map structure: specializationName|category -> [prerequisiteCourses]
      const prereqCacheMap = {};
      prereqCacheData.forEach(p => {
        prereqCacheMap[`${p.specialization}|${p.category}`] = p.prerequisite_courses || [];
      });
      console.log(`[Specialization Audit] Loaded ${prereqCacheData.length} prereq cache entries for lookup batch ${lookupBatch}. Keys:`, Object.keys(prereqCacheMap));
      
      // Fetch Short Name mapping from Annexure for the Batch (Context-Aware)
      const annexureData = await Annexure.findAll({
        where: { batch },
        attributes: ['course_code', 'short_name', 'area', 'category'],
        raw: true
      });

      // Context-aware structure: shortNameContextMap[area][category][course_code] = short_name
      const shortNameContextMap = {};
      annexureData.forEach(a => {
        if (a.course_code && a.area && a.category) {
          const area = a.area.trim();
          const cat = a.category.trim();
          if (!shortNameContextMap[area]) shortNameContextMap[area] = {};
          if (!shortNameContextMap[area][cat]) shortNameContextMap[area][cat] = {};
          shortNameContextMap[area][cat][a.course_code] = a.short_name;
        }
      });
      console.log(`[Specialization Audit] Loaded ${annexureData.length} short_name context mappings from Annexure.`);

      // Fetch ALL Negative Prerequisite rules for this Batch
      const negRuleData = await NegativePrerequisite.findAll({
        where: { batch },
        raw: true
      });

      // Transform into separate lookup maps for Major and Minor
      // Map structure: specializationName -> { mandatoryCode -> [replacementCodes] }
      const majorNegMap = {};
      const minorNegMap = {};

      negRuleData.forEach(rule => {
        const replacements = rule.negative_prerequisites ? rule.negative_prerequisites.split(',').map(s => s.trim()) : [];
        const mainCourse = rule.course_code;

        if (!replacements.length || !mainCourse) return;

        // Process Major Rules (Forward & Reverse)
        if (rule.major) {
          if (!majorNegMap[rule.major]) majorNegMap[rule.major] = {};

          // Forward: Main -> [Replacements]
          if (!majorNegMap[rule.major][mainCourse]) majorNegMap[rule.major][mainCourse] = [];
          majorNegMap[rule.major][mainCourse].push({ minor: rule.minor, replacements });

          // Reverse: Replacement -> [Main] (Bidirectional Substitution)
          replacements.forEach(rep => {
            if (!majorNegMap[rule.major][rep]) majorNegMap[rule.major][rep] = [];
            majorNegMap[rule.major][rep].push({ minor: rule.minor, replacements: [mainCourse] });
          });
        }

        // Process Minor Rules (Forward & Reverse)
        if (rule.minor) {
          if (!minorNegMap[rule.minor]) minorNegMap[rule.minor] = {};

          // Forward: Main -> [Replacements]
          if (!minorNegMap[rule.minor][mainCourse]) minorNegMap[rule.minor][mainCourse] = [];
          minorNegMap[rule.minor][mainCourse].push({ major: rule.major, replacements });

          // Reverse: Replacement -> [Main]
          replacements.forEach(rep => {
            if (!minorNegMap[rule.minor][rep]) minorNegMap[rule.minor][rep] = [];
            minorNegMap[rule.minor][rep].push({ major: rule.major, replacements: [mainCourse] });
          });
        }
      });

      let majorFlagged = 0, minorFlagged = 0;
      const majorResults = [], minorResults = [];

      // 2. Inclusive Loop: From Batch Start to Selected Year
      for (let y = batchStartYear; y <= selectedYearStart; y++) {
        const loopYearStr = `${y}-${(y + 1).toString().slice(-2)}`;
        const yearIndex = y - batchStartYear;

        // Year 1 Index 0: Only audit if it's the selected year and the period is Term-3/4
        if (yearIndex === 0) {
          // Compare only the start year to avoid "2025-26" vs "2025-2026" mismatch
          const currentYearStart = y; 
          if (currentYearStart !== selectedYearStart || !semester.startsWith('Term-')) {
            console.log(`[Specialization Audit] Skipping Year 1 loop: loopStart=${currentYearStart}, selectedStart=${selectedYearStart}, semester=${semester}`);
            continue;
          }
        }

        const semStart = (yearIndex * 2) + 1; // Year 2 -> Sem 3
        const semEnd = semStart + 1;          // Year 2 -> Sem 4

        // Identify Semesters to Check
        let semestersToCheck = [];
        if (yearIndex === 0) {
          // Special Case Year 1: Only check the actual period requested (Term-3 or Term-4)
          // because students only declare specialization in Semester 2 (Term 3/4).
          // We save with the literal 'semester' name so frontend can fetch it.
          semestersToCheck = [semester];
        } else if (y < selectedYearStart) {
          // Past Year: Check Both
          semestersToCheck.push(`Sem ${semStart}`, `Sem ${semEnd}`);
        } else {
          // Selected Year: Check up to Selected Semester
          const selectedSemNum = parseInt(semester.replace(/\D/g, ''));
          if (semStart <= selectedSemNum) semestersToCheck.push(`Sem ${semStart}`);
          if (semEnd <= selectedSemNum) semestersToCheck.push(`Sem ${semEnd}`);
        }

        if (semestersToCheck.length === 0) continue;
        console.log(`[Specialization Audit] Checking ${loopYearStr}: ${semestersToCheck.join(', ')}`);

        // 3. Semester Audit
        for (const currentSem of semestersToCheck) {
          // Fetch Mandatory Courses for Major/Minor for this Sem using LOOKUP BATCH
          // We fetch ALL specs to cache them, or iterate students groups?
          // Optimization: Iterate unique Majors/Minors present in studentMap?
          // Simpler: Iterate students, check their Major/Minor requirements.
          // To avoid N+1, we can pre-fetch distinct Majors/Minors mandates for this Sem/Batch.

          // Fetch ALL cache for this batch/year/sem
          const mandatesCache = await MandatoryCoursesCache.findAll({
            where: {
              batch: lookupBatch, // Use UGDES2024 etc
              // academic_year: loopYearStr, // DB might match normalizedYear logic? 
              // Wait, MandatoryCoursesCache usually stores "2025-2026". loopYearStr is "2025-2026".
              // However, user data might have implicit year logic.
              // Let's try matching academic_year strictly.
              academic_year: loopYearStr,
              semester: normalizeSemester(currentSem)
            },
            raw: true
          });

          // Transform Cache: Key = Spec|Category -> [Courses]
          const mandateMap = {};
          mandatesCache.forEach(m => {
            const key = `${m.specialization}|${m.category}`;
            mandateMap[key] = parseMandatoryCourses(m.mandatory_courses);
          });

          // Loop Students
          let logCount = 0;
          for (const [studentId, data] of Object.entries(studentMap)) {
            if (yearIndex === 0 && logCount < 5) {
               console.log(`[DEBUG YEAR1] Student: ${studentId}, Name: ${data.student_name}, Major: '${data.major}', Minor: '${data.minor}'`);
               logCount++;
            }
            // Major Check
            if (data.major && data.major !== 'Undeclared Major') {
              const missing = [];
              const failed = [];
              const requirements = mandateMap[`${data.major}|Major`] || [];

              requirements.forEach(reqCode => {
                const grade = data.courses[reqCode]; // Pass, null(Enrolled), Fail(Grade), or undefined(Missing)
                const isTargetStudent = studentId === '240442';

                if (isTargetStudent) {
                  console.log(`[DEBUG 240442] [Major Audit] Checking Mandatory Course: ${reqCode} | Current Grade: ${grade} | Major: ${data.major} | Minor: ${data.minor || 'None'}`);
                }

                if (grade === 'Pass' || grade === null) {
                  // Already satisfied or in-progress
                  return;
                }

                // Not passed/enrolled. Check Negative Prerequisites (Replacements)
                // 1. Get all rules defined for this Major and Course
                const rules = (majorNegMap[data.major] || {})[reqCode] || [];

                // 2. Filter rules that match the student's Minor (or have no Minor constraint)
                const applicableRules = rules.filter(r => {
                  const ruleMinor = r.minor ? r.minor.trim() : null; // Normalize
                  const studentMinor = data.minor;

                  // Match if Rule has NO Minor constraint OR Rule Match matches Student Minor
                  const matches = (!ruleMinor) || (ruleMinor === studentMinor);

                  if (isTargetStudent) {
                    console.log(`[DEBUG 240442]   -> Evaluating Rule: [Minor Constraint: '${ruleMinor || 'ANY'}'] vs [Student Minor: '${studentMinor}'] ==> ${matches ? 'MATCH' : 'SKIP'}`);
                    if (matches) console.log(`[DEBUG 240442]      -> Replacements: [${r.replacements.join(', ')}]`);
                  }
                  return matches;
                });

                // 3. Collect valid unique replacement codes
                const allReplacements = applicableRules.flatMap(r => r.replacements);
                const uniqueReplacements = [...new Set(allReplacements)];

                // 4. Check if ANY replacement is Passed or Enrolled
                const hasPassedReplacement = uniqueReplacements.some(repCode => {
                  const repGrade = data.courses[repCode];
                  const isValid = repGrade === 'Pass' || repGrade === null;

                  if (isTargetStudent) {
                    let status = 'Not Taken (undefined)';
                    if (repGrade === 'Pass') status = 'Passed';
                    if (repGrade === null) status = 'Enrolled (In Progress)';
                    if (typeof repGrade === 'string' && repGrade !== 'Pass') status = `Failed (${repGrade})`;

                    console.log(`[DEBUG 240442]      -> Checking Replacement '${repCode}': Status = ${status} ==> ${isValid ? 'VALID' : 'INVALID'}`);
                  }
                  return isValid;
                });

                if (hasPassedReplacement) {
                  if (isTargetStudent) console.log(`[DEBUG 240442]   => RESULT: SKIP Flagging '${reqCode}'. Valid replacement found.`);
                  console.log(`[Specialization Audit] Student ${studentId} skipped Major shortfall for ${reqCode} due to replacement.`);
                  return; // Don't flag
                }

                if (isTargetStudent) console.log(`[DEBUG 240442]   => RESULT: FLAG '${reqCode}'. No valid replacement passed/enrolled.`);

                // If we reach here, it's a genuine shortfall
                if (grade === undefined) {
                  missing.push(reqCode);
                } else {
                  failed.push(reqCode);
                }
              });

                  // --- NEW: Prerequisite Check for Major ---
                  const majorKey = `${(data.major || '').trim()}|Major`;
                  const prereqs = prereqCacheMap[majorKey] || [];
                  
                  if (studentId === '250191') {
                     console.log(`[DEBUG 250191] Major Prereq Check START. Batch: ${batch}. Major (Raw): '${data.major}', Key: '${majorKey}'`);
                     console.log(`[DEBUG 250191] Prereqs found in cache for EXACT key: [${prereqs.join(', ')}]`);
                     
                     if (prereqs.length === 0) {
                         console.log(`[DEBUG 250191] No prerequisites found. Inspecting available keys starting with 'Design' or 'Data'...`);
                         const allKeys = Object.keys(prereqCacheMap);
                         const candidates = allKeys.filter(k => k.startsWith('Design') || k.startsWith('Data') || k.includes('Science'));
                         console.log(`[DEBUG 250191] Candidate Keys in Cache:`);
                         candidates.forEach(c => console.log(`   - '${c}' -> [${prereqCacheMap[c].join(', ')}]`));
                     }
                  }

                  if (prereqs.length > 0) {
                    const prereqStatuses = prereqs.map(p => {
                        const s = data.courses[p];
                        // Debug individual course status for 250191
                        if (studentId === '250191') {
                            console.log(`[DEBUG 250191] checking course '${p}': status = ${s}`);
                        }
                        return s;
                    });
                    
                    const hasPass = prereqStatuses.some(s => typeof s === 'string' && s.trim().toLowerCase() === 'pass');
                    const hasEnrolled = prereqStatuses.includes(null) || prereqStatuses.includes('');
                    
                    if (studentId === '250191') {
                        console.log(`[DEBUG 250191] hasPass: ${hasPass}, hasEnrolled: ${hasEnrolled}`);
                    }

                    if (!hasPass && !hasEnrolled) {
                      const hasFail = prereqStatuses.some(s => typeof s === 'string' && s.trim().toLowerCase() === 'fail');

                      // Filter prerequisites to find Core courses for this specific Major
                      const majorArea = (data.major || '').trim();
                      
                      const corePrereqs = prereqs.filter(p => {
                        // Context-aware lookup
                        let contextShortName = null;
                        if (shortNameContextMap[majorArea] && shortNameContextMap[majorArea]['Major']) {
                            contextShortName = shortNameContextMap[majorArea]['Major'][p];
                        }
                        
                        // Fallback: Check global map if context fails? (Maybe not, strict is better)
                        // But let's debug what short_name we found
                        if (studentId === '250191') {
                            console.log(`[DEBUG 250191] Filter Check: Course '${p}' -> ShortName: '${contextShortName}' (Expected 'MjCo')`);
                        }
                        
                        return contextShortName === 'MjCo';
                      });
                      
                      if (studentId === '250191') {
                          console.log(`[DEBUG 250191] corePrereqs identified: [${corePrereqs.join(', ')}]`);
                      }

                      if (corePrereqs.length > 0) {
                        // Logic: If there's at least one MjCo course among the missing prerequisites, we flag the record. 
                        // We label it with the FIRST MjCo course we found.
                        const targetCourse = corePrereqs[0];
                        const prereqLabel = `(Missing Core: ${targetCourse})`;
                        
                        if (hasFail) {
                          failed.push(prereqLabel);
                        } else {
                          missing.push(prereqLabel);
                        }
                        
                        if (batch === 'UGLE2025' || studentId === '250951' || studentId === '240951' || studentId === '250191') {
                          console.log(`[DEBUG PREREQ] Student: ${studentId} | Flagged: ${prereqLabel}`);
                        }
                      } else {
                        // No mandatory core course found in prerequisites for this specialization
                        if (batch === 'UGLE2025' || studentId === '250951' || studentId === '240951' || studentId === '250191') {
                          console.log(`[DEBUG PREREQ] Student: ${studentId} | Skipping Flag: No 'MjCo' found in prerequisites for Major '${data.major}'`);
                        }
                      }
                    } else {
                        if (studentId === '250191') {
                             console.log(`[DEBUG 250191] Skipping Flag: Student has passed or is enrolled in at least one prerequisite.`);
                        }
                    }
                  } else {
                      if (studentId === '250191') {
                          console.log(`[DEBUG 250191] No prerequisites found for this major key.`);
                      }
                  }

              if (missing.length > 0 || failed.length > 0) {
                await SpecializationMajorShortfall.upsert({
                  student_id: studentId,
                  student_name: data.student_name,
                  batch: batch,
                  academic_year: normalizedYear,
                  semester: currentSem, // Source
                  major: data.major,
                  missing_courses: missing,
                  failed_courses: failed
                });
                majorFlagged++;
                majorResults.push({ studentId, missing, failed });
              }
            }

            // Minor Check
            if (data.minor && data.minor !== 'Undeclared Minor') {
              const missing = [];
              const failed = [];
              const requirements = mandateMap[`${data.minor}|Minor`] || [];

              requirements.forEach(reqCode => {
                const grade = data.courses[reqCode];
                const isTargetStudent = studentId === '240442';

                if (isTargetStudent) {
                  console.log(`[DEBUG 240442] [Minor Audit] Checking Mandatory Course: ${reqCode} | Current Grade: ${grade} | Major: ${data.major || 'None'} | Minor: ${data.minor}`);
                }

                if (grade === 'Pass' || grade === null) {
                  return;
                }

                // Check Negative Prerequisites (Replacements)
                const rules = (minorNegMap[data.minor] || {})[reqCode] || [];
                const applicableRules = rules.filter(r => {
                  const ruleMajor = r.major ? r.major.trim() : null;
                  const studentMajor = data.major;

                  const matches = (!ruleMajor) || (ruleMajor === studentMajor);

                  if (isTargetStudent) {
                    console.log(`[DEBUG 240442]   -> Evaluating Rule: [Major Constraint: '${ruleMajor || 'ANY'}'] vs [Student Major: '${studentMajor}'] ==> ${matches ? 'MATCH' : 'SKIP'}`);
                    if (matches) console.log(`[DEBUG 240442]      -> Replacements: [${r.replacements.join(', ')}]`);
                  }
                  return matches;
                });

                const allReplacements = applicableRules.flatMap(r => r.replacements);
                const uniqueReplacements = [...new Set(allReplacements)];

                const hasPassedReplacement = uniqueReplacements.some(repCode => {
                  const repGrade = data.courses[repCode];
                  const isValid = repGrade === 'Pass' || repGrade === null;

                  if (isTargetStudent) {
                    let status = 'Not Taken (undefined)';
                    if (repGrade === 'Pass') status = 'Passed';
                    if (repGrade === null) status = 'Enrolled (In Progress)';
                    if (typeof repGrade === 'string' && repGrade !== 'Pass') status = `Failed (${repGrade})`;

                    console.log(`[DEBUG 240442]      -> Checking Replacement '${repCode}': Status = ${status} ==> ${isValid ? 'VALID' : 'INVALID'}`);
                  }
                  return isValid;
                });

                if (hasPassedReplacement) {
                  if (isTargetStudent) console.log(`[DEBUG 240442]   => RESULT: SKIP Flagging '${reqCode}'. Valid replacement found.`);
                  console.log(`[Specialization Audit] Student ${studentId} skipped Minor shortfall for ${reqCode} due to replacement.`);
                  return;
                }

                if (isTargetStudent) console.log(`[DEBUG 240442]   => RESULT: FLAG '${reqCode}'. No valid replacement passed/enrolled.`);

                if (grade === undefined) {
                  missing.push(reqCode);
                } else {
                  failed.push(reqCode);
                }
              });

                // --- NEW: Prerequisite Check for Minor ---
                const minorKey = `${(data.minor || '').trim()}|Minor`;
                const prereqs = prereqCacheMap[minorKey] || [];
                if (prereqs.length > 0) {
                  const prereqStatuses = prereqs.map(p => data.courses[p]);
                  const hasPass = prereqStatuses.some(s => typeof s === 'string' && s.trim().toLowerCase() === 'pass');
                  const hasEnrolled = prereqStatuses.includes(null) || prereqStatuses.includes('');
                  
                  if (!hasPass && !hasEnrolled) {
                    const hasFail = prereqStatuses.some(s => typeof s === 'string' && s.trim().toLowerCase() === 'fail');

                    // Filter prerequisites to find Core courses for this specific Minor
                    const minorArea = (data.minor || '').trim();
                    const corePrereqs = prereqs.filter(p => {
                      const contextShortName = (shortNameContextMap[minorArea] && shortNameContextMap[minorArea]['Minor']) 
                        ? shortNameContextMap[minorArea]['Minor'][p] 
                        : null;
                      return contextShortName === 'MnCo';
                    });

                    if (corePrereqs.length > 0) {
                      const targetCourse = corePrereqs[0];
                      const prereqLabel = `(Missing Core: ${targetCourse})`;
                      
                      if (hasFail) {
                        failed.push(prereqLabel);
                      } else {
                        missing.push(prereqLabel);
                      }
                    } else {
                      // No mandatory core course found in prerequisites for this specialization
                    }
                  }
                }

              if (missing.length > 0 || failed.length > 0) {
                await SpecializationMinorShortfall.upsert({
                  student_id: studentId,
                  student_name: data.student_name,
                  batch: batch,
                  academic_year: normalizedYear,
                  semester: currentSem,
                  minor: data.minor,
                  missing_courses: missing,
                  failed_courses: failed
                });
                minorFlagged++;
                minorResults.push({ studentId, missing, failed });
              }
            }
          }
        }
      }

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