// server/controllers/pgExportController.js
const ExcelJS = require('exceljs');
const { Op } = require('sequelize');

// Core PG Models
const PgDegreeProgressAudit = require('../../../models/PgDegreeProgressAudit');
const PgCgpaShortfall = require('../../../models/PgCgpaShortfall');
const PgSportsShortfall = require('../../../models/PgSportsShortfall');

// PgMscAudit Shortfall Models
const PgCoreCourseShortfall = require('../../../models/PgMscAudit/PgCoreCourseShortfall');
const PgLiberalEducationShortfall = require('../../../models/PgMscAudit/PgLiberalEducationShortfall');
const PgValueAddedShortfall = require('../../../models/PgMscAudit/PgValueAddedShortfall');
const PgCapstoneCourseShortfall = require('../../../models/PgMscAudit/PgCapstoneCourseShortfall');
const PgExperientialLearningShortfall = require('../../../models/PgMscAudit/PgExperientialLearningShortfall');
const PgSpecializationMajorShortfall = require('../../../models/PgMscAudit/PgSpecializationMajorShortfall');
const PgSpecializationMinorShortfall = require('../../../models/PgMscAudit/PgSpecializationMinorShortfall');
const PgGraduationProjectShortfall = require('../../../models/PgMscAudit/PgGraduationProjectShortfall');
const PgElectiveCourseShortfall = require('../../../models/PgMscAudit/PgElectiveCourseShortfall');

// --- Helpers ---
const normalize = (str) => {
    if (!str) return '';
    return str.toString()
        .replace(/_x[0-9A-Fa-f]{4}_/g, '')
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .toLowerCase();
};

const ensureNum = (arr) => arr.map(x => ({ ...x, student_id: Number(x.student_id) }));
const makeMap = (arr) => arr.reduce((acc, x) => { acc[Number(x.student_id)] = x; return acc; }, {});
const makeMultiMap = (arr) => arr.reduce((acc, x) => {
    const id = Number(x.student_id);
    if (!acc[id]) acc[id] = [];
    acc[id].push(x);
    return acc;
}, {});

const getBatchType = (batch) => {
    if (!batch) return 'PGB';
    if (batch.startsWith('PGPEI')) return 'PGPEI';
    if (batch.startsWith('PGC')) return 'PGC';
    if (batch.startsWith('PGB')) return 'PGB';
    if (batch.startsWith('MSC')) return 'MSC';
    return 'PGB';
};

const formatArray = (val) => {
    if (!val) return '';
    if (Array.isArray(val)) return val.join(', ');
    if (typeof val === 'string') {
        const cleaned = val.replace(/^\{|\}$/g, '').replace(/"/g, '');
        return cleaned;
    }
    return String(val);
};

const cleanStr = (val) => {
    if (!val) return '';
    return val.toString()
        .replace(/Undeclared Major/gi, '')
        .replace(/Undeclared Minor/gi, '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/_x[0-9A-Fa-f]{4}_/g, '')
        .trim();
};

const pgExportController = {
    async exportPgAuditToExcel(req, res) {
        console.log('[PG Export] Export requested.', req.query);
        try {
            const { batch, academicYear, period } = req.query;
            if (!batch || !academicYear) {
                return res.status(400).json({ message: 'Batch and Academic Year are required' });
            }

            const normalizedYear = academicYear.replace(/[–—]/g, '-');
            const batchType = getBatchType(batch);

            // Batch-type eligibility
            const isLiberalEdEligible = ['PGB', 'PGC'].includes(batchType);
            const isValueAddedEligible = ['PGB', 'PGC'].includes(batchType);
            const isCapstoneEligible = ['PGB', 'PGC', 'PGPEI'].includes(batchType);
            const isExperientialEligible = ['PGB', 'PGC', 'MSC'].includes(batchType);
            const isGraduationProjectEligible = batchType === 'PGC';
            const isElectiveEligible = batchType === 'PGPEI';
            const isSpecializationEligible = ['PGB', 'PGC', 'MSC'].includes(batchType);

            const baseWhere = { batch, academic_year: normalizedYear };
            const periodWhere = period ? { ...baseWhere, period } : { ...baseWhere };

            // Fetch all data in parallel
            const [
                degreeAuditData,
                cgpaShortfalls,
                sportsShortfalls,
                coreShortfalls,
                liberalEdShortfalls,
                valueAddedShortfalls,
                capstoneShortfalls,
                experientialShortfalls,
                specMajorShortfalls,
                specMinorShortfalls,
                graduationProjectShortfalls,
                electiveShortfalls,
            ] = await Promise.all([
                PgDegreeProgressAudit.findAll({
                    where: { class_year: batch },
                    attributes: [
                        'student_id', 'student_name', 'major', 'minor', 'class_year',
                        'pe_group_name', 'discipline_req_shortname',
                        'course_credits_earned', 'cumulative_gpa', 'my_term',
                        'program_credits_earned', 'grade', 'course_code',
                        'course_connection_id', 'course_title'
                    ],
                    raw: true,
                }),
                PgCgpaShortfall.findAll({ where: baseWhere, raw: true }),
                PgSportsShortfall.findAll({ where: baseWhere, raw: true }),
                PgCoreCourseShortfall.findAll({ where: periodWhere, raw: true }),
                isLiberalEdEligible
                    ? PgLiberalEducationShortfall.findAll({ where: periodWhere, raw: true })
                    : Promise.resolve([]),
                isValueAddedEligible
                    ? PgValueAddedShortfall.findAll({ where: periodWhere, raw: true })
                    : Promise.resolve([]),
                isCapstoneEligible
                    ? PgCapstoneCourseShortfall.findAll({ where: periodWhere, raw: true })
                    : Promise.resolve([]),
                isExperientialEligible
                    ? PgExperientialLearningShortfall.findAll({ where: periodWhere, raw: true })
                    : Promise.resolve([]),
                isSpecializationEligible
                    ? PgSpecializationMajorShortfall.findAll({ where: periodWhere, raw: true })
                    : Promise.resolve([]),
                isSpecializationEligible
                    ? PgSpecializationMinorShortfall.findAll({ where: periodWhere, raw: true })
                    : Promise.resolve([]),
                isGraduationProjectEligible
                    ? PgGraduationProjectShortfall.findAll({ where: periodWhere, raw: true })
                    : Promise.resolve([]),
                isElectiveEligible
                    ? PgElectiveCourseShortfall.findAll({ where: periodWhere, raw: true })
                    : Promise.resolve([]),
            ]);

            console.log(`[PG Export] DegreeAudit: ${degreeAuditData.length}, CGPA: ${cgpaShortfalls.length}, Sports: ${sportsShortfalls.length}, Core: ${coreShortfalls.length}`);

            // --- Build per-student aggregation ---
            const studentMap = {};

            degreeAuditData.forEach(record => {
                const sid = record.student_id;
                if (!studentMap[sid]) {
                    studentMap[sid] = {
                        batch: record.class_year,
                        student_id: sid,
                        student_name: record.student_name,
                        major: cleanStr(record.major) || 'Undeclared Major',
                        minor: cleanStr(record.minor) || 'Undeclared Minor',
                        core_credits: 0,
                        liberal_ed_credits: 0,
                        value_added_credits: 0,
                        capstone_credits: 0,
                        experiential_credits: 0,
                        elective_credits: 0,
                        graduation_project_credits: 0,
                        sports_passes: 0,
                        major_credits: 0,
                        minor_credits: 0,
                        cgpa: '',
                        total_credits: 0,
                        max_term: 0,
                        cgpa_map: {},
                        processed_courses: new Set(),
                    };
                }

                const s = studentMap[sid];
                const credits = parseFloat(record.course_credits_earned) || 0;
                const hasCredits = record.course_credits_earned !== null &&
                    record.course_credits_earned !== undefined &&
                    record.course_credits_earned !== '';

                const identity = [
                    record.my_term || '0',
                    normalize(record.course_code) || 'no_code',
                    normalize(record.course_title) || 'no_title',
                    record.course_connection_id || 'no_conn',
                ].join('|');

                const isDuplicate = s.processed_courses.has(identity);

                if (hasCredits && !isDuplicate) {
                    const gn = normalize(record.pe_group_name || '');

                    if (gn.includes('core course') || gn === 'core courses') s.core_credits += credits;
                    else if (gn.includes('liberal education')) s.liberal_ed_credits += credits;
                    else if (gn.includes('value added')) s.value_added_credits += credits;
                    else if (gn.includes('capstone')) s.capstone_credits += credits;
                    else if (gn.includes('experiential learning')) s.experiential_credits += credits;
                    else if (gn === 'elective courses' || gn.includes('elective')) s.elective_credits += credits;
                    else if (gn.includes('graduation project')) s.graduation_project_credits += credits;

                    const drType = normalize(record.discipline_req_shortname || '');
                    if (drType === 'mjco' || drType === 'mjel') s.major_credits += credits;
                    if (drType === 'mnco' || drType === 'mnel') s.minor_credits += credits;
                }

                // Sports passes: grade 'S'
                if (!isDuplicate && normalize(record.pe_group_name || '').includes('sport') && record.grade === 'S') {
                    s.sports_passes += 1;
                }

                s.processed_courses.add(identity);

                const termVal = parseInt(record.my_term);
                if (!isNaN(termVal)) {
                    if (termVal > s.max_term) s.max_term = termVal;
                    if (record.cumulative_gpa) s.cgpa_map[termVal] = record.cumulative_gpa;
                }

                const pCredits = parseFloat(record.program_credits_earned) || 0;
                if (pCredits > s.total_credits) s.total_credits = pCredits;
            });

            // Build lookup maps
            const cgpaMap = makeMap(ensureNum(cgpaShortfalls));
            const sportsMap = makeMap(ensureNum(sportsShortfalls));
            const coreMap = makeMultiMap(ensureNum(coreShortfalls));
            const liberalEdMap = makeMultiMap(ensureNum(liberalEdShortfalls));
            const valueAddedMap = makeMultiMap(ensureNum(valueAddedShortfalls));
            const capstoneMap = makeMultiMap(ensureNum(capstoneShortfalls));
            const experientialMap = makeMultiMap(ensureNum(experientialShortfalls));
            const specMajorMap = makeMap(ensureNum(specMajorShortfalls));
            const specMinorMap = makeMap(ensureNum(specMinorShortfalls));
            const graduationMap = makeMultiMap(ensureNum(graduationProjectShortfalls));
            const electiveMap = makeMultiMap(ensureNum(electiveShortfalls));

            // --- Build General Report ---
            const generalReportData = Object.values(studentMap).map(s => {
                // Finalize CGPA
                for (let t = s.max_term; t >= 1; t--) {
                    if (s.cgpa_map[t]) { s.cgpa = s.cgpa_map[t]; break; }
                }
                const studentIdNum = Number(s.student_id);
                if (!isNaN(studentIdNum)) s.student_id = studentIdNum;

                // Build shortfall comment rich text
                const parts = {};

                const addShortfall = (label, rows) => {
                    if (!rows || rows.length === 0) return;
                    const missing = rows.flatMap(r => {
                        const m = r.missing_courses;
                        if (!m) return [];
                        if (Array.isArray(m)) return m;
                        if (typeof m === 'string') return m.replace(/^\{|\}$/g, '').split(',').map(x => x.trim()).filter(Boolean);
                        return [];
                    });
                    const failed = rows.flatMap(r => {
                        const f = r.failed_courses;
                        if (!f) return [];
                        if (Array.isArray(f)) return f;
                        if (typeof f === 'string') return f.replace(/^\{|\}$/g, '').split(',').map(x => x.trim()).filter(Boolean);
                        return [];
                    });
                    if (missing.length > 0 || failed.length > 0) {
                        const sub = {};
                        if (missing.length > 0) sub['MISSING COURSES'] = missing;
                        if (failed.length > 0) sub['FAILED COURSES'] = failed;
                        parts[label] = sub;
                    }
                };

                addShortfall('CORE COURSES', coreMap[s.student_id]);
                if (isLiberalEdEligible) addShortfall('LIBERAL EDUCATION', liberalEdMap[s.student_id]);
                if (isValueAddedEligible) addShortfall('VALUE ADDED', valueAddedMap[s.student_id]);
                if (isCapstoneEligible) addShortfall('CAPSTONE COURSES', capstoneMap[s.student_id]);
                if (isExperientialEligible) addShortfall('EXPERIENTIAL LEARNING', experientialMap[s.student_id]);
                if (isElectiveEligible) addShortfall('ELECTIVE COURSES', electiveMap[s.student_id]);
                if (isGraduationProjectEligible) addShortfall('GRADUATION PROJECT', graduationMap[s.student_id]);

                if (isSpecializationEligible) {
                    const sm = specMajorMap[s.student_id];
                    if (sm) {
                        const sub = {};
                        if (sm.missing_courses?.length) sub['MISSING COURSES'] = Array.isArray(sm.missing_courses) ? sm.missing_courses : [sm.missing_courses];
                        if (sm.failed_courses?.length) sub['FAILED COURSES'] = Array.isArray(sm.failed_courses) ? sm.failed_courses : [sm.failed_courses];
                        if (Object.keys(sub).length > 0) parts['MAJOR SPECIALIZATION'] = sub;
                    }
                    const sn = specMinorMap[s.student_id];
                    if (sn) {
                        const sub = {};
                        if (sn.missing_courses?.length) sub['MISSING COURSES'] = Array.isArray(sn.missing_courses) ? sn.missing_courses : [sn.missing_courses];
                        if (sn.failed_courses?.length) sub['FAILED COURSES'] = Array.isArray(sn.failed_courses) ? sn.failed_courses : [sn.failed_courses];
                        if (Object.keys(sub).length > 0) parts['MINOR SPECIALIZATION'] = sub;
                    }
                }

                if (sportsMap[s.student_id]) {
                    const sp = sportsMap[s.student_id];
                    if (sp.shortfall_details) parts['SPORTS'] = sp.shortfall_details;
                }

                if (cgpaMap[s.student_id]) {
                    parts['CGPA'] = `cumulative_gpa: ${cgpaMap[s.student_id].cumulative_gpa}`;
                }

                // Render rich text for Excel
                if (Object.keys(parts).length > 0) {
                    const richText = [];
                    let isFirst = true;
                    for (const [section, content] of Object.entries(parts)) {
                        if (!isFirst) richText.push({ text: '\n\n' });
                        isFirst = false;
                        richText.push({ font: { bold: true }, text: `${section}\n` });
                        if (typeof content === 'string') {
                            richText.push({ text: `  • ${content}` });
                        } else if (typeof content === 'object') {
                            const subKeys = Object.keys(content);
                            subKeys.forEach((subKey, idx) => {
                                const subVal = Array.isArray(content[subKey]) ? content[subKey].join(', ') : content[subKey];
                                const cleanKey = subKey.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
                                richText.push({ text: `  • ${cleanKey}: ${subVal}${idx < subKeys.length - 1 ? '\n' : ''}` });
                            });
                        }
                    }
                    s.shortfall_comment = { richText };
                } else {
                    s.shortfall_comment = '';
                }

                return s;
            });

            console.log(`[PG Export] General Report Rows: ${generalReportData.length}`);

            // --- Build Excel ---
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'Academic Planning System';
            workbook.created = new Date();

            const addSheet = (name, data, columns) => {
                if (!data || data.length === 0) return;
                const sheet = workbook.addWorksheet(name);
                sheet.columns = columns;
                sheet.addRows(data);
                sheet.getRow(1).font = { bold: true };
                sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } };
                sheet.columns.forEach(col => {
                    col.width = (col.header.length < 20 ? 20 : col.header.length + 5);
                    col.alignment = { vertical: 'top', wrapText: true };
                });
                if (name === 'General Audit Report') {
                    sheet.getColumn(columns.length).width = 65;
                }
            };

            // Build general report columns based on batchType
            const generalColumns = [
                { header: 'Batch', key: 'batch' },
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Core Course Credits', key: 'core_credits' },
                ...(isLiberalEdEligible ? [{ header: 'Liberal Education Credits', key: 'liberal_ed_credits' }] : []),
                ...(isValueAddedEligible ? [{ header: 'Value Added Credits', key: 'value_added_credits' }] : []),
                ...(isCapstoneEligible ? [{ header: 'Capstone Credits', key: 'capstone_credits' }] : []),
                ...(isExperientialEligible ? [{ header: 'Experiential Learning Credits', key: 'experiential_credits' }] : []),
                ...(isElectiveEligible ? [{ header: 'Elective Credits', key: 'elective_credits' }] : []),
                ...(isGraduationProjectEligible ? [{ header: 'Graduation Project Credits', key: 'graduation_project_credits' }] : []),
                { header: 'Sports Passes', key: 'sports_passes' },
                ...(isSpecializationEligible ? [
                    { header: 'Major', key: 'major' },
                    { header: 'Major Credits', key: 'major_credits' },
                    { header: 'Minor', key: 'minor' },
                    { header: 'Minor Credits', key: 'minor_credits' },
                ] : []),
                { header: 'CGPA', key: 'cgpa' },
                { header: 'Total Credits Earned', key: 'total_credits' },
                { header: 'Shortfall Comment', key: 'shortfall_comment' },
            ];

            addSheet('General Audit Report', generalReportData, generalColumns);

            // Individual shortfall sheets
            addSheet('CGPA Shortfalls', ensureNum(cgpaShortfalls), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Batch', key: 'batch' },
                { header: 'Academic Year', key: 'academic_year' },
                { header: 'Period', key: 'period' },
                { header: 'Cumulative GPA', key: 'cumulative_gpa' },
            ]);

            addSheet('Sports Shortfalls', ensureNum(sportsShortfalls), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Batch', key: 'batch' },
                { header: 'Academic Year', key: 'academic_year' },
                { header: 'Period', key: 'period' },
                { header: 'Count Passed', key: 'count_passed' },
                { header: 'Shortfall Details', key: 'shortfall_details' },
            ]);

            addSheet('Core Course Shortfalls', ensureNum(coreShortfalls).map(d => ({
                ...d,
                missing: formatArray(d.missing_courses),
                failed: formatArray(d.failed_courses),
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Major', key: 'major' },
                { header: 'Period', key: 'period' },
                { header: 'Missing Courses', key: 'missing' },
                { header: 'Failed Courses', key: 'failed' },
            ]);

            if (isLiberalEdEligible) {
                addSheet('Liberal Ed Shortfalls', ensureNum(liberalEdShortfalls).map(d => ({
                    ...d, missing: formatArray(d.missing_courses), failed: formatArray(d.failed_courses),
                })), [
                    { header: 'Student ID', key: 'student_id' },
                    { header: 'Student Name', key: 'student_name' },
                    { header: 'Period', key: 'period' },
                    { header: 'Missing Courses', key: 'missing' },
                    { header: 'Failed Courses', key: 'failed' },
                ]);
            }

            if (isValueAddedEligible) {
                addSheet('Value Added Shortfalls', ensureNum(valueAddedShortfalls).map(d => ({
                    ...d, missing: formatArray(d.missing_courses), failed: formatArray(d.failed_courses),
                })), [
                    { header: 'Student ID', key: 'student_id' },
                    { header: 'Student Name', key: 'student_name' },
                    { header: 'Period', key: 'period' },
                    { header: 'Missing Courses', key: 'missing' },
                    { header: 'Failed Courses', key: 'failed' },
                ]);
            }

            if (isCapstoneEligible) {
                addSheet('Capstone Shortfalls', ensureNum(capstoneShortfalls).map(d => ({
                    ...d, missing: formatArray(d.missing_courses), failed: formatArray(d.failed_courses),
                })), [
                    { header: 'Student ID', key: 'student_id' },
                    { header: 'Student Name', key: 'student_name' },
                    { header: 'Period', key: 'period' },
                    { header: 'Missing Courses', key: 'missing' },
                    { header: 'Failed Courses', key: 'failed' },
                ]);
            }

            if (isExperientialEligible) {
                addSheet('Experiential Learning', ensureNum(experientialShortfalls).map(d => ({
                    ...d, missing: formatArray(d.missing_courses), failed: formatArray(d.failed_courses),
                })), [
                    { header: 'Student ID', key: 'student_id' },
                    { header: 'Student Name', key: 'student_name' },
                    { header: 'Period', key: 'period' },
                    { header: 'Missing Courses', key: 'missing' },
                    { header: 'Failed Courses', key: 'failed' },
                ]);
            }

            if (isElectiveEligible) {
                addSheet('Elective Shortfalls', ensureNum(electiveShortfalls).map(d => ({
                    ...d, missing: formatArray(d.missing_courses), failed: formatArray(d.failed_courses),
                })), [
                    { header: 'Student ID', key: 'student_id' },
                    { header: 'Student Name', key: 'student_name' },
                    { header: 'Period', key: 'period' },
                    { header: 'Missing Courses', key: 'missing' },
                    { header: 'Failed Courses', key: 'failed' },
                ]);
            }

            if (isSpecializationEligible) {
                addSheet('Spec Major Shortfalls', ensureNum(specMajorShortfalls).map(d => ({
                    ...d, missing: formatArray(d.missing_courses), failed: formatArray(d.failed_courses),
                })), [
                    { header: 'Student ID', key: 'student_id' },
                    { header: 'Student Name', key: 'student_name' },
                    { header: 'Major', key: 'major' },
                    { header: 'Period', key: 'period' },
                    { header: 'Missing Courses', key: 'missing' },
                    { header: 'Failed Courses', key: 'failed' },
                ]);

                addSheet('Spec Minor Shortfalls', ensureNum(specMinorShortfalls).map(d => ({
                    ...d, missing: formatArray(d.missing_courses), failed: formatArray(d.failed_courses),
                })), [
                    { header: 'Student ID', key: 'student_id' },
                    { header: 'Student Name', key: 'student_name' },
                    { header: 'Minor', key: 'minor' },
                    { header: 'Period', key: 'period' },
                    { header: 'Missing Courses', key: 'missing' },
                    { header: 'Failed Courses', key: 'failed' },
                ]);
            }

            if (isGraduationProjectEligible) {
                addSheet('Graduation Project', ensureNum(graduationProjectShortfalls).map(d => ({
                    ...d, missing: formatArray(d.missing_courses), failed: formatArray(d.failed_courses),
                })), [
                    { header: 'Student ID', key: 'student_id' },
                    { header: 'Student Name', key: 'student_name' },
                    { header: 'Period', key: 'period' },
                    { header: 'Missing Courses', key: 'missing' },
                    { header: 'Failed Courses', key: 'failed' },
                ]);
            }

            if (workbook.worksheets.length === 0) {
                return res.status(404).json({ message: 'No audited data found to export for the selected criteria' });
            }

            const fileName = `${batch}-${normalizedYear}${period ? '-' + period : ''}-PG-Audit.xlsx`;
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

            await workbook.xlsx.write(res);
            res.end();

        } catch (error) {
            console.error('[PG Export Error]:', error);
            res.status(500).json({ message: 'Internal Server Error', error: error.message });
        }
    },
};

module.exports = pgExportController;
