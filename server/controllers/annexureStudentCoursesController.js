// server/controllers/annexureStudentCoursesController.js
const { Op, fn, col, QueryTypes } = require('sequelize');
const sequelize = require('../config/connection');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');
const Annexure = require('../models/Annexure');
const AnnexureStudentCourses = require('../models/AnnexureStudentCourses');
const Criteria = require('../models/Criteria');
const Queue = require('bull');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

// Import the cache function
const cacheAnnexureStudentCoursesModule = require('../service/cacheAnnexureStudentCourses');
const cacheAnnexureStudentCourses = cacheAnnexureStudentCoursesModule.cacheAnnexureStudentCourses;

// Function to clear cache
async function clearCache() {
  try {
    await redisClient.flushAll(); // Clear all keys, or be more specific if needed
    console.log('Redis cache cleared.');
  } catch (error) {
    console.error('Error clearing cache:', error);
  }
}

// Function to refill criteria table if empty or update with new academic years
async function refillCriteriaTable() {
  try {
    // Check if table is empty
    const count = await Criteria.count();
    if (count === 0) {
      console.log('Criteria table is empty, refilling with unique academic years from annexure.');
      const values = await Annexure.findAll({
        attributes: [[fn('DISTINCT', col('academic_year')), 'academic_year']],
        where: {
          academic_year: {
            [Op.not]: null,
            [Op.ne]: '',
          },
        },
        raw: true,
      });

      const uniqueYears = values
        .map(v => v.academic_year)
        .filter(val => val !== '' && val !== null)
        .sort();

      // Bulk insert with enabled = false
      const inserts = uniqueYears.map(year => ({ academic_year: year, enabled: false }));
      await Criteria.bulkCreate(inserts, { ignoreDuplicates: true });
      console.log(`Refilled criteria table with ${uniqueYears.length} academic years.`);
    } else {
      // Update with any new academic years from annexure
      const annexureValues = await Annexure.findAll({
        attributes: [[fn('DISTINCT', col('academic_year')), 'academic_year']],
        where: {
          academic_year: {
            [Op.not]: null,
            [Op.ne]: '',
          },
        },
        raw: true,
      });

      const annexureYears = annexureValues
        .map(v => v.academic_year)
        .filter(val => val !== '' && val !== null)
        .sort();

      const criteriaYears = await Criteria.findAll({
        attributes: ['academic_year'],
        raw: true,
      });

      const newYears = annexureYears.filter(year => !criteriaYears.some(c => c.academic_year === year));

      if (newYears.length > 0) {
        const inserts = newYears.map(year => ({ academic_year: year, enabled: false }));
        await Criteria.bulkCreate(inserts, { ignoreDuplicates: true });
        console.log(`Updated criteria table with ${newYears.length} new academic years.`);
      }
    }
  } catch (error) {
    console.error('Error refilling criteria table:', error);
    throw error;
  }
}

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
    console.log(`Job ${job.id}: Clearing cache before population...`);
    await clearCache();

    console.log(`Job ${job.id}: Truncating table app.annexurestudentcourses...`);
    await sequelize.query('TRUNCATE TABLE app.annexurestudentcourses RESTART IDENTITY CASCADE;');
    console.log(`Job ${job.id}: Table truncated successfully.`);

    // Fetch enabled academic years from criteria table
    const enabledCriteria = await sequelize.query(
      'SELECT academic_year FROM app.criteria WHERE enabled = true',
      { type: QueryTypes.SELECT }
    );

    let academicYears = enabledCriteria.map(c => c.academic_year);
    let whereExt = '';
    let replacements = {};
    if (academicYears.length > 0) {
      whereExt = ` AND a.academic_year IN (:academicYears)`;
      replacements.academicYears = academicYears;
      console.log(`Job ${job.id}: Applying strict criteria for academic years:`, academicYears);
    } else {
      console.log(`Job ${job.id}: No enabled criteria found, populating all available data.`);
    }

    console.log(`Job ${job.id}: Starting bulk insert with UNION ALL query...`);
    await sequelize.query(`
      INSERT INTO app.annexurestudentcourses 
        (student_id, student_name, batch, academic_year, semester, course_code, course_title, credits, year, attribute, department, area)
      SELECT 
        s.student_id, s.student_name, s.batch, a.academic_year, a.semester, a.course_code, a.course_title, a.credits, a.year, a.attribute, a.department, a.area
      FROM app.studentsmajorminor s
      JOIN app.annexure a ON TRIM(UPPER(a.area)) = TRIM(UPPER(s.major)) AND a.batch = s.batch
      WHERE s.major IS NOT NULL AND TRIM(s.major) != ''${whereExt}
      
      UNION ALL
      
      SELECT 
        s.student_id, s.student_name, s.batch, a.academic_year, a.semester, a.course_code, a.course_title, a.credits, a.year, a.attribute, a.department, a.area
      FROM app.studentsmajorminor s
      JOIN app.annexure a ON TRIM(UPPER(a.area)) = TRIM(UPPER(s.secondary_major)) AND a.batch = s.batch
      WHERE s.secondary_major IS NOT NULL AND TRIM(s.secondary_major) != ''${whereExt}
      
      UNION ALL
      
      SELECT 
        s.student_id, s.student_name, s.batch, a.academic_year, a.semester, a.course_code, a.course_title, a.credits, a.year, a.attribute, a.department, a.area
      FROM app.studentsmajorminor s
      JOIN app.annexure a ON TRIM(UPPER(a.area)) = TRIM(UPPER(s.minor)) AND a.batch = s.batch
      WHERE s.minor IS NOT NULL AND TRIM(s.minor) != ''${whereExt}
    `, { replacements, type: QueryTypes.INSERT });
    console.log(`Job ${job.id}: Bulk insert completed successfully.`);

    console.log(`Job ${job.id}: Refreshing cache after population...`);
    await cacheAnnexureStudentCourses();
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
populateQueue.on('completed', async (job, result) => {
  console.log(`Job ${job.id} completed successfully with result:`, result);
  // Emit via socket if io is available (assuming socket.io is set up in server)
  if (global.io) {
    global.io.emit('populationCompleted', { jobId: job.id, result });
    console.log(`Emitted populationCompleted event for job ${job.id}`);
  }
  // Removed manual job.remove() to avoid "Missing key" error; rely on removeOnComplete option instead
});

populateQueue.on('failed', (job, err) => {
  console.error(`Job ${job ? job.id : 'unknown'} failed:`, {
    error: err.message,
    stack: err.stack,
    failedReason: job ? job.failedReason : 'N/A',
  });
  // Emit failure via socket
  if (global.io) {
    global.io.emit('populationFailed', { jobId: job?.id, error: err.message });
  }
});

populateQueue.on('error', (err) => {
  // Safely ignore the "Missing key for job" error as it's a non-critical cleanup issue after successful completion
  if (err.message && err.message.includes('Missing key for job')) {
    console.warn('Ignored non-critical Bull cleanup error (job key missing after completion):', err.message);
  } else {
    console.error('Queue error:', err);
  }
});

const annexureStudentCoursesController = {
  // Trigger population job (user clicks button -> this endpoint)
  async populate(req, res) {
    try {
      // Refill criteria table before population
      await refillCriteriaTable();

      // No need for redis anymore, criteria is from table
      console.log('Queuing new population job...');
      // Set removeOnComplete to a higher count and age to mitigate "Missing key" errors during auto-removal
      // This keeps more jobs longer, allowing polling to work reliably as a backup to sockets
      const job = await populateQueue.add('populate', {}, { 
        removeOnComplete: { count: 1000, age: 24 * 60 * 60 }, 
        removeOnFail: { count: 100, age: 24 * 60 * 60 } 
      });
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
      let job = await populateQueue.getJob(jobId);
      let status, progress, result, failedReason;

      if (!job) {
        // If job not found in active, check completed and failed lists
        const completed = await populateQueue.getCompleted(1000);
        const compJob = completed.find(j => j.id.toString() === jobId);
        if (compJob) {
          status = 'completed';
          result = compJob.returnvalue;
        } else {
          const failed = await populateQueue.getFailed(100);
          const failJob = failed.find(j => j.id.toString() === jobId);
          if (failJob) {
            status = 'failed';
            failedReason = failJob.failedReason;
          } else {
            console.log(`Job ${jobId} not found in active, completed, or failed.`);
            return res.status(404).json({ message: 'Job not found' });
          }
        }
      } else {
        status = job.failedReason ? 'failed' : (job.returnvalue ? 'completed' : (job.processing ? 'processing' : 'waiting'));
        progress = job.progress();
        result = job.returnvalue;
        failedReason = job.failedReason;
      }

      console.log(`Job ${jobId} status: ${status}`);
      res.json({
        id: jobId,
        status,
        progress: progress || 0,
        result,
        failedReason,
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

  async getUniqueAcademicYears(req, res) {
    try {
      // Refill/update criteria table
      await refillCriteriaTable();

      const criteria = await Criteria.findAll({
        attributes: ['academic_year', 'enabled'],
        order: [['academic_year', 'ASC']],
        raw: true,
      });

      console.log('Unique academic years fetched from criteria:', { count: criteria.length });

      res.json(criteria);
    } catch (error) {
      console.error('Error fetching unique academic years with details:', {
        message: error.message,
        stack: error.stack,
      });
      res.status(500).json({ message: 'Error fetching unique academic years', error: error.message });
    }
  },

  // Get all criteria
  async getCriteria(req, res) {
    try {
      await refillCriteriaTable();

      const criteria = await Criteria.findAll({
        order: [['academic_year', 'ASC']],
      });

      res.json(criteria);
    } catch (error) {
      console.error('Error fetching criteria:', error);
      res.status(500).json({ message: 'Error fetching criteria', error: error.message });
    }
  },

  // Update criteria enabled status
  async updateCriteria(req, res) {
    try {
      const { id } = req.params;
      const { enabled } = req.body;

      if (enabled === undefined || typeof enabled !== 'boolean') {
        return res.status(400).json({ message: 'Enabled must be a boolean' });
      }

      const criterion = await Criteria.findByPk(id);
      if (!criterion) {
        return res.status(404).json({ message: 'Criteria not found' });
      }

      await criterion.update({ enabled, updated_at: new Date() });

      res.json({ message: 'Criteria updated successfully', criterion });
    } catch (error) {
      console.error('Error updating criteria:', error);
      res.status(500).json({ message: 'Error updating criteria', error: error.message });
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

      console.log('Fetching annexure student courses with params:', { page, limit, search, sortField, sortDir });

      const searchFields = ['student_id', 'student_name', 'batch', 'academic_year', 'semester', 'course_code', 'course_title', 'credits', 'year', 'attribute', 'department', 'area'];

      let replacements = { limit, offset };
      let whereConditions = [];

      // Global search across all text columns using raw SQL for efficiency
      if (search) {
        console.log('Applying global search:', search);
        replacements.search = `%${search}%`;
        const orConditions = searchFields.map(field => `${field} ILIKE :search`).join(' OR ');
        whereConditions.push(`(${orConditions})`);
      }

      // Column filters (exact matches or comma-separated, including blanks)
      const filterColumns = ['batch', 'academic_year', 'semester', 'course_code', 'year', 'attribute', 'department', 'area'];
      for (const column of filterColumns) {
        if (req.query[column]) {
          console.log(`Applying column filter for ${column}:`, req.query[column]);
          const vals = req.query[column].split(',');
          const nonEmpty = vals.filter(v => v.trim() !== '');
          const hasBlank = vals.includes('');
          let colConditions = [];
          if (nonEmpty.length > 0) {
            replacements[`${column}_in`] = nonEmpty;
            colConditions.push(`${column} IN (:${column}_in)`);
          }
          if (hasBlank) {
            colConditions.push(`(${column} IS NULL OR ${column} = '')`);
          }
          if (colConditions.length > 0) {
            whereConditions.push(`(${colConditions.join(' OR ')})`);
          }
        }
      }

      let whereSql = '';
      if (whereConditions.length > 0) {
        whereSql = ' WHERE ' + whereConditions.join(' AND ');
      }

      console.log('Final WHERE conditions:', whereConditions);

      let orderSql = 'ORDER BY "id" ASC';
      if (sortField && sortDir) {
        orderSql = `ORDER BY "${sortField}" ${sortDir.toUpperCase()}`;
      }

      // Count query
      const countQuery = `
        SELECT COUNT(*) as count
        FROM app.annexurestudentcourses
        ${whereSql}
      `;
      const [countResult] = await sequelize.query(countQuery, { replacements, type: QueryTypes.SELECT });
      const count = parseInt(countResult.count);

      console.log('Query count result:', { count });

      if (count === 0) {
        return res.json({
          data: [],
          total: 0,
          page,
          pages: 1,
        });
      }

      // Data query
      const dataQuery = `
        SELECT *
        FROM app.annexurestudentcourses
        ${whereSql}
        ${orderSql}
        LIMIT :limit OFFSET :offset
      `;
      const rows = await sequelize.query(dataQuery, { replacements, type: QueryTypes.SELECT });

      console.log('Query data result:', { rowsLength: rows.length });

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
        params: req.query,
      });
      res.status(500).json({ message: 'Error fetching annexure student courses', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const search = req.query.search || '';
      const allowedColumns = ['batch', 'academic_year', 'semester', 'course_code', 'year', 'attribute', 'department', 'area'];
      if (!allowedColumns.includes(column)) {
        return res.status(400).json({ message: 'Invalid column' });
      }

      console.log('Fetching unique values for column:', column, 'with search:', search);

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

      console.log('Unique values fetched:', { count: unique.length });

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

      // Refresh cache after create
      await clearCache();
      await cacheAnnexureStudentCourses();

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

      // Refresh cache after update
      await clearCache();
      await cacheAnnexureStudentCourses();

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

      // Refresh cache after delete
      await clearCache();
      await cacheAnnexureStudentCourses();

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