// server/controllers/studentMasterController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const StudentMaster = require('../models/StudentMaster');
const redis = require('redis');
const cacheStudentMaster = require('../service/cacheStudentMaster'); // Import to trigger refresh on writes
require('dotenv').config();
const { importStudentMasterData } = require('./importStudentMasterController');
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();
const studentMasterController = {
  async getAllStudentMaster(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';
      // Build filters
      const filters = {};
      // Global search across all text columns
      if (search) {
        filters[Op.or] = [
          { salutation: { [Op.iLike]: `%${search}%` } },
          { first_name: { [Op.iLike]: `%${search}%` } },
          { last_name: { [Op.iLike]: `%${search}%` } },
          { contact_id: { [Op.iLike]: `%${search}%` } },
          { email: { [Op.iLike]: `%${search}%` } },
          { mobile_number: { [Op.iLike]: `%${search}%` } },
          { cvue_studentno: { [Op.iLike]: `%${search}%` } },
          { program_version: { [Op.iLike]: `%${search}%` } },
          { residency_category: { [Op.iLike]: `%${search}%` } },
          { contact_city: { [Op.iLike]: `%${search}%` } },
          { religion: { [Op.iLike]: `%${search}%` } },
          { nationality: { [Op.iLike]: `%${search}%` } },
          { withdrawn_reason: { [Op.iLike]: `%${search}%` } },
          { withdrawn_comment: { [Op.iLike]: `%${search}%` } },
          { gender: { [Op.iLike]: `%${search}%` } },
          { contact_state: { [Op.iLike]: `%${search}%` } },
          { residence_state: { [Op.iLike]: `%${search}%` } },
          { student_batch: { [Op.iLike]: `%${search}%` } },
        ];
      }
      // Column filters (exact matches) - efficient use of indexes via Op.in
      const columns = ['salutation', 'first_name', 'last_name', 'contact_id', 'email', 'mobile_number', 'cvue_studentno', 'program_version', 'residency_category', 'contact_city', 'religion', 'nationality', 'withdrawn_reason', 'withdrawn_comment', 'gender', 'contact_state', 'residence_state', 'student_batch'];
      for (const column of columns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',');
          const nonEmpty = vals.filter(v => v !== '');
          const hasBlank = vals.includes('');
          const colFilter = [];
          if (nonEmpty.length > 0) {
            colFilter.push({ [Op.in]: nonEmpty });
          }
          if (hasBlank) {
            colFilter.push({ [Op.is]: null });
          }
          if (colFilter.length > 0) {
            filters[column] = { [Op.or]: colFilter };
          }
        }
      }
      // Boolean filters
      if (req.query.international_student !== undefined) {
        filters.international_student = req.query.international_student === 'true';
      }
      if (req.query.withdrawn !== undefined) {
        filters.withdrawn = req.query.withdrawn === 'true';
      }
      // Order - leverage indexes
      const order = [[sortField, sortDir]];
      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB directly (efficient with indexes)
        const { count, rows } = await StudentMaster.findAndCountAll({
          where: filters,
          limit,
          offset,
          order,
        });
        res.json({
          data: rows,
          total: count,
          page,
          pages: Math.ceil(count / limit),
        });
      } else {
        // No filters: Try Redis first
        const cachedTotal = await redisClient.get('totalStudentMasterCount');
        const cachedPageData = await redisClient.get(`studentMaster:page:${page}`);
        if (cachedTotal && cachedPageData) {
          const total = JSON.parse(cachedTotal).total;
          const data = JSON.parse(cachedPageData);
          res.json({
            data,
            total,
            page,
            pages: Math.ceil(total / limit),
          });
        } else {
          // Fallback to DB if cache miss
          const { count, rows } = await StudentMaster.findAndCountAll({
            limit,
            offset,
            order,
          });
          res.json({
            data: rows,
            total: count,
            page,
            pages: Math.ceil(count / limit),
          });
          // Trigger cache refresh in background
          cacheStudentMaster();
        }
      }
    } catch (error) {
      console.error('Error fetching student master:', error);
      res.status(500).json({ message: 'Error fetching student master', error: error.message });
    }
  },
  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['salutation', 'first_name', 'last_name', 'contact_id', 'email', 'mobile_number', 'cvue_studentno', 'program_version', 'residency_category', 'contact_city', 'religion', 'nationality', 'withdrawn_reason', 'withdrawn_comment', 'gender', 'contact_state', 'residence_state', 'student_batch'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }
      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }
      const values = await StudentMaster.findAll({
        attributes: [[fn('DISTINCT', col(column)), column]],
        where,
        order: [[column, 'ASC']],
        raw: true,
      });
      const unique = values.map(v => v[column]).filter(val => val !== '');
      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },
  async createStudentMaster(req, res) {
    try {
      const { salutation, first_name, last_name, contact_id, email, mobile_number, cvue_studentno, program_version, residency_category, contact_city, religion, international_student, nationality, withdraw_req_date, withdrawn_reason, withdrawn_comment, withdrawn, gender, contact_state, residence_state, student_batch } = req.body;
      if (!first_name || !last_name || !email || !cvue_studentno || !student_batch) {
        return res.status(400).json({ message: 'Missing required fields' });
      }
      const newStudentMaster = await StudentMaster.create({
        salutation,
        first_name,
        last_name,
        contact_id,
        email,
        mobile_number,
        cvue_studentno,
        program_version,
        residency_category,
        contact_city,
        religion,
        international_student: international_student || false,
        nationality,
        withdraw_req_date,
        withdrawn_reason,
        withdrawn_comment,
        withdrawn: withdrawn || false,
        gender,
        contact_state,
        residence_state,
        student_batch,
      });
      // Refresh cache after write
      cacheStudentMaster();
      res.status(201).json({ message: 'Student master created successfully', studentMaster: newStudentMaster });
    } catch (error) {
      console.error('Error creating student master:', error);
      res.status(500).json({ message: 'Error creating student master', error: error.message });
    }
  },
  async getStudentMasterById(req, res) {
    try {
      const { id } = req.params;
      const studentMaster = await StudentMaster.findByPk(id);
      if (!studentMaster) {
        return res.status(404).json({ message: 'Student master not found' });
      }
      res.json(studentMaster);
    } catch (error) {
      console.error('Error fetching student master:', error);
      res.status(500).json({ message: 'Error fetching student master', error: error.message });
    }
  },
  async updateStudentMaster(req, res) {
    try {
      const { id } = req.params;
      const { salutation, first_name, last_name, contact_id, email, mobile_number, cvue_studentno, program_version, residency_category, contact_city, religion, international_student, nationality, withdraw_req_date, withdrawn_reason, withdrawn_comment, withdrawn, gender, contact_state, residence_state, student_batch } = req.body;
      const studentMaster = await StudentMaster.findByPk(id);
      if (!studentMaster) {
        return res.status(404).json({ message: 'Student master not found' });
      }
      const updateData = {};
      if (salutation !== undefined) updateData.salutation = salutation;
      if (first_name !== undefined) updateData.first_name = first_name;
      if (last_name !== undefined) updateData.last_name = last_name;
      if (contact_id !== undefined) updateData.contact_id = contact_id;
      if (email !== undefined) updateData.email = email;
      if (mobile_number !== undefined) updateData.mobile_number = mobile_number;
      if (cvue_studentno !== undefined) updateData.cvue_studentno = cvue_studentno;
      if (program_version !== undefined) updateData.program_version = program_version;
      if (residency_category !== undefined) updateData.residency_category = residency_category;
      if (contact_city !== undefined) updateData.contact_city = contact_city;
      if (religion !== undefined) updateData.religion = religion;
      if (international_student !== undefined) updateData.international_student = international_student;
      if (nationality !== undefined) updateData.nationality = nationality;
      if (withdraw_req_date !== undefined) updateData.withdraw_req_date = withdraw_req_date;
      if (withdrawn_reason !== undefined) updateData.withdrawn_reason = withdrawn_reason;
      if (withdrawn_comment !== undefined) updateData.withdrawn_comment = withdrawn_comment;
      if (withdrawn !== undefined) updateData.withdrawn = withdrawn;
      if (gender !== undefined) updateData.gender = gender;
      if (contact_state !== undefined) updateData.contact_state = contact_state;
      if (residence_state !== undefined) updateData.residence_state = residence_state;
      if (student_batch !== undefined) updateData.student_batch = student_batch;
      await studentMaster.update(updateData);
      // Refresh cache after write
      cacheStudentMaster();
      res.json({ message: 'Student master updated successfully', studentMaster });
    } catch (error) {
      console.error('Error updating student master:', error);
      res.status(500).json({ message: 'Error updating student master', error: error.message });
    }
  },
  async deleteStudentMaster(req, res) {
    try {
      const { id } = req.params;
      const studentMaster = await StudentMaster.findByPk(id);
      if (!studentMaster) {
        return res.status(404).json({ message: 'Student master not found' });
      }
      await studentMaster.destroy();
      // Refresh cache after write
      cacheStudentMaster();
      res.json({ message: 'Student master deleted successfully' });
    } catch (error) {
      console.error('Error deleting student master:', error);
      res.status(500).json({ message: 'Error deleting student master', error: error.message });
    }
  },
  async importFromSheet(req, res) {
    try {
      const response = await importStudentMasterData();
      if (response.success) {
        cacheStudentMaster();
        res.json({ message: response.message });
      } else {
        res.status(400).json({ message: response.message });
      }
    } catch (error) {
      console.error('Error importing from sheet:', error);
      res.status(500).json({ message: 'Error importing from sheet', error: error.message });
    }
  },
};
module.exports = studentMasterController;