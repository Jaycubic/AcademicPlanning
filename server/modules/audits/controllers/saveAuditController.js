// server/controllers/saveAuditController.js
const { Op } = require('sequelize');
const sequelize = require('../../../config/connection');
const AuditSnapshot = require('../../../models/AuditSnapshot');
const PermanentAuditData = require('../../../models/PermanentAuditData');
const StudentData = require('../../../models/StudentData');

// Import all shortfall models
const FoundationCoreShortfall = require('../../../models/FoundationCoreShortfall');
const ExperientialLearningShortfall = require('../../../models/ExperientialLearningShortfall');
const CgpaShortfall = require('../../../models/CgpaShortfall');
const SpecializationMajorShortfall = require('../../../models/SpecializationMajorShortfall');
const SpecializationMinorShortfall = require('../../../models/SpecializationMinorShortfall');
const SportsShortfall = require('../../../models/SportsShortfall');
const UokFinePerformingArts = require('../../../models/UokFinePerformingArts');
const UokHumanities = require('../../../models/UokHumanities');
const UokPhysicalNaturalSciences = require('../../../models/UokPhysicalNaturalSciences');
const UokGlobalStudies = require('../../../models/UokGlobalStudies');
const UokSocialSciences = require('../../../models/UokSocialSciences');

const saveAuditController = {
  async saveSnapshot(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const { name, description, batch, academicYear, period, createdBy } = req.body;

      if (!name || !batch || !academicYear) {
        return res.status(400).json({ message: 'Name, Batch, and Academic Year are required.' });
      }

      // 1. Create the Snapshot record
      const snapshot = await AuditSnapshot.create({
        name,
        description,
        batch,
        academic_year: academicYear,
        period: period || 'Global',
        created_by: createdBy
      }, { transaction });

      // 2. Fetch all shortfall data in parallel for the given filters
      const where = { batch, academic_year: academicYear };
      const periodWhere = { ...where, period: period || { [Op.not]: null } };
      const semWhere = { ...where, semester: period || { [Op.not]: null } };

      const [
        foundation,
        experiential,
        cgpa,
        specMajor,
        specMinor,
        sports,
        uokFine,
        uokHuman,
        uokPhys,
        uokGlobal,
        uokSocial
      ] = await Promise.all([
        FoundationCoreShortfall.findAll({ where: periodWhere, raw: true }),
        ExperientialLearningShortfall.findAll({ where, raw: true }), // Experiential often doesn't have period?
        CgpaShortfall.findAll({ where: periodWhere, raw: true }),
        SpecializationMajorShortfall.findAll({ where: semWhere, raw: true }),
        SpecializationMinorShortfall.findAll({ where: semWhere, raw: true }),
        SportsShortfall.findAll({ where: periodWhere, raw: true }),
        UokFinePerformingArts.findAll({ where, raw: true }),
        UokHumanities.findAll({ where, raw: true }),
        UokPhysicalNaturalSciences.findAll({ where, raw: true }),
        UokGlobalStudies.findAll({ where, raw: true }),
        UokSocialSciences.findAll({ where, raw: true })
      ]);

      // 3. Aggregate data per student
      const studentMap = {};

      const getStudent = (id, name, batch) => {
        if (!studentMap[id]) {
          studentMap[id] = {
            snapshot_id: snapshot.id,
            student_id: id,
            student_name: name,
            batch: batch,
            foundation_core_shortfall: null,
            experiential_learning_shortfall: null,
            cumulative_gpa: null,
            specialization_major_shortfall: null,
            specialization_minor_shortfall: null,
            sports_shortfall: null,
            uok_shortfall_combined_detail: {}
          };
        }
        return studentMap[id];
      };

      // Populate categories
      foundation.forEach(f => {
        const s = getStudent(f.student_id, f.student_name, f.batch);
        s.foundation_core_shortfall = { missing: f.missing_courses, failed: f.failed_courses };
      });

      experiential.forEach(e => {
        const s = getStudent(e.student_id, e.student_name, e.batch);
        s.experiential_learning_shortfall = { missing: e.missing_programs, failed: e.failed_programs };
      });

      cgpa.forEach(c => {
        const s = getStudent(c.student_id, c.student_name, c.batch);
        s.cumulative_gpa = c.cumulative_gpa;
      });

      specMajor.forEach(m => {
        const s = getStudent(m.student_id, m.student_name, m.batch);
        s.specialization_major_shortfall = { missing: m.missing_courses, failed: m.failed_courses };
      });

      specMinor.forEach(m => {
        const s = getStudent(m.student_id, m.student_name, m.batch);
        s.specialization_minor_shortfall = { missing: m.missing_courses, failed: m.failed_courses };
      });

      sports.forEach(sp => {
        const s = getStudent(sp.student_id, sp.student_name, sp.batch);
        s.sports_shortfall = sp.shortfall_details;
      });

      // UoK combined
      const addUok = (list, category) => {
        list.forEach(u => {
          const s = getStudent(u.student_id, u.student_name, u.batch);
          s.uok_shortfall_combined_detail[category] = u.shortfall_detail || (u.count_met < 2 ? 'Shortfall' : null);
        });
      };
      addUok(uokFine, 'Fine & Performing Arts');
      addUok(uokHuman, 'Humanities');
      addUok(uokPhys, 'Physical & Natural Sciences');
      addUok(uokGlobal, 'Global Studies');
      addUok(uokSocial, 'Social Sciences');

      // 4. Enrich with student email addresses from StudentData.
      //    IMPORTANT: Do NOT use raw:true here — Sequelize returns DB column names
      //    with spaces (e.g. "Email ID") in raw mode, making JS property access
      //    (sd.EmailID) undefined. Without raw:true the model alias is used.
      //
      //    We also fetch ALL students for the batch (not just shortfall students)
      //    so that every student gets an email row in permanent_audit_data.
      try {
        const allBatchStudents = await StudentData.findAll({
          where: { Batch: batch },
          attributes: ['StudentCvueNo', 'EmailID', 'FatherEmailID', 'MotherEmailID'],
          // raw: false intentionally — aliases (EmailID, FatherEmailID, MotherEmailID) work correctly
        });

        allBatchStudents.forEach(sd => {
          const cvueNo = sd.StudentCvueNo;
          if (!cvueNo) return;
          const sid = String(cvueNo);

          // Ensure every student has a slot in studentMap (even with no shortfalls)
          if (!studentMap[sid]) {
            studentMap[sid] = {
              snapshot_id: snapshot.id,
              student_id: sid,
              student_name: sd.StudentName || sid,
              batch,
              foundation_core_shortfall: null,
              experiential_learning_shortfall: null,
              cumulative_gpa: null,
              specialization_major_shortfall: null,
              specialization_minor_shortfall: null,
              sports_shortfall: null,
              uok_shortfall_combined_detail: {}
            };
          }

          // Sequelize model alias (no raw:true) → sd.EmailID is the correct JS key
          studentMap[sid].student_email = sd.EmailID     || null;
          studentMap[sid].father_email  = sd.FatherEmailID || null;
          studentMap[sid].mother_email  = sd.MotherEmailID || null;
        });
      } catch (emailErr) {
        // Non-fatal: emails missing but snapshot still saves
        console.warn('[SaveAudit] Email lookup failed (non-fatal):', emailErr.message);
      }

      // 5. Transform Map to Array for Bulk Create
      const dataToInsert = Object.values(studentMap);

      if (dataToInsert.length > 0) {
        await PermanentAuditData.bulkCreate(dataToInsert, { transaction });
      }

      await transaction.commit();
      res.json({ message: 'Audit snapshot saved successfully.', snapshotId: snapshot.id, recordCount: dataToInsert.length });
    } catch (error) {
      if (transaction) await transaction.rollback();
      console.error('Error saving audit snapshot:', error);
      res.status(500).json({ message: 'Error saving snapshot', error: error.message });
    }
  },

  async getAllSnapshots(req, res) {
    try {
      const snapshots = await AuditSnapshot.findAll({
        order: [['created_at', 'DESC']]
      });
      res.json(snapshots);
    } catch (error) {
      res.status(500).json({ message: 'Error fetching snapshots', error: error.message });
    }
  }
};

module.exports = saveAuditController;
