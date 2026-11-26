//server/routes/employeeRoutes.js
const express = require("express");
const router = express.Router();
const employeeController = require("../controllers/employeeStudentMasterController");
const { validateTokenOnlyJwt } = require("../../../middleware/auth");

// Get a single employee by RFID number
// Example: GET /employee?rfid=123456789
router.get("/employee", validateTokenOnlyJwt, employeeController.getEmployeeByCode);

// Get a paginated list of employees
// Example: GET /employees?page=1&limit=50
router.get("/employees", validateTokenOnlyJwt, employeeController.getEmployees);

module.exports = router;
