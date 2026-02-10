const socketIo = require("socket.io");
const redis = require("redis");
const Y = require("yjs");
const { YSocketIO } = require("y-socket.io/dist/server");
const { YjsDocument } = require("./models");
const logger = require("./utils/logger");
const { initAuditManager } = require("./utils/AuditManager");
require("dotenv").config();

// Create and connect Redis client
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on("error", (err) => logger.error("Redis Client Error:", err));
redisClient.connect();

// We’ll store the Socket.IO instance here once we initialize it.
let ioInstance = null;

// Persistence for Yjs using Sequelize
const persistence = {
  bindState: async (docName, ydoc) => {
    try {
      const persistedDoc = await YjsDocument.findByPk(docName);
      if (persistedDoc && persistedDoc.update && persistedDoc.update.length > 0) {
        try {
          Y.applyUpdate(ydoc, persistedDoc.update);
          logger.info({ docName }, "Successfully applied persisted Yjs update");
        } catch (applyErr) {
          logger.error({ docName, err: applyErr.message }, "Corrupted Yjs update in DB - clearing record to reset");
          // Self-healing: Delete the corrupted document so it doesn't break future restarts
          await YjsDocument.destroy({ where: { name: docName } });
        }
      }
    } catch (err) {
      logger.error({ docName, err }, "Error binding Yjs state from DB");
    }

    ydoc.on("update", async (update) => {
      try {
        const currentUpdate = Y.encodeStateAsUpdate(ydoc);
        await YjsDocument.upsert({
          name: docName,
          update: Buffer.from(currentUpdate),
        });
      } catch (err) {
        logger.error({ docName, err }, "Error persisting Yjs update to DB");
      }
    });
  },
};

/**
 * Call this from your `app.js` after creating the HTTPS server.
 * This attaches Socket.IO to the server and also populates `ioInstance`.
 */
function setupSocket(server) {
  // Initialize Socket.IO and store it in module scope
  const io = socketIo(server, {
    cors: {
      origin: "https://flameprogramoffice.in:3030", // Consider moving this to env
      methods: ["GET", "POST"],
    },
  });

  // Initialize YSocketIO
  const ysocket = new YSocketIO(io, {
    // GC enabled for production performance
    gc: true,
  });

  // Bind persistence to ysocket
  ysocket.on("document-loaded", (ydoc) => {
    persistence.bindState(ydoc.name, ydoc);
  });

  ysocket.initialize();

  // Initialize AuditManager with a specific global document
  // Use a fallback to ensure the document exists even if no client has connected yet
  let auditDoc = ysocket.documents.get("audit-tracker");
  if (!auditDoc) {
    auditDoc = new Y.Doc();
    ysocket.documents.set("audit-tracker", auditDoc);
  }

  initAuditManager(auditDoc);
  // Ensure the audit-tracker is persisted
  persistence.bindState("audit-tracker", auditDoc);

  io.on("connection", async (socket) => {
    logger.info({ socketId: socket.id }, "A user connected");

    // Immediately fetch all cached data from Redis (if any) and emit to this new client.
    const getCachedData = async () => {
      return {
        totalStudentCount:
          JSON.parse(await redisClient.get("totalStudentCount")) || { total: 0 },
        genderBatchCount:
          JSON.parse(await redisClient.get("genderBatchCount")) || {
            data: [],
            grandTotal: {},
          },
        majorCount:
          JSON.parse(await redisClient.get("majorCount")) || { total: 0 },
        minorCount:
          JSON.parse(await redisClient.get("minorCount")) || { total: 0 },
        majorDistribution:
          JSON.parse(await redisClient.get("majorDistribution")) || [],
        minorDistribution:
          JSON.parse(await redisClient.get("minorDistribution")) || [],
        inOutCount: JSON.parse(await redisClient.get("inOutCount")) || [],
        inOutBatchCount:
          JSON.parse(await redisClient.get("inOutBatchCount")) || {
            data: [],
            grandTotal: {},
          },
      };
    };

    let cachedData = await getCachedData();
    logger.info({ socketId: socket.id, dataKeys: Object.keys(cachedData) }, "Emitting cached data");
    socket.emit("updateData", cachedData);

    // Relay any client requestData back to them
    socket.on("requestData", async () => {
      const freshCachedData = await getCachedData();
      socket.emit("updateData", freshCachedData);
    });

    // --- NEW: Listen for grabGesture from any client, broadcast to all ---
    socket.on("grabGesture", (payload) => {
      logger.info({ socketId: socket.id }, "Received grabGesture");
      // Forward to everyone (including sender)
      io.emit("grabGesture", payload);
    });

    // Clean up on disconnect
    socket.on("disconnect", () => {
      logger.info({ socketId: socket.id }, "User disconnected");
    });
  });

  // Store the `io` instance for later use (in controllers)
  ioInstance = io;
  return io;
}

/**
 * After setupSocket(server) has been called, any controller can do:
 *    const { getIo } = require("../socket");
 *    const io = getIo();
 *    io.emit(...); // etc.
 */
function getIo() {
  if (!ioInstance) {
    throw new Error(
      "Socket.IO has not been initialized yet. Did you forget to call setupSocket(server)?"
    );
  }
  return ioInstance;
}

module.exports = {
  setupSocket,
  getIo,
};
