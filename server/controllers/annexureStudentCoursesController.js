// server/controllers/annexureStudentCoursesController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');
const Annexure = require('../models/Annexure');
const AnnexureStudentCourses = require('../models/AnnexureStudentCourses');
const Queue = require('bull');

// Bull queue for population job (efficient background processing for massive records)
const populateQueue = new Queue('populate annexurestudentcourses', {
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: process.env.REDIS_PORT || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
  },
});

// Worker for processing the population job
populateQueue.process('populate', async (job) => {
  console.log(`Starting population job ${job.id}`);
  try {
    console.log(`Job ${job.id}: Truncating table app.annexurestudentcourses...`);
    await sequelize.query('TRUNCATE TABLE app.annexurestudentcourses RESTART IDENTITY CASCADE;');
    console.log(`Job ${job.id}: Table truncated successfully.`);

    console.log(`Job ${job.id}: Starting bulk insert with UNION ALL query...`);
    await sequelize.query(`
      INSERT INTO app.annexurestudentcourses 
        (student_id, student_name, batch, academic_year, semester, course_code, course_title, credits, year, attribute, department, area)
      SELECT 
        s.student_id, s.student_name, s.batch, a.academic_year, a.semester, a.course_code, a.course_title, a.credits, a.year, a.attribute, a.department, a.area
      FROM app.studentsmajorminor s
      JOIN app.annexure a ON TRIM(UPPER(a.area)) = TRIM(UPPER(s.major)) AND a.batch = s.batch
      WHERE s.major IS NOT NULL AND TRIM(s.major) != ''
      
      UNION ALL
      
      SELECT 
        s.student_id, s.student_name, s.batch, a.academic_year, a.semester, a.course_code, a.course_title, a.credits, a.year, a.attribute, a.department, a.area
      FROM app.studentsmajorminor s
      JOIN app.annexure a ON TRIM(UPPER(a.area)) = TRIM(UPPER(s.secondary_major)) AND a.batch = s.batch
      WHERE s.secondary_major IS NOT NULL AND TRIM(s.secondary_major) != ''
      
      UNION ALL
      
      SELECT 
        s.student_id, s.student_name, s.batch, a.academic_year, a.semester, a.course_code, a.course_title, a.credits, a.year, a.attribute, a.department, a.area
      FROM app.studentsmajorminor s
      JOIN app.annexure a ON TRIM(UPPER(a.area)) = TRIM(UPPER(s.minor)) AND a.batch = s.batch
      WHERE s.minor IS NOT NULL AND TRIM(s.minor) != ''
    `);
    console.log(`Job ${job.id}: Bulk insert completed successfully.`);
    console.log(`Job ${job.id}: Population job completed successfully`);
    return { status: 'success', message: 'Table populated with student courses' };
  } catch (error) {
    console.error(`Job ${job.id}: Population job failed with detailed error:`, {
      message: error.message,
      stack: error.stack,
      code: error.code,
      sql: error.sql || 'N/A',
      originalError: error.original || 'N/A',
    });
    throw error; // Bull will handle retry/failure
  }
});

// Handle job completion events (optional: emit to frontend via WebSocket if needed)
populateQueue.on('completed', (job, result) => {
  console.log(`Job ${job.id} completed successfully with result:`, result);
  // Could publish to Redis pub/sub for real-time update if frontend subscribes
});

populateQueue.on('failed', (job, err) => {
  console.error(`Job ${job ? job.id : 'unknown'} failed:`, {
    error: err.message,
    stack: err.stack,
    failedReason: job ? job.failedReason : 'N/A',
  });
});

populateQueue.on('error', (err) => {
  console.error('Queue error:', err);
});

const annexureStudentCoursesController = {
  // Trigger population job (user clicks button -> this endpoint)
  async populate(req, res) {
    try {
      console.log('Queuing new population job...');
      const job = await populateQueue.add('populate', {}, { removeOnComplete: 1, removeOnFail: 3 });
      console.log(`Population job queued successfully with ID: ${job.id}`);
      res.json({ 
        message: 'Population job queued successfully', 
        jobId: job.id 
      });
    } catch (error) {
      console.error('Error queuing population job with details:', {
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error queuing population job', error: error.message });
    }
  },

  // Get job status (poll from frontend)
  async getJobStatus(req, res) {
    try {
      const { jobId } = req.params;
      console.log(`Fetching status for job ${jobId}...`);
      const job = await populateQueue.getJob(jobId);
      if (!job) {
        console.log(`Job ${jobId} not found.`);
        return res.status(404).json({ message: 'Job not found' });
      }
      const status = job.failedReason ? 'failed' : (job.returnvalue ? 'completed' : (job.processing ? 'processing' : 'waiting'));
      console.log(`Job ${jobId} status: ${status}`);
      res.json({
        id: job.id,
        status,
        progress: job.progress(),
        result: job.returnvalue,
        failedReason: job.failedReason,
      });
    } catch (error) {
      console.error('Error getting job status with details:', {
        jobId: req.params.jobId,
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error getting job status', error: error.message });
    }
  },

  async getAllAnnexureStudentCourses(req, res) {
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
          { student_id: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { batch: { [Op.iLike]: `%${search}%` } },
          { academic_year: { [Op.iLike]: `%${search}%` } },
          { semester: { [Op.iLike]: `%${search}%` } },
          { course_code: { [Op.iLike]: `%${search}%` } },
          { course_title: { [Op.iLike]: `%${search}%` } },
          { credits: { [Op.iLike]: `%${search}%` } },
          { year: { [Op.iLike]: `%${search}%` } },
          { attribute: { [Op.iLike]: `%${search}%` } },
          { department: { [Op.iLike]: `%${search}%` } },
          { area: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Column filters (exact matches or comma-separated)
      const columns = ['student_id', 'student_name', 'batch', 'academic_year', 'semester', 'course_code', 'course_title', 'credits', 'year', 'attribute', 'department', 'area'];
      for (const column of columns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',');
          const nonEmpty = vals.filter(v => v.trim() !== '');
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

      // Order
      const order = [[sortField, sortDir]];

      const { count, rows } = await AnnexureStudentCourses.findAndCountAll({
        where: Object.keys(filters).length > 0 ? filters : undefined,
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
    } catch (error) {
      console.error('Error fetching annexure student courses with details:', {
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error fetching annexure student courses', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['student_id', 'student_name', 'batch', 'academic_year', 'semester', 'course_code', 'course_title', 'credits', 'year', 'attribute', 'department', 'area'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      const where = { [column]: { [Op.not]: null } };
      if (search) {
        where[column][Op.iLike] = `%${search}%`;
      }

      const values = await AnnexureStudentCourses.findAll({
        attributes: [[fn('DISTINCT', col(column)), column]],
        where,
        order: [[column, 'ASC']],
        raw: true,
      });

      const unique = values.map(v => v[column]).filter(val => val !== '' && val !== null);

      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique values with details:', {
        column: req.query.column,
        search: req.query.search,
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async createAnnexureStudentCourse(req, res) {
    try {
      const { student_id, student_name, batch, academic_year, semester, course_code, course_title, credits, year, attribute, department, area } = req.body;
      if (!student_id || !student_name || !batch || !academic_year || !semester || !course_code || !course_title || !credits || !department || !area) {
        return res.status(400).json({ message: 'Missing required fields' });
      }

      const newRecord = await AnnexureStudentCourses.create({
        student_id,
        student_name,
        batch,
        academic_year,
        semester,
        course_code,
        course_title,
        credits,
        year,
        attribute,
        department,
        area,
      });

      res.status(201).json({ message: 'Annexure student course created successfully', record: newRecord });
    } catch (error) {
      console.error('Error creating annexure student course with details:', {
        body: req.body,
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error creating annexure student course', error: error.message });
    }
  },

  async getAnnexureStudentCourseById(req, res) {
    try {
      const { id } = req.params;
      const record = await AnnexureStudentCourses.findByPk(id);
      if (!record) {
        return res.status(404).json({ message: 'Record not found' });
      }
      res.json(record);
    } catch (error) {
      console.error('Error fetching annexure student course with details:', {
        id: req.params.id,
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error fetching annexure student course', error: error.message });
    }
  },

  async updateAnnexureStudentCourse(req, res) {
    try {
      const { id } = req.params;
      const updateData = req.body;

      const record = await AnnexureStudentCourses.findByPk(id);
      if (!record) {
        return res.status(404).json({ message: 'Record not found' });
      }

      // Validate required fields if provided
      const { student_id, student_name, batch, academic_year, semester, course_code, course_title, credits, department, area } = updateData;
      if ((student_id === undefined || student_id === null) || 
          (student_name === undefined || student_name === null) || 
          (batch === undefined || batch === null) || 
          (academic_year === undefined || academic_year === null) || 
          (semester === undefined || semester === null) || 
          (course_code === undefined || course_code === null) || 
          (course_title === undefined || course_title === null) || 
          (credits === undefined || credits === null) || 
          (department === undefined || department === null) || 
          (area === undefined || area === null)) {
        return res.status(400).json({ message: 'Missing required fields in update' });
      }

      await record.update(updateData);

      res.json({ message: 'Annexure student course updated successfully', record });
    } catch (error) {
      console.error('Error updating annexure student course with details:', {
        id: req.params.id,
        updateData: req.body,
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error updating annexure student course', error: error.message });
    }
  },

  async deleteAnnexureStudentCourse(req, res) {
    try {
      const { id } = req.params;
      const record = await AnnexureStudentCourses.findByPk(id);
      if (!record) {
        return res.status(404).json({ message: 'Record not found' });
      }
      await record.destroy();
      res.json({ message: 'Annexure student course deleted successfully' });
    } catch (error) {
      console.error('Error deleting annexure student course with details:', {
        id: req.params.id,
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error deleting annexure student course', error: error.message });
    }
  },
};

module.exports = annexureStudentCoursesController;