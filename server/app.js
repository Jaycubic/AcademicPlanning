// server.js (Express backend)
const express = require('express');
const cors = require('cors');
const bodyParser = require("body-parser");
const cron = require("node-cron");
require('dotenv').config();
const https = require('https');
const fs = require('fs');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

// Import database connection
const sequelize = require("./config/connection.js");


// Import your Socket setup
const { setupSocket } = require('./socket.js');

const startCronJob = require('./service/cacheStudents');
const startAnnexureCronJob = require('./service/cacheAnnexure');
const startFacultyCronJob = require('./service/cacheFaculty');
const startCacheCron = require('./service/cacheCourseAreaMaster');
const startCacheCronClassroom = require('./service/cacheClassroomMaster');
const startStudent = require('./service/cacheStudentMaster');
const startcacheMidTermFacultyFeedback = require('./service/cacheMidTermSemFacultyFeedback.js');
const startmigrateSportsStudentUniqueScheduleCron = require('./service/migrateSportsStudentUniqueSchedule.js');
const startSportsRegisteredStudentsCron = require('./service/cacheSportsRegisteredStudents');
const startGenerateSportsAttendanceCron = require('./service/generateSportsAttendance.js');
const startCacheSportsAttendanceCron = require('./service/cacheSportsAttendance.js');
const startCacheCronDegreeProgressAudit = require('./service/cacheDegreeProgressAudit.js');




const EmployeeRoute = require("./routes/employeeRoutes.js");
const authRoutes = require('./routes/authRoutes.js');
const roleRoutes = require('./routes/roleRoutes.js');
const userRoutes = require('./routes/userRoutes.js');
const legalRoutes = require(`./routes/LegalDocumentRoutes.js`);
const footerRoutes = require(`./routes/footerRoutes.js`); // Assuming this is the route file name;
const studentsMajorMinorRoutes = require('./routes/studentsMajorMinorRoutes');
const annexureRoutes = require('./routes/annexureRoutes');
const schoolRoutes = require('./routes/schoolRoutes');
const departmentRoutes = require('./routes/departmentRoutes');
const areaRoutes = require('./routes/areaRoutes');
const hodRoutes = require('./routes/hodRoutes');
const facultyRoutes = require('./routes/facultyRoutes');
const annexureStudentCoursesRoutes = require('./routes/annexureStudentCoursesRoutes');
const taskRoutes = require('./routes/taskRoutes');
const courseAreaMasterRoutes = require('./routes/courseAreaMasterRoutes');
const classroomMasterRoutes = require('./routes/classroomMasterRoutes');
const studentMasterRoutes = require('./routes/studentMasterRoutes');
const endTermSemFacultyFeedbackRoutes = require('./routes/endTermSemFacultyFeedbackRoutes');
const midTermSemFacultyFeedbackRoutes = require('./routes/midTermRoutes');
const sectionCodingRoutes = require('./routes/sectionCodingRoutes');
const sportsRegisteredStudentsRoutes = require('./routes/sportsRegisteredStudentsRoutes');
const sportsStudentUniqueScheduleRoutes = require('./routes/sportsStudentUniqueScheduleRoutes'); 
const sportsAttendanceRoutes = require('./routes/sportsAttendanceRoutes');
const facultyActivationRoutes = require('./routes/facultyActivationRoutes');
const degreeProgressAuditRoutes = require('./routes/degreeProgressAuditRoutes');
const app = express();

app.use(helmet());
app.use(cookieParser());

// Load SSL certificates
const sslOptions = {
  cert: fs.readFileSync('/opt/View/sslcertificates/programcertificate.crt'),
  ca: fs.readFileSync('/opt/View/sslcertificates/program_bundle.crt'),
  key: fs.readFileSync('/opt/View/sslcertificates/programoffice.key'),
};

// Create HTTPS server and bind Socket.IO
const server = https.createServer(sslOptions, app);
const io = setupSocket(server);


// Middleware
app.use(helmet());
app.use(cors({
  origin: 'https://flameprogramoffice.in:3030', // Allow frontend origin
  credentials: true // Allow credentials (cookies) if needed
}));
app.use(express.json());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Add middleware to set Authorization header from cookie if not present
app.use((req, res, next) => {
  if (req.cookies.accessToken && !req.headers.authorization) {
    req.headers.authorization = `Bearer ${req.cookies.accessToken}`;
  }
  next();
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/users', userRoutes);
app.use("/api/footer",footerRoutes);
app.use('/api/school', schoolRoutes);
app.use('/api/department', departmentRoutes);
app.use('/api/area', areaRoutes);
app.use('/api/hod', hodRoutes);
app.use('/api/faculty', facultyRoutes);
app.use(EmployeeRoute);
app.use('/api/activity-tracker', require('./routes/activityTrackerRoutes.js'));
app.use('/api/settings', require('./routes/settingsRoutes.js'));
app.use('/legal-documents', legalRoutes);
app.use('/api/students-major-minor', studentsMajorMinorRoutes);
app.use('/api/annexure', annexureRoutes);
app.use('/api/annexurestudentcourses', annexureStudentCoursesRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/course-area-master', courseAreaMasterRoutes);
app.use('/api/classroom-masters', classroomMasterRoutes);
app.use('/api/studentmaster', studentMasterRoutes);
app.use('/api/end-term-sem-faculty-feedback', endTermSemFacultyFeedbackRoutes);
app.use('/api/mid-term-faculty-feedback', midTermSemFacultyFeedbackRoutes);
app.use('/api/sports-registered-students', sportsRegisteredStudentsRoutes);
app.use('/api/sports-student-unique-schedule', sportsStudentUniqueScheduleRoutes);
app.use('/api/sports-attendance', sportsAttendanceRoutes);
app.use('/api/faculty-activation', facultyActivationRoutes);
app.use('/api/degreeprogressaudit', degreeProgressAuditRoutes);


app.use('/api/section-coding', sectionCodingRoutes);
// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Something went wrong!' });
});

// Default route
app.get("/", (req, res) => {
  res.send("Hello World");
});


let _server; // will hold our running server

// Function to start server
const startServer = async () => {
  await sequelize.sync();
  const PORT = process.env.PORT || 5050;
  _server = server.listen(PORT, '0.0.0.0', () => {
    startCronJob();
    startAnnexureCronJob();
    startFacultyCronJob();
    startCacheCron();
    startCacheCronClassroom();
    startStudent();
    startcacheMidTermFacultyFeedback();
    startmigrateSportsStudentUniqueScheduleCron();
    startSportsRegisteredStudentsCron();
    startGenerateSportsAttendanceCron();
    startCacheSportsAttendanceCron();
    startCacheCronDegreeProgressAudit();
    console.log(`Server running on port ${PORT}`);
  });
  return _server;
};

// Start server if not in test environment
if (process.env.NODE_ENV !== 'test') {
  startServer().catch(err => console.error('Server start error:', err));
}

// Export for testing
module.exports = { app, startServer };