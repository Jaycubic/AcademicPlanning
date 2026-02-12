// server/controllers/MajorMinorDashboardController.js
const { QueryTypes } = require("sequelize");
const StudentsMajorMinor = require("../models/StudentsMajorMinor");
const { getIo } = require("../socket");
const logger = require("../utils/logger");
const redis = require("redis");
require("dotenv").config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on("error", (err) => logger.error("Redis Client Error:", err));
redisClient.connect();

// Get total unique Major count
const getMajorCount = async (req, res) => {
  try {
    const cachedData = await redisClient.get("majorCount");
    if (cachedData) {
      logger.info("Serving majorCount from Redis cache");
      return res.json(JSON.parse(cachedData));
    }

    const [result] = await StudentsMajorMinor.sequelize.query(
      "SELECT COUNT(DISTINCT major) AS total FROM app.studentsmajorminor WHERE major IS NOT NULL AND major NOT IN ('', 'N/A', '#N/A', 'null', 'NULL')",
      { type: QueryTypes.SELECT }
    );

    const totalCount = { total: parseInt(result.total) || 0 };
    await redisClient.setEx("majorCount", 600, JSON.stringify(totalCount));

    const io = getIo();
    io.emit("majorCountUpdated", totalCount);

    res.json(totalCount);
  } catch (error) {
    logger.error({ error: error.message }, "Error in getMajorCount");
    res.status(500).json({ message: "Failed to fetch Major count", error: error.message });
  }
};

// Get total unique Minor count
const getMinorCount = async (req, res) => {
  try {
    const cachedData = await redisClient.get("minorCount");
    if (cachedData) {
      logger.info("Serving minorCount from Redis cache");
      return res.json(JSON.parse(cachedData));
    }

    const [result] = await StudentsMajorMinor.sequelize.query(
      "SELECT COUNT(DISTINCT minor) AS total FROM app.studentsmajorminor WHERE minor IS NOT NULL AND minor NOT IN ('', 'N/A', '#N/A', 'null', 'NULL')",
      { type: QueryTypes.SELECT }
    );

    const totalCount = { total: parseInt(result.total) || 0 };
    await redisClient.setEx("minorCount", 600, JSON.stringify(totalCount));

    const io = getIo();
    io.emit("minorCountUpdated", totalCount);

    res.json(totalCount);
  } catch (error) {
    logger.error({ error: error.message }, "Error in getMinorCount");
    res.status(500).json({ message: "Failed to fetch Minor count", error: error.message });
  }
};

// Get Major-wise student distribution
const getMajorWiseDistribution = async (req, res) => {
  try {
    const cachedData = await redisClient.get("majorDistribution");
    if (cachedData) {
      logger.info("Serving majorDistribution from Redis cache");
      return res.json(JSON.parse(cachedData));
    }

    const distribution = await StudentsMajorMinor.sequelize.query(
      `SELECT major, COUNT(student_id) AS count 
       FROM app.studentsmajorminor 
       GROUP BY major 
       ORDER BY count DESC`,
      { type: QueryTypes.SELECT }
    );

    const formatLabel = (label) => {
      if (!label) return 'Undeclared Major';
      // Strip XML/Excel escape sequences and take only the first line if concatenated
      let strLabel = String(label).replace(/_x[0-9A-Fa-f]{4}_/g, '');
      if (strLabel.includes('\n') || strLabel.includes('\r')) {
          strLabel = strLabel.split(/[\r\n]+/)[0];
      }
      strLabel = strLabel.trim();
      if (strLabel === 'N/A' || strLabel === '#N/A' || strLabel === 'null' || strLabel === 'NULL' || strLabel === '') return 'Undeclared Major';
      return strLabel;
    };

    const formattedMap = distribution.reduce((acc, item) => {
      const label = formatLabel(item.major);
      acc[label] = (acc[label] || 0) + parseInt(item.count);
      return acc;
    }, {});

    const formatted = Object.entries(formattedMap)
      .map(([major, count]) => ({ major, count }))
      .sort((a, b) => b.count - a.count);

    await redisClient.setEx("majorDistribution", 600, JSON.stringify(formatted));
    res.json(formatted);
  } catch (error) {
    logger.error({ error: error.message }, "Error in getMajorWiseDistribution");
    res.status(500).json({ message: "Failed to fetch Major distribution", error: error.message });
  }
};

// Get Minor-wise student distribution
const getMinorWiseDistribution = async (req, res) => {
  try {
    const cachedData = await redisClient.get("minorDistribution");
    if (cachedData) {
      logger.info("Serving minorDistribution from Redis cache");
      return res.json(JSON.parse(cachedData));
    }

    const distribution = await StudentsMajorMinor.sequelize.query(
      `SELECT minor, COUNT(student_id) AS count 
       FROM app.studentsmajorminor 
       GROUP BY minor 
       ORDER BY count DESC`,
      { type: QueryTypes.SELECT }
    );

    const formatLabel = (label) => {
      if (!label) return 'Undeclared Minor';
      // Strip XML/Excel escape sequences and take only the first line if concatenated
      let strLabel = String(label).replace(/_x[0-9A-Fa-f]{4}_/g, '');
      if (strLabel.includes('\n') || strLabel.includes('\r')) {
          strLabel = strLabel.split(/[\r\n]+/)[0];
      }
      strLabel = strLabel.trim();
      if (strLabel === 'N/A' || strLabel === '#N/A' || strLabel === 'null' || strLabel === 'NULL' || strLabel === '') return 'Undeclared Minor';
      return strLabel;
    };

    const formattedMap = distribution.reduce((acc, item) => {
      const label = formatLabel(item.minor);
      acc[label] = (acc[label] || 0) + parseInt(item.count);
      return acc;
    }, {});

    const formatted = Object.entries(formattedMap)
      .map(([minor, count]) => ({ minor, count }))
      .sort((a, b) => b.count - a.count);

    await redisClient.setEx("minorDistribution", 600, JSON.stringify(formatted));
    res.json(formatted);
  } catch (error) {
    logger.error({ error: error.message }, "Error in getMinorWiseDistribution");
    res.status(500).json({ message: "Failed to fetch Minor distribution", error: error.message });
  }
};

// Get Trends Data (Major/Minor over Batches)
const getTrendsData = async (req, res) => {
  try {
    const { type, batchPrefix } = req.query;
    const column = type === "minor" ? "minor" : "major";
    const prefix = batchPrefix || "UG";

    const cachedKey = `trends:${type}:${prefix}`;
    const cachedData = await redisClient.get(cachedKey);
    if (cachedData) {
      logger.info(`Serving trends for ${type} and ${prefix} from Redis cache`);
      return res.json(JSON.parse(cachedData));
    }

    const rawData = await StudentsMajorMinor.sequelize.query(
      `SELECT batch, ${column}, COUNT(student_id) AS count 
       FROM app.studentsmajorminor 
       WHERE batch LIKE :prefix 
       GROUP BY batch, ${column} 
       ORDER BY batch ASC`,
      {
        replacements: { prefix: `${prefix}%` },
        type: QueryTypes.SELECT,
      }
    );

    const formatLabel = (label) => {
      const typeLabel = column === 'minor' ? 'Minor' : 'Major';
      if (!label) return `Undeclared ${typeLabel}`;
      // Strip XML/Excel escape sequences and take only the first line if concatenated
      let strLabel = String(label).replace(/_x[0-9A-Fa-f]{4}_/g, '');
      if (strLabel.includes('\n') || strLabel.includes('\r')) {
          strLabel = strLabel.split(/[\r\n]+/)[0];
      }
      strLabel = strLabel.trim();
      if (strLabel === 'N/A' || strLabel === '#N/A' || strLabel === 'null' || strLabel === 'NULL' || strLabel === '') return `Undeclared ${typeLabel}`;
      return strLabel;
    };

    const batches = [...new Set(rawData.map((item) => item.batch))].sort();
    const categoriesMap = rawData.reduce((acc, item) => {
      const label = formatLabel(item[column]);
      if (!acc[label]) acc[label] = {};
      acc[label][item.batch] = (acc[label][item.batch] || 0) + parseInt(item.count);
      return acc;
    }, {});

    const datasets = Object.entries(categoriesMap).map(([label, batchData]) => {
      const data = batches.map((batch) => batchData[batch] || 0);
      return {
        label,
        data,
      };
    });

    const result = { labels: batches, datasets };
    await redisClient.setEx(cachedKey, 600, JSON.stringify(result));
    res.json(result);
  } catch (error) {
    logger.error({ error: error.message }, "Error in getTrendsData");
    res.status(500).json({ message: "Failed to fetch trends data", error: error.message });
  }
};

module.exports = {
  getMajorCount,
  getMinorCount,
  getMajorWiseDistribution,
  getMinorWiseDistribution,
  getTrendsData,
};
