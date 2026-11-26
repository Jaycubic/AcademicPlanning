// app.js (Express backend)
const express = require('express');
const cors = require('cors');
const bodyParser = require("body-parser");
const cron = require("node-cron");
require('dotenv').config();
// Process role (runtime/role.js): ACP_ROLE=all (default, unchanged) | api | worker | realtime
const ROLE = require('./runtime/role').resolveRole();
if (ROLE.role === 'realtime') {
  throw new Error('ACP_ROLE=realtime runs from server/realtime.js, not app.js');
}
const { createShutdown } = require('./runtime/shutdown');
const http = require('http');
const fs = require('fs');
const path = require('path');
const helmet = require('helmet');
const compression = require('compression');
const { buildCorsOptions } = require('./middleware/corsConfig');
const { maintenanceGate } = require('./middleware/maintenance');
const { metricsMiddleware, metricsHandler } = require('./utils/metrics');
const cookieParser = require('cookie-parser');
const { globalLimiter, authLimiter } = require('./middleware/rateLimiter');
const logger = require('./utils/logger');
const { validateTokenOnlyJwt: requireSession } = require('./middleware/auth');


// Import database connection and models
const { sequelize } = require("./models");
require('./models/associations');

// Import your Socket setup
const { setupSocket } = require('./socket.js');

const startCronJob = require('./service/cacheStudents.js');
const startAnnexureCronJob = require('./service/cacheAnnexure.js');
const startFacultyCronJob = require('./service/cacheFaculty.js');
const startCacheCron = require('./service/cacheCourseAreaMaster.js');
const startCacheCronClassroom = require('./service/cacheClassroomMaster.js');
const startStudent = require('./service/cacheStudentMaster.js');
const startcacheMidTermFacultyFeedback = require('./service/cacheMidTermSemFacultyFeedback.js');
const startmigrateSportsStudentUniqueScheduleCron = require('./service/migrateSportsStudentUniqueSchedule.js');
const startSportsRegisteredStudentsCron = require('./service/cacheSportsRegisteredStudents.js');
const { startCronJob: startGenerateSportsAttendanceCron } = require('./service/generateSportsAttendance.js');
const {
  auditSportsStudentTracking,
  scheduleSportsStudentTrackingAudit,
} = require('./service/sportsStudentTrackingAudit.js');
const { startMasterClassBoostCronJob } = require('./service/generateMasterClassAttendanceBoost.js');
const startCacheSportsAttendanceCron = require('./service/cacheSportsAttendance.js');
const startCacheCronDegreeProgressAudit = require('./service/cacheDegreeProgressAudit.js');
const { startCronJob: startBatchAcademicYearsCron } = require('./service/updateBatchAcademicYears.js');
const { startCronJob: startPgBatchAcademicYearsCron } = require('./service/updatePgBatchAcademicYears.js');
const { startCronJob: startUokAuditingCron } = require('./service/uokAuditingCron.js');
const { startCronJob: startSportsAuditingCron } = require('./service/sportsAuditingCron.js');
const { startCronJob: startMandatoryCoursesCacheCron } = require('./cron/updateMandatoryCoursesCache');
const startCacheFoundationCorePlanning = require('./service/cacheFoundationCorePlanning');
const { startCronJob: startFoundationCoursesCacheCron } = require('./cron/updateFoundationCoursesCache');
const { startCronJob: startPgExperientialCoursesCacheCron } = require('./cron/updatePgExperientialCoursesCache');
const startCleanupGeneratedPdfsCron = require('./service/cleanupGeneratedPdfs.js');
const { startPrereqCronJob } = require('./cron/updatePrerequisitesCoursesCache');
const { startCronJob: startPgCoreCoursesCacheCron } = require('./cron/updatePgCoreCourses');
const { startLiberalEdCronJob } = require('./cron/updatePgLiberalEducationCourse');
const { startCapstoneCourseCronJob } = require('./cron/updatePgCapstoneCourse');
const { startPgSpecializationCourseCronJob } = require('./cron/updatePgSpecializationCourse');
const { startExperientialLearningCronJob } = require('./cron/updatePgExperientialLearningCourse');
const { startPgElectiveCourseCronJob } = require('./cron/updatePgElectiveCourse');
const { startGraduationProjectCourseCronJob } = require('./cron/updatePgGraduationProjectCourse');


// Import and start background workers
if (ROLE.background) require('./workers/importWorker');
if (ROLE.background) require('./workers/repairWorker');

const EmployeeRoute = require("./modules/students/routes/employeeRoutes.js");
const authRoutes = require('./modules/people/routes/authRoutes.js');
const roleRoutes = require('./modules/people/routes/roleRoutes.js');
const userRoutes = require('./modules/people/routes/userRoutes.js');
const legalRoutes = require(`./modules/people/routes/LegalDocumentRoutes.js`);
const footerRoutes = require(`./modules/people/routes/footerRoutes.js`); // Assuming this is the route file name;
const studentsMajorMinorRoutes = require('./modules/students/routes/studentsMajorMinorRoutes.js');
const schoolRoutes = require('./modules/people/routes/schoolRoutes.js');
const departmentRoutes = require('./modules/people/routes/departmentRoutes.js');
const areaRoutes = require('./modules/people/routes/areaRoutes.js');
const hodRoutes = require('./modules/people/routes/hodRoutes.js');
const facultyRoutes = require('./modules/people/routes/facultyRoutes.js');
const facultyProfileRoutes = require('./modules/people/routes/FacultyProfileRoutes.js');
const annexureRoutes = require('./modules/curriculum/routes/annexureRoutes.js');
const annexureStudentCoursesRoutes = require('./modules/curriculum/routes/annexureStudentCoursesRoutes.js');
const taskRoutes = require('./modules/operations/routes/taskRoutes.js');
const courseAreaMasterRoutes = require('./modules/curriculum/routes/courseAreaMasterRoutes.js');
const classroomMasterRoutes = require('./modules/curriculum/routes/classroomMasterRoutes.js');
const studentMasterRoutes = require('./modules/students/routes/studentMasterRoutes.js');
const endTermSemFacultyFeedbackRoutes = require('./modules/feedback/routes/endTermSemFacultyFeedbackRoutes.js');
const midTermSemFacultyFeedbackRoutes = require('./modules/feedback/routes/midTermRoutes.js');
const visitingFacultyFeedbackRoutes = require('./modules/feedback/routes/visitingFacultyFeedbackRoutes.js');
const sectionCodingRoutes = require('./modules/curriculum/routes/sectionCodingRoutes.js');
const sportsRegisteredStudentsRoutes = require('./modules/sports/routes/sportsRegisteredStudentsRoutes.js');
const sportsStudentUniqueScheduleRoutes = require('./modules/sports/routes/sportsStudentUniqueScheduleRoutes.js');
const sportsAttendanceRoutes = require('./modules/sports/routes/sportsAttendanceRoutes.js');
const sportsMasterClassEventRoutes = require('./modules/sports/routes/sportsMasterClassEventRoutes.js');
const sportsMasterClassRegistrationRoutes = require('./modules/sports/routes/sportsMasterClassRegistrationRoutes.js');
const sportsMasterClassQrCodeRoutes = require('./modules/sports/routes/sportsMasterClassQrCodeRoutes.js');
const sportsMasterClassSettingsRoutes = require('./modules/sports/routes/sportsMasterClassSettingsRoutes.js');
const facultyActivationRoutes = require('./modules/people/routes/facultyActivationRoutes.js');
const degreeProgressAuditRoutes = require('./modules/audits/routes/degreeProgressAuditRoutes.js');
const uokAuditingRoutes = require('./modules/audits/routes/uokAuditingRoutes');
const cgpaAuditingRoutes = require('./modules/audits/routes/cgpaAuditingRoutes');
const sportsAuditingRoutes = require('./modules/audits/routes/sportsAuditingRoutes');
const specializationAuditingRoutes = require('./modules/audits/routes/specializationAuditingRoutes');
const foundationCorePlanningRoutes = require('./modules/curriculum/routes/foundationCorePlanningRoutes');
const foundationCoreAuditingRoutes = require('./modules/audits/routes/foundationCoreAuditingRoutes');
const experientialLearningAuditingRoutes = require('./modules/audits/routes/experientialLearningAuditingRoutes');
const pdfRoute = require("./modules/documents/routes/pdfRoutes.js");
const studentRoutes = require("./modules/students/routes/studentRoutes.js");
const fourthYearRoutes = require('./modules/students/routes/fourthYearRoutes.js');
const exportRoutes = require('./modules/documents/routes/exportRoutes.js');
const pgExportRoutes = require('./modules/documents/routes/pgExportRoutes.js');
const negativeCourseRoutes = require('./modules/curriculum/routes/negativeCourseRoutes.js');
const calendarRoutes = require('./modules/curriculum/routes/calendarRoutes.js');
const saveAuditRoutes = require('./modules/audits/routes/saveAuditRoutes.js');
const excelImportRoutes = require('./modules/documents/routes/excelImportRoutes.js');
const specializationRepairRoutes = require('./modules/audits/routes/specializationRepairRoutes.js');
const majorMinorDashboardRoutes = require('./modules/students/routes/majorMinorDashboardRoutes.js');
const studyAbroadRoutes = require('./modules/students/routes/studyAbroadRoutes.js');
const pgCgpaAuditingRoutes = require('./modules/audits/routes/pgCgpaAuditingRoutes');
const pgSportsAuditingRoutes = require('./modules/audits/routes/pgSportsAuditingRoutes');
const pgValueAddedRoutes = require('./modules/audits/routes/PgMscAudit/PgValueAddedRoutes');
const specsCoursePreqRoutes = require('./modules/curriculum/routes/specsCoursePreqRoutes.js');
const othersShortfallRoutes = require('./modules/audits/routes/othersShortfallRoutes.js');
const pgCoreCourseAuditRoutes = require('./modules/audits/routes/PgMscAudit/PgCoreCourseAuditRoutes');
const pgLiberalEducationRoutes = require('./modules/audits/routes/PgMscAudit/PgLiberalEducationRoutes');
const pgCapstoneCourseRoutes = require('./modules/audits/routes/PgMscAudit/PgCapstoneCourseRoutes');
const pgSpecializationRoutes = require('./modules/audits/routes/PgMscAudit/PgSpecializationRoutes');
const pgExperientialLearningRoutes = require('./modules/audits/routes/PgMscAudit/PgExperientialLearningRoutes');
const pgElectiveCourseRoutes = require('./modules/audits/routes/PgMscAudit/PgElectiveCourseRoutes');
const pgGraduationProjectRoutes = require('./modules/audits/routes/PgMscAudit/PgGraduationProjectRoutes');
const commentAnalysisRoutes = require('./modules/feedback/routes/commentAnalysisRoutes');
const webhookRoutes = require('./modules/operations/routes/webhookRoutes');
const communicationDashboardRoutes = require('./modules/operations/routes/communicationDashboardRoutes');
const endTermFeedbackDashboardRoutes = require('./modules/feedback/routes/endTermFeedbackDashboardRoutes');
const certificatesRoutes = require('./modules/documents/routes/certificatesRoutes.js');
const visitingFacultyPaymentRoutes = require('./modules/people/routes/visitingFacultyPaymentRoutes.js');
const photoPortalRoutes = require('./modules/students/routes/photoPortalRoutes.js');
const masterClassPortalRoutes = require('./modules/sports/routes/masterClassPortalRoutes.js');
const creditsAuditingRoutes = require('./modules/audits/routes/creditsAuditingRoutes');
// BullMQ worker: runs in-process so the Express + Worker share one PM2 slot
if (ROLE.background) require('./workers/certificatesWorker');
if (ROLE.background) require('./workers/feedbackImportWorker');

// Ensure new communication models are registered with Sequelize before sync()
require('./models/EmailConfiguration');
require('./models/CommunicationMessageType');
require('./models/StudentCommunicationLog');
// Credits Audit shortfall models (Wave 5)
require('./models/MajorCreditsShortfall');
require('./models/MinorCreditsShortfall');

const app = express();

app.set('trust proxy', 1); // Trust the first proxy (e.g., Cloudflare)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "img-src": ["'self'", "data:", "https:", "http:", "blob:"],
      "connect-src": ["'self'", "https://fonts.googleapis.com", "https://fonts.gstatic.com"],
      "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
      "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    },
  },
}));
app.use(compression()); // gzip/deflate JSON + text responses (skips already-compressed types)
app.use(metricsMiddleware); // Prometheus HTTP latency histogram (Grafana)
app.get('/metrics', metricsHandler); // Bearer METRICS_TOKEN required; 404 when the token is not configured
app.use(cookieParser());

// Per-IP rate limiting (DDoS / brute-force protection)
app.use(globalLimiter);

// Security-maintenance switch (MAINTENANCE_MODE=on or the server/MAINTENANCE_ON flag file).
// Mounted before every router so nothing under /api is reachable while it is on.
app.use('/api/maintenance/bypass', authLimiter); // brute-force guard for the owner bypass token
app.use(maintenanceGate);

// Create HTTP server and bind Socket.IO.
// ACP_ROLE=api (cluster): no local Socket.IO; /socket.io is forwarded below Express to the realtime process.
let server;
if (ROLE.proxySocket) {
  const { createSocketProxy } = require('./realtime/socketProxy');
  const socketProxy = createSocketProxy({
    target: process.env.REALTIME_URL || `http://127.0.0.1:${process.env.REALTIME_PORT || 5051}`,
  });
  server = http.createServer(socketProxy.wrap(app));
  server.on('upgrade', socketProxy.upgrade);
} else {
  server = http.createServer(app);
}
const io = ROLE.socketServer ? setupSocket(server) : null;

// Webhook MUST be mounted BEFORE any body-parsing auth middleware that might
// reject unsigned requests. The webhook validates its own secret internally.
// We explicitly add express.json() here so it can parse the Apps Script payload.
app.use('/api/webhooks', express.json(), webhookRoutes);

// Middleware
// duplicate helmet removed
// CORS: set CORS_ALLOWED_ORIGINS=https://a,https://b to restrict; unset keeps legacy behaviour (warns).
app.use(cors(buildCorsOptions(process.env, logger)));

// ⚠️  Photo Upload Portal & MasterClass Portal MUST be mounted BEFORE body-parsers.
// express.json() / bodyParser.urlencoded() consume the raw body stream, which
// causes multer (busboy) to receive a truncated stream → "Unexpected end of form".
app.use('/api/photo-portal', photoPortalRoutes);
app.use('/api/masterclass-portal', masterClassPortalRoutes);

app.use(express.json());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Request logging middleware
app.use((req, res, next) => {
  logger.info({
    method: req.method,
    url: req.url,
    ip: req.ip,
  }, 'Incoming request');
  next();
});

// Add middleware to set Authorization header from cookie if not present

app.use((req, res, next) => {
  if (req.cookies.accessToken && !req.headers.authorization) {
    req.headers.authorization = `Bearer ${req.cookies.accessToken}`;
  }
  next();
});

// Routes
// (Token-protected via validateToken in the router itself)
app.use('/api/comment-analysis', commentAnalysisRoutes);
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/users', userRoutes);
app.use("/api/footer", requireSession, footerRoutes);
app.use('/api/school', schoolRoutes);
app.use('/api/department', departmentRoutes);
app.use('/api/area', areaRoutes);
app.use('/api/hod', hodRoutes);
app.use('/api/faculty', facultyRoutes);
app.use('/api/faculty-profile', facultyProfileRoutes);
app.use("/api/pdf", pdfRoute);
app.use('/api', EmployeeRoute);
app.use('/api/activity-tracker', require('./modules/operations/routes/activityTrackerRoutes.js'));
app.use('/api/settings', require('./modules/people/routes/settingsRoutes.js'));
app.use('/api/legal-documents', requireSession, legalRoutes);
app.use('/api/students-major-minor', studentsMajorMinorRoutes);
app.use('/api/annexure', annexureRoutes);
app.use('/api/annexurestudentcourses', annexureStudentCoursesRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/course-area-master', courseAreaMasterRoutes);
app.use('/api/classroom-masters', classroomMasterRoutes);
app.use('/api/studentmaster', studentMasterRoutes);
app.use('/api/end-term-sem-faculty-feedback', endTermSemFacultyFeedbackRoutes);
app.use('/api/mid-term-faculty-feedback', midTermSemFacultyFeedbackRoutes);
app.use('/api/visiting-faculty-feedback', visitingFacultyFeedbackRoutes);
app.use('/api/sports-registered-students', sportsRegisteredStudentsRoutes);
app.use('/api/sports-student-unique-schedule', sportsStudentUniqueScheduleRoutes);
app.use('/api/sports-attendance', sportsAttendanceRoutes);
app.use('/api/sports-masterclass-events', sportsMasterClassEventRoutes);
app.use('/api/sports-masterclass-registrations', sportsMasterClassRegistrationRoutes);
app.use('/api/sports-masterclass-qr', sportsMasterClassQrCodeRoutes);
app.use('/api/sports-masterclass-settings', sportsMasterClassSettingsRoutes);
app.use('/public/masterclass-qr', express.static(path.join(__dirname, 'public/masterclass-qr')));
app.use('/masterclass-qr', express.static(path.join(__dirname, 'public/masterclass-qr')));
app.use('/api/public/masterclass-qr', express.static(path.join(__dirname, 'public/masterclass-qr')));
app.use('/masterclass-payments', express.static(path.join(__dirname, '../rust-masterclass-service/uploads/masterclass/permanent')));
app.use('/masterclass-payments', express.static(path.join(__dirname, 'uploads/masterclass/permanent')));
app.use('/api/faculty-activation', facultyActivationRoutes);
app.use('/api/degreeprogressaudit', degreeProgressAuditRoutes);
app.use('/api/pg-degree-progress-audit', require('./modules/audits/routes/pgDegreeProgressAuditRoutes'));
app.use('/api/uok-auditing', uokAuditingRoutes);
app.use('/api/cgpa-auditing', cgpaAuditingRoutes);
app.use('/api/sports-auditing', sportsAuditingRoutes);
app.use('/api/pg-cgpa-auditing', pgCgpaAuditingRoutes);
app.use('/api/pg-sports-auditing', pgSportsAuditingRoutes);
app.use('/api/section-coding', sectionCodingRoutes);
app.use('/api/specialization-auditing', specializationAuditingRoutes);
app.use('/api/credits-auditing',        creditsAuditingRoutes);
app.use('/api/foundationcoreplanning', foundationCorePlanningRoutes);

// ===== PLANNING ENGINE (Phase 1 owns this block; others only edit their own route file) =====
require('./models/planning');                       // registers plan_* models before sequelize.sync()
if (ROLE.background) require('./workers/planningWorker');
app.use('/api/planning', require('./modules/planning/routes/planningGenerationRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningGenerationSummaryRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningGuideRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningCycleRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningPipelineRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningGridRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningWorkflowRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningStageRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningSetupRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningCrosslistRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningAllocationRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningReviewRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningElectivesRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningCapacityRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningFacultyRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningReportRoutes'));
app.use('/api/planning', require('./modules/planning/routes/planningOwnershipRoutes'));
// ===== END PLANNING ENGINE =====

app.use('/api/electives-portal/v1', require('./modules/curriculum/routes/electivesPortalRoutes'));
app.use('/api/program-change/v1', require('./modules/curriculum/routes/programChangeRoutes'));

app.use('/api/foundation-core-auditing', foundationCoreAuditingRoutes);
app.use('/api/experiential-learning-auditing', experientialLearningAuditingRoutes);
app.use('/api/export', requireSession, exportRoutes);
app.use('/api/pg-export', requireSession, pgExportRoutes);
app.use('/api/negative-courses', negativeCourseRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/save-audit', requireSession, saveAuditRoutes);
app.use('/api/import', excelImportRoutes);
app.use('/api/specialization-repair', requireSession, specializationRepairRoutes);
app.use('/api/dashboard', requireSession, majorMinorDashboardRoutes);
app.use('/api/study-abroad', studyAbroadRoutes);
app.use('/api/specs-course-preq', specsCoursePreqRoutes);
app.use('/api/others-shortfall', requireSession, othersShortfallRoutes);
app.use('/api/pg-core-course-auditing', pgCoreCourseAuditRoutes);
app.use('/api/pg-liberal-ed-auditing', pgLiberalEducationRoutes);
app.use('/api/pg-capstone-auditing', pgCapstoneCourseRoutes);
app.use('/api/pg-specialization-auditing', pgSpecializationRoutes);
app.use('/api/pg-experiential-learning-auditing', pgExperientialLearningRoutes);
app.use('/api/pg-elective-auditing', pgElectiveCourseRoutes);
app.use('/api/pg-graduation-project-auditing', pgGraduationProjectRoutes);
app.use('/api/pg-value-added-auditing', pgValueAddedRoutes);
app.use('/api/students', requireSession, studentRoutes);
app.use('/api/fourth-year', fourthYearRoutes);
app.use('/api/communication', communicationDashboardRoutes);
app.use('/api/end-term-feedback-dashboard', endTermFeedbackDashboardRoutes);
app.use('/api/certificates', certificatesRoutes);
app.use('/api/visiting-faculty-payment', visitingFacultyPaymentRoutes);

// Photo Upload Portal — mounted earlier (before body-parsers) to avoid multipart conflicts
app.use('/generated_pdfs', express.static('/opt/View/AcademicPlanning/server/generated_pdfs'));
// Student photos: authenticated endpoint that probes for .jpg / .jpeg / .png
// Front-end calls GET /api/student-photos/:studentId — protected by cookie auth via auto-header middleware above
app.get('/api/student-photos/:studentId', (req, res) => {
  const { studentId } = req.params;
  if (!studentId || studentId.includes('..') || !/^[\w-]+$/.test(studentId)) {
    return res.status(400).json({ error: 'Invalid student ID' });
  }
  const photoDir = '/opt/View/StudentTrackingSystem/server/Photos';
  const extensions = ['.jpg', '.jpeg', '.png'];
  const fsNode = require('fs');
  const pathNode = require('path');
  for (const ext of extensions) {
    const file = pathNode.join(photoDir, `${studentId}${ext}`);
    if (fsNode.existsSync(file)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      return res.sendFile(file);
    }
  }
  return res.status(404).json({ error: 'Photo not found' });
});

// Legacy unauthenticated static photo mount (prevent stale caching)
app.use('/api/Photos', express.static('/opt/View/StudentTrackingSystem/server/Photos', {
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
}));
// Error handling middleware
app.use((err, req, res, next) => {
  logger.error(err, 'Unhandled error');
  res.status(500).json({ message: 'Something went wrong!' });
});


// Default route
app.get("/", (req, res) => {
  res.send("Hello World");
});


let _server; // will hold our running server

// Function to start server
// All cron jobs (cache warmers, audits, sync). Run only by the `all` or `worker` role.
function startBackgroundJobs() {
  startCronJob();
  startAnnexureCronJob();
  startFacultyCronJob();
  startCacheCron();
  startCacheCronClassroom();
  startStudent();
  startcacheMidTermFacultyFeedback();
  startmigrateSportsStudentUniqueScheduleCron();
  startSportsRegisteredStudentsCron();
  scheduleSportsStudentTrackingAudit(cron);
  startGenerateSportsAttendanceCron();
  startMasterClassBoostCronJob();
  startCacheSportsAttendanceCron();
  startCacheCronDegreeProgressAudit();
  startBatchAcademicYearsCron();
  startPgBatchAcademicYearsCron();
  startUokAuditingCron();
  startSportsAuditingCron();
  startMandatoryCoursesCacheCron();
  startCacheFoundationCorePlanning();
  startFoundationCoursesCacheCron();
  startPgExperientialCoursesCacheCron();
  startCleanupGeneratedPdfsCron();
  startPrereqCronJob();
  startPgCoreCoursesCacheCron();
  startLiberalEdCronJob();
  startCapstoneCourseCronJob();
  startPgSpecializationCourseCronJob();
  startExperientialLearningCronJob();
  startPgElectiveCourseCronJob();
  startGraduationProjectCourseCronJob();
}

const startServer = async () => {
  // One process syncs the schema (all/worker); N api instances racing ALTERs would be slow and unsafe.
  if (ROLE.sync) await sequelize.sync();
  if (ROLE.background) await auditSportsStudentTracking();
  if (!ROLE.http) {
    if (ROLE.background) startBackgroundJobs();
    logger.info({ role: ROLE.role }, 'Background worker running (no HTTP listener)');
    return null;
  }
  const PORT = process.env.PORT || 5050;
  _server = server.listen(PORT, '0.0.0.0', () => {
    if (ROLE.background) startBackgroundJobs();
    logger.info({ role: ROLE.role }, `Server running on port ${PORT}`);
  });
  return _server;
};

// Drain in-flight requests on PM2 stop/reload instead of dropping them (stays under PM2's kill_timeout).
const shutdown = createShutdown({
  getServer: () => _server,
  resources: [{ name: 'postgres', close: () => sequelize.close() }],
  timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS) || 1500,
  log: logger,
});


// Start server if not in test environment
if (process.env.NODE_ENV !== 'test') {
  shutdown.install();
  startServer().catch(err => logger.error(err, 'Server start error'));
}


// Export for testing
module.exports = { app, startServer };