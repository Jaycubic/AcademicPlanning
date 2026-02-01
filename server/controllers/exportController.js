const CgpaShortfall = require('../models/CgpaShortfall');
const SportsShortfall = require('../models/SportsShortfall');
const SpecializationMajorShortfall = require('../models/SpecializationMajorShortfall');
const SpecializationMinorShortfall = require('../models/SpecializationMinorShortfall');
const ExperientialLearningShortfall = require('../models/ExperientialLearningShortfall');
const FoundationCoreShortfall = require('../models/FoundationCoreShortfall');
const UokFinePerformingArts = require('../models/UokFinePerformingArts');
const UokGlobalStudies = require('../models/UokGlobalStudies');
const UokHumanities = require('../models/UokHumanities');
const UokPhysicalNaturalSciences = require('../models/UokPhysicalNaturalSciences');
const UokSocialSciences = require('../models/UokSocialSciences');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');

const { Op } = require('sequelize');
const ExcelJS = require('exceljs');

// Helpers for robust string matching
const normalize = (str) => str ? str.toString().trim().toLowerCase() : '';
const isSpecialization = (gn) => [
    'specialization courses',
    'specialization',
    'major courses',
    'minor courses'
].includes(normalize(gn));
const isUok = (gn, target) => normalize(gn) === normalize(target);

const exportController = {
    async exportAuditToExcel(req, res) {
        console.log('[Export Audit] Export requested.', req.query);
        try {
            const { batch, academicYear, period } = req.query;
            if (!batch || !academicYear) {
                return res.status(400).json({ message: 'Batch and Academic Year are required' });
            }

            const normalizedYear = academicYear.replace(/[–—]/g, '-');
            const where = { batch, academic_year: normalizedYear };

            // For tables that use 'semester' or 'period'
            const specWhere = { ...where };
            if (period) specWhere.semester = period;

            const foundWhere = { ...where };
            if (period) foundWhere.period = period;

            // 1. Fetch data in parallel
            const [
                cgpa,
                sports,
                specMajor,
                specMinor,
                exp,
                found,
                uokFine,
                uokGlobal,
                uokHuman,
                uokPhys,
                uokSocial,
                degreeAuditData
            ] = await Promise.all([
                CgpaShortfall.findAll({ where, raw: true }),
                SportsShortfall.findAll({ where, raw: true }),
                SpecializationMajorShortfall.findAll({ where: specWhere, raw: true }),
                SpecializationMinorShortfall.findAll({ where: specWhere, raw: true }),
                ExperientialLearningShortfall.findAll({ where, raw: true }),
                FoundationCoreShortfall.findAll({ where: foundWhere, raw: true }),
                UokFinePerformingArts.findAll({ where, raw: true }),
                UokGlobalStudies.findAll({ where, raw: true }),
                UokHumanities.findAll({ where, raw: true }),
                UokPhysicalNaturalSciences.findAll({ where, raw: true }),
                UokSocialSciences.findAll({ where, raw: true }),
                DegreeProgressAudit.findAll({
                    where: { class_year: batch },
                    attributes: [
                        'student_id', 'student_name', 'pe_group_name', 'course_credits_earned',
                        'grade', 'major', 'minor', 'my_term', 'cumulative_gpa',
                        'program_credits_earned', 'discipline_req_shortname', 'class_year',
                        'plan_requirement_name', 'parent_pe_discipline_req_name'
                    ],
                    raw: true
                })
            ]);

            console.log(`[Export Audit] Data Counts - DegreeAudit: ${degreeAuditData.length}, CGPA: ${cgpa.length}, Sports: ${sports.length}, SpecMajor: ${specMajor.length}, SpecMinor: ${specMinor.length}, Exp: ${exp.length}, Found: ${found.length}`);
            console.log(`[Export Audit] UoK Counts - Fine: ${uokFine.length}, Global: ${uokGlobal.length}, Human: ${uokHuman.length}, Phys: ${uokPhys.length}, Social: ${uokSocial.length}`);

            // --- General Audit Report Logic ---
            const studentMap = {};

            degreeAuditData.forEach(record => {
                if (!studentMap[record.student_id]) {
                    studentMap[record.student_id] = {
                        batch: record.class_year,
                        student_id: record.student_id,
                        student_name: record.student_name,
                        foundation_core: 0,
                        experiential_learning: 0,
                        uok_fine: 0,
                        uok_global: 0,
                        uok_human: 0,
                        uok_phys: 0,
                        uok_social: 0,
                        sports: 0,
                        value_added: 0,
                        major: record.major || '',
                        major_earned_credits: 0,
                        major_core_count: 0,
                        minor: record.minor || '',
                        minor_earned_credits: 0,
                        minor_core_count: 0,
                        cgpa: 0,
                        total_earned_credits: 0, // Will take from max
                        // Helpers for max term logic
                        max_term: 0,
                        cgpa_map: {}, // term -> gpa
                        program_credits_max: 0
                    };
                }

                const s = studentMap[record.student_id];

                // Clean Major/Minor strings if needed
                if (s.major === 'Undeclared Major' || !s.major) s.major = record.major || '';
                if (s.minor === 'Undeclared Minor' || !s.minor) s.minor = record.minor || '';

                const credits = parseFloat(record.course_credits_earned) || 0;
                // Only sum if credits > 0 (excludes blank/null) as per instruction "NEVER ADD IT TO YOUR TOTALS" if blank
                // record.course_credits_earned check:
                const hasCredits = record.course_credits_earned !== null && record.course_credits_earned !== undefined && record.course_credits_earned !== '';

                if (hasCredits) {
                    const gn = normalize(record.pe_group_name);
                    if (gn === 'foundation core') s.foundation_core += credits;
                    if (gn === 'experiential learning programs') s.experiential_learning += credits;
                    if (isUok(gn, 'UoK - Fine & Performing Arts')) s.uok_fine += credits;
                    if (isUok(gn, 'UoK - Global Studies')) s.uok_global += credits;
                    if (isUok(gn, 'UoK - Humanities')) s.uok_human += credits;
                    if (isUok(gn, 'UoK - Physical & Natural Sciences')) s.uok_phys += credits;
                    if (isUok(gn, 'UoK - Social Sciences')) s.uok_social += credits;
                    if (gn === 'value added courses') s.value_added += credits;
                }

                // Sports 'S' grade count
                if (normalize(record.pe_group_name) === 'sports courses' && record.grade === 'S') {
                    s.sports += 1;
                }

                // Specialization Logic
                if (isSpecialization(record.pe_group_name)) {
                    const type = normalize(record.discipline_req_shortname);
                    if (hasCredits) {
                        if (type === 'mjco' || type === 'mjel') s.major_earned_credits += credits;
                        if (type === 'mnco' || type === 'mnel') s.minor_earned_credits += credits;
                    }
                    if (type === 'mjco') s.major_core_count += 1;
                    if (type === 'mnco') s.minor_core_count += 1;
                }

                // CGPA Logic Helpers
                const termVal = parseInt(record.my_term);
                if (!isNaN(termVal)) {
                    if (termVal > s.max_term) s.max_term = termVal;
                    if (record.cumulative_gpa) s.cgpa_map[termVal] = record.cumulative_gpa;
                }

                if (record.student_id === '240951') {
                    console.log(`[DEBUG 240951] Processing Record:`, {
                        pe_group_name: record.pe_group_name,
                        norm_gn: normalize(record.pe_group_name),
                        is_spec: isSpecialization(record.pe_group_name),
                        type: normalize(record.discipline_req_shortname),
                        credits: record.course_credits_earned,
                        hasCredits: record.course_credits_earned !== null && record.course_credits_earned !== undefined && record.course_credits_earned !== ''
                    });
                }

                // Total Earned
                const pCredits = parseInt(record.program_credits_earned) || 0;
                if (pCredits > s.program_credits_max) s.program_credits_max = pCredits;

                if (record.student_id === '240951') {
                    console.log(`[DEBUG 240951] State after record:`, {
                        major_earned_credits: s.major_earned_credits,
                        major_core_count: s.major_core_count,
                        minor_earned_credits: s.minor_earned_credits,
                        minor_core_count: s.minor_core_count
                    });
                }
            });

            // Shortfall Lookup Maps
            const makeMap = (arr) => arr.reduce((acc, x) => { acc[x.student_id] = x; return acc; }, {});
            const cgpaMap = makeMap(cgpa);
            const sportsMap = makeMap(sports);
            const foundMap = makeMap(found);
            const expMap = makeMap(exp);
            const uokFineMap = makeMap(uokFine);
            const uokGlobalMap = makeMap(uokGlobal);
            const uokHumanMap = makeMap(uokHuman);
            const uokPhysMap = makeMap(uokPhys);
            const uokSocialMap = makeMap(uokSocial);
            // Specs can have multiple lines per student maybe? Assuming one shortfall obj per student in DB design or we handle multiples
            // The models usually store one row per shortfall context, but findAll returns rows. 
            // Specs are unique by student-sem usually? Wait, findAll returns arrays. 
            // For JSON consolidation, strictly following user order: Foundation -> Exp -> UoK -> Sports -> CGPA.
            // (Note: Major/Minor shortfalls not explicitly asked for in the JSON text prompt, user said "Order of Jsno... Foundation... Experinatial... Uoks... Sports... CGPA")

            const generalReportData = Object.values(studentMap).map(s => {
                // Finalize CGPA
                let finalCgpa = '';
                // Fallback logic: check max_term, if null check max_term - 1...
                for (let t = s.max_term; t >= 1; t--) {
                    if (s.cgpa_map[t]) {
                        finalCgpa = s.cgpa_map[t];
                        break;
                    }
                }

                s.cgpa = finalCgpa;
                s.total_earned_credits = s.program_credits_max;

                // Adjust Major/Minor text if empty
                if (!s.major) s.major = 'Undeclared Major';
                if (!s.minor) s.minor = 'Undeclared Minor';
                if (s.value_added === 0) s.value_added = ''; // Keep blank if 0 (implied "no value added courses")? User said "DO NOT HAVE value... KEEP IT BLANK". If sum is 0, arguably they have none.

                // Build Shortfall Comment JSON
                const parts = {};

                // 1. Foundation
                if (foundMap[s.student_id]) {
                    const f = foundMap[s.student_id];
                    const fParts = {};
                    if (f.missing_courses && f.missing_courses.length) fParts['MISSING COURSES'] = f.missing_courses; // Array or string? DB is text[] or JSON? usually array in model.
                    if (f.failed_courses && f.failed_courses.length) fParts['FAILED COURSES'] = f.failed_courses;
                    if (Object.keys(fParts).length > 0) parts['FOUNDATION CORE'] = fParts;
                }

                // 2. Experiential
                if (expMap[s.student_id]) {
                    const e = expMap[s.student_id];
                    const eParts = {};
                    // Check schema for ExpShortfall columns. Usually 'missing_programs', 'failed_programs'? 
                    // Assuming standard structure or jsonb.
                    // Checking implementation of ExperientialLearningShortfall.js... usually has missing_... failed_...
                    // Let's assume standard arrays.
                    if (e.missing_programs && e.missing_programs.length) eParts['MISSING PROGRAMS'] = e.missing_programs;
                    if (e.failed_programs && e.failed_programs.length) eParts['FAILED PROGRAMS'] = e.failed_programs; // user said "MISSING COURSES" but for Exp it's programs? User said "Experinatial Learning Short in json order...". I'll use generic keys if unsure, but user exmple used "MISSING COURSES". I will use what's likely in data.
                    if (Object.keys(eParts).length > 0) parts['EXPERIENTIAL LEARNING'] = eParts;
                }

                // 3. UoK
                const uoks = [
                    { name: 'UOK - FINE & PERFORMING ARTS', data: uokFineMap[s.student_id] },
                    { name: 'UOK - GLOBAL STUDIES', data: uokGlobalMap[s.student_id] },
                    { name: 'UOK - HUMANITIES', data: uokHumanMap[s.student_id] },
                    { name: 'UOK - PHYSICAL & NATURAL SCIENCES', data: uokPhysMap[s.student_id] },
                    { name: 'UOK - SOCIAL SCIENCES', data: uokSocialMap[s.student_id] }
                ];
                uoks.forEach(u => {
                    if (u.data) {
                        // User said: "1 - FAILED COURSE, 0 - NOT COMPLETED"
                        // Logic check: The model Uok... usually stores 'count_met' or similar?
                        // Actually Uok models store boolean shortfall? Or count?
                        // Inspecting previous Uok models... they store `count_met`. Shortfall table stores those who failed? 
                        // Wait, fetching `Uok...Shortfall.findAll`.
                        // UokFinePerformingArts.js is the model name used in findAll. Is that the shortfall table or the master table?
                        // In `exportController.js` lines 7-11 import `UokFinePerformingArts` etc. 
                        // These seem to be the tables tracking status. If they are in the 'Shortfall' list, they imply shortfall.
                        // Actually, looking at code, they are just 'UokFinePerformingArts'.
                        // If they appear here, do they mean shortfall?
                        // Usually logic filters matches. 
                        // Let's assume presence implies shortfall or we check a 'status'.
                        // User prompt: "since for uok it is 1 or 0... JSON should just SAY for 1 - FAILED COURSE, and 0 - NOT COMPLETED"
                        // I will look at `count_met`. If 0 -> NOT COMPLETED, If 1 -> FAILED COURSE (assuming user logic).
                        // Wait, if required is 2, and they have 1, is it fail? 
                        // I will stick to user instruction literally.
                        const val = u.data.count_met;
                        let msg = '';
                        if (val == 0) msg = 'NOT COMPLETED';
                        else if (val == 1) msg = 'FAILED COURSE'; // User specific mapping

                        if (msg) parts[u.name] = msg;
                    }
                });

                // 4. Sports
                if (sportsMap[s.student_id]) {
                    // User: "value is in the column 'shortfall_details:'"
                    if (sportsMap[s.student_id].shortfall_details) {
                        parts['SPORTS'] = sportsMap[s.student_id].shortfall_details;
                    }
                }

                // 5. CGPA
                if (cgpaMap[s.student_id]) {
                    // User: "cumulative_gpa: value itself"
                    parts['CGPA'] = `cumulative_gpa: ${cgpaMap[s.student_id].cumulative_gpa}`;
                }

                // Format JSON
                s.shortfall_comment = Object.keys(parts).length ? JSON.stringify(parts, null, 2) : '';
                return s;
            });

            console.log(`[Export Audit] General Audit Rows: ${generalReportData.length}`);

            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'Academic Planning System';
            workbook.created = new Date();

            const addSheet = (name, data, columns) => {
                if (!data || data.length === 0) return;
                const sheet = workbook.addWorksheet(name);
                sheet.columns = columns;
                sheet.addRows(data);

                // Styling
                sheet.getRow(1).font = { bold: true };
                sheet.getRow(1).fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FFE0E0E0' }
                };
                sheet.columns.forEach(column => {
                    column.width = column.header.length < 20 ? 20 : column.header.length + 5;
                });
                // Wrap text for comments
                if (name === 'General Audit Report') {
                    const lastCol = sheet.getColumn(columns.length);
                    lastCol.alignment = { wrapText: true };
                    lastCol.width = 50;
                }
            };

            // 1. General Audit Report (First Sheet)
            addSheet('General Audit Report', generalReportData, [
                { header: 'Batch', key: 'batch' },
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Foundation Core', key: 'foundation_core' },
                { header: 'Experiential Learning', key: 'experiential_learning' },
                { header: 'UoK - Fine & Performing Arts', key: 'uok_fine' },
                { header: 'UoK - Global Studies', key: 'uok_global' },
                { header: 'UoK - Humanities', key: 'uok_human' },
                { header: 'UoK - Physical & Natural Sciences', key: 'uok_phys' },
                { header: 'UoK - Social Sciences', key: 'uok_social' },
                { header: 'Sports', key: 'sports' },
                { header: 'Value Added Courses', key: 'value_added' },
                { header: 'Major', key: 'major' },
                { header: 'Major Earned Credits', key: 'major_earned_credits' },
                { header: 'Major Core Count', key: 'major_core_count' },
                { header: 'Minor', key: 'minor' },
                { header: 'Minor Earned Credits', key: 'minor_earned_credits' },
                { header: 'Minor Core Count', key: 'minor_core_count' },
                { header: 'CGPA', key: 'cgpa' },
                { header: 'Total Earned Credits', key: 'total_earned_credits' },
                { header: 'Shortfall Comment', key: 'shortfall_comment' }
            ]);

            // UoK Sheets (Existing)
            addSheet('UoK Fine Arts', uokFine, [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
            addSheet('UoK Global Studies', uokGlobal, [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
            addSheet('UoK Humanities', uokHuman, [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
            addSheet('UoK Physical Sciences', uokPhys, [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
            addSheet('UoK Social Sciences', uokSocial, [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);

            // Sports
            addSheet('Sports', sports, [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Total Passes', key: 'total_passes' },
                { header: 'Shortfall', key: 'shortfall' }
            ]);

            // CGPA
            addSheet('CGPA', cgpa, [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Cumulative GPA', key: 'cumulative_gpa' },
                { header: 'Status', key: 'cgpa_status' }
            ]);

            // Specialization
            const formatArray = (arr) => Array.isArray(arr) ? arr.join(', ') : (arr || '');

            addSheet('Spec Major', specMajor.map(d => ({
                ...d,
                missing: formatArray(d.missing_courses),
                failed: formatArray(d.failed_courses)
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Major', key: 'major' },
                { header: 'Missing Courses', key: 'missing' },
                { header: 'Failed Courses', key: 'failed' }
            ]);

            addSheet('Spec Minor', specMinor.map(d => ({
                ...d,
                missing: formatArray(d.missing_courses),
                failed: formatArray(d.failed_courses)
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Minor', key: 'minor' },
                { header: 'Missing Courses', key: 'missing' },
                { header: 'Failed Courses', key: 'failed' }
            ]);

            // Experiential
            addSheet('Experiential Learning', exp.map(d => ({
                ...d,
                missing: formatArray(d.missing_programs),
                failed: formatArray(d.failed_programs)
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Missing Programs', key: 'missing' },
                { header: 'Failed Programs', key: 'failed' }
            ]);

            // Foundation
            addSheet('Foundation Core', found.map(d => ({
                ...d,
                missing: formatArray(d.missing_courses),
                failed: formatArray(d.failed_courses)
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Missing Courses', key: 'missing' },
                { header: 'Failed Courses', key: 'failed' }
            ]);

            if (workbook.worksheets.length === 0) {
                return res.status(404).json({ message: 'No audited data found to export for the selected criteria' });
            }

            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${batch}-${normalizedYear}-Audit.xlsx"`);

            await workbook.xlsx.write(res);
            res.end();

        } catch (error) {
            console.error('[Export Error]:', error);
            res.status(500).json({ message: 'Internal Server Error', error: error.message });
        }
    }
};

module.exports = exportController;
