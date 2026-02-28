const fs = require('fs');
const path = require('path');

const targetFiles = [
    "server/socket.js",
    "server/service/studentService.js",
    "server/service/migrateSportsStudentUniqueSchedule.js",
    "server/service/cacheStudentMaster.js",
    "server/workers/importWorker.js",
    "server/service/cacheMidTermSemFacultyFeedback.js",
    "server/service/cacheEndTermSemFacultyFeedback.js",
    "server/service/cacheDegreeProgressAudit.js",
    "server/service/cacheCourseAreaMaster.js",
    "server/service/cacheClassroomMaster.js",
    "server/service/cacheAnnexureStudentCourses.js",
    "server/middleware/auth.js",
    "server/controllers/authController.js",
    "server/controllers/classroomMasterController.js",
    "server/controllers/degreeProgressAuditController.js",
    "server/controllers/facultyActivationController.js",
    "server/controllers/facultyController.js",
    "server/controllers/hodController.js",
    "server/controllers/foundationCorePlanningController.js",
    "server/controllers/endTermSemFacultyFeedbackController.js",
    "server/controllers/departmentController.js",
    "server/controllers/courseAreaMasterController.js",
    "server/controllers/areaController.js",
    "server/controllers/annexureStudentCoursesController.js",
    "server/controllers/annexureController.js",
    "server/controllers/MajorMinorDashboardController.js",
    "server/controllers/midTermSemFacultyFeedbackController.js",
    "server/controllers/pgDegreeProgressAuditController.js",
    "server/controllers/schoolController.js",
    "server/controllers/sportsAttendanceController.js",
    "server/controllers/sportsRegisteredStudentsController.js",
    "server/controllers/StudentController.js",
    "server/controllers/studentMasterController.js",
    "server/controllers/studentsMajorMinorController.js",
    "server/controllers/taskController.js"
];

const workspaceRoot = path.join(__dirname, '../../');
const utilsPathAbsolute = path.join(__dirname, '../utils/redisClient');

targetFiles.forEach(fileRelPath => {
    const fullPath = path.join(workspaceRoot, fileRelPath);
    if (!fs.existsSync(fullPath)) {
        console.error(`File not found: ${fullPath}`);
        return;
    }

    let content = fs.readFileSync(fullPath, 'utf8');
    
    // First, determine the correct require path for redisClient relative to the current file
    const fileDir = path.dirname(fullPath);
    let relativeRequire = path.relative(fileDir, utilsPathAbsolute).replace(/\\/g, '/');
    if (!relativeRequire.startsWith('.')) {
        relativeRequire = `./${relativeRequire}`;
    }

    // Replace the block creating the redis client
    // Match something like:
    // const redisClient = redis.createClient({ ... });
    // redisClient.on('error', ...);
    // redisClient.connect();
    
    // Sometimes it's slightly different, so let's use a regex to strip it all out
    const redisImportRegex = /const\s+redis\s*=\s*require\(['"]redis['"]\);\s*/g;
    content = content.replace(redisImportRegex, '');

    const redisCreateRegex = /const\s+redisClient\s*=\s*redis\.createClient\s*\(\{[\s\S]*?\}\);\s*/g;
    content = content.replace(redisCreateRegex, '');

    const redisConnErrorRegex = /redisClient\.on\('error'[\s\S]*?\);\s*/g;
    content = content.replace(redisConnErrorRegex, '');

    const redisConnectRegex = /redisClient\.connect\(\);\s*/g;
    content = content.replace(redisConnectRegex, '');
    
    // Some code had `await redisClient.connect();` or `redisClient.connect().catch(...)`
    const redisConnectAwaitRegex = /await\s+redisClient\.connect\(\);\s*/g;
    content = content.replace(redisConnectAwaitRegex, '');

    const redisConnectCatchRegex = /redisClient\.connect\(\)\.catch\([\s\S]*?\);\s*/g;
    content = content.replace(redisConnectCatchRegex, '');

    // Finally inject the import at the top (after the first couple lines of imports)
    const newImportLine = `const redisClient = require('${relativeRequire}');\n`;
    
    // find a safe place to put it: 
    // Usually right before we use it, but placing it at the top is safer.
    // Let's replace the original `const redis = require('redis');` position if we could, but we removed it.
    // So let's just insert it after the first `require` that isn't `redisClient`.
    
    if(!content.includes(`require('${relativeRequire}')`)) {
       // Insert after the first require
       const firstRequireIndex = content.indexOf('require(');
       if(firstRequireIndex !== -1) {
           const endOfLine = content.indexOf('\n', firstRequireIndex);
           content = content.slice(0, endOfLine + 1) + newImportLine + content.slice(endOfLine + 1);
       } else {
           content = newImportLine + content;
       }
    }

    fs.writeFileSync(fullPath, content, 'utf8');
    console.log(`Updated: ${fileRelPath} with require('${relativeRequire}')`);
});

console.log('Done refactoring redis connections.');
