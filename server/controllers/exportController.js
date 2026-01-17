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

const ExcelJS = require('exceljs');
const { Op } = require('sequelize');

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
                uokSocial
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
                UokSocialSciences.findAll({ where, raw: true })
            ]);

            console.log(`[Export Audit] Data Counts - CGPA: ${cgpa.length}, Sports: ${sports.length}, SpecMajor: ${specMajor.length}, SpecMinor: ${specMinor.length}, Exp: ${exp.length}, Found: ${found.length}`);
            console.log(`[Export Audit] UoK Counts - Fine: ${uokFine.length}, Global: ${uokGlobal.length}, Human: ${uokHuman.length}, Phys: ${uokPhys.length}, Social: ${uokSocial.length}`);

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
            };

            // UoK Sheets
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
