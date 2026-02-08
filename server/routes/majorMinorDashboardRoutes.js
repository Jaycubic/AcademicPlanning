// server/routes/majorMinorDashboardRoutes.js
const express = require("express");
const router = express.Router();
const controller = require("../controllers/MajorMinorDashboardController");
const { validateToken } = require("../middleware/auth");

router.get("/major-count", validateToken, controller.getMajorCount);
router.get("/minor-count", validateToken, controller.getMinorCount);
router.get("/major-distribution", validateToken, controller.getMajorWiseDistribution);
router.get("/minor-distribution", validateToken, controller.getMinorWiseDistribution);
router.get("/trends", validateToken, controller.getTrendsData);

module.exports = router;
