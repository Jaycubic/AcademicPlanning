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

const startCronJob = require('./services/cacheStudents');


const EmployeeRoute = require("./routes/employeeRoutes.js");
const authRoutes = require('./routes/authRoutes.js');
const roleRoutes = require('./routes/roleRoutes.js');
const userRoutes = require('./routes/userRoutes.js');
const departmentRoutes = require("./routes/departmentRoutes.js");
const locationRoutes = require("./routes/locationRoutes.js");
const organizationRoutes = require("./routes/organizationRoutes.js");
const legalRoutes = require(`./routes/LegalDocumentRoutes.js`);
const footerRoutes = require(`./routes/footerRoutes.js`);
const formSubmissionRoutes = require('./routes/formSubmissionRoutes.js'); // Assuming this is the route file name
const formSubmissionController = require('./controllers/formSubmissionController.js');
const studentsMajorMinorRoutes = require('./routes/studentsMajorMinorRoutes');
const app = express();

app.use(helmet());
app.use(cookieParser());

// Load SSL certificates
const sslOptions = {
  cert: fs.readFileSync('/opt/View/sslcertificates/council_certificate.crt'),
  ca: fs.readFileSync('/opt/View/sslcertificates/council_bundle.crt'),
  key: fs.readFileSync('/opt/View/sslcertificates/council.key'),
};

// Create HTTPS server and bind Socket.IO
const server = https.createServer(sslOptions, app);
const io = setupSocket(server);

const queueDashboardController = require('./controllers/queueDashboardController.js');
queueDashboardController.setIo(io);

// Middleware
app.use(helmet());
app.use(cors({
  origin: 'https://flamestudentcouncil.in:3030', // Allow frontend origin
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
app.use('/api/departments', departmentRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/positions', require('./routes/positions'));
app.use('/photos', require('./routes/photoRoutes'));
app.use("/api/footer",footerRoutes);
app.use(EmployeeRoute);
app.use('/api/student-status', require('./routes/studentsMajorMinorRoutes.js'));
app.use('/api/activity-tracker', require('./routes/activityTrackerRoutes.js'));
app.use('/api/settings', require('./routes/settingsRoutes.js'));
app.use('/legal-documents', legalRoutes);
app.use('/api/form-submissions', formSubmissionRoutes);
app.use('/api/students-major-minor', studentsMajorMinorRoutes);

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
    console.log(`Server running on port ${PORT}`);
    formSubmissionController.startQueueWorker();
  });
  return _server;
};

// Start server if not in test environment
if (process.env.NODE_ENV !== 'test') {
  startServer().catch(err => console.error('Server start error:', err));
}

// Export for testing
module.exports = { app, startServer };