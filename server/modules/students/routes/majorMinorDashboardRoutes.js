// server/routes/majorMinorDashboardRoutes.js
const express = require("express");
const router = express.Router();
const controller = require("../controllers/MajorMinorDashboardController");

router.get("/major-count", controller.getMajorCount);
router.get("/minor-count", controller.getMinorCount);
router.get("/major-distribution", controller.getMajorWiseDistribution);
router.get("/minor-distribution", controller.getMinorWiseDistribution);
router.get("/trends", controller.getTrendsData);

module.exports = router;
