// server/utils/AuditManager.js
const logger = require('./logger');

/**
 * AuditManager handles distributed locking and progress tracking for auditing jobs.
 * It uses a shared Yjs document to ensure only one audit runs per type/batch.
 */
class AuditManager {
  constructor(ydoc) {
    if (!ydoc) {
      throw new Error("AuditManager: Y.Doc is required for initialization.");
    }
    this.ydoc = ydoc;
    // Map to store running audits: { 'type:batch': { startTime, userId } }
    this.locks = ydoc.getMap('auditLocks');
    // Map to store progress: { 'type:batch': percent }
    this.progress = ydoc.getMap('auditProgress');
  }

  /**
   * Acquire a lock for an audit.
   * @param {string} type - e.g., 'CGPA', 'UOK', 'SPORTS'
   * @param {string} batch - e.g., 'UG2024'
   * @returns {boolean} - True if lock acquired, false if already locked
   */
  acquireLock(type, batch) {
    const key = `${type}:${batch}`;
    if (this.locks.has(key)) {
      const lockInfo = this.locks.get(key);
      logger.warn({ key, lockInfo }, "Audit lock already exists");
      return false;
    }

    this.locks.set(key, {
      startTime: new Date().toISOString(),
      acquired: true
    });
    
    this.progress.set(key, 0);
    logger.info({ key }, "Audit lock acquired");
    return true;
  }

  /**
   * Update the progress of a running audit.
   * @param {string} type 
   * @param {string} batch 
   * @param {number} percent - 0 to 100
   */
  updateProgress(type, batch, percent) {
    const key = `${type}:${batch}`;
    this.progress.set(key, Math.round(percent));
  }

  /**
   * Release a lock after audit completion or failure.
   * @param {string} type 
   * @param {string} batch 
   */
  releaseLock(type, batch) {
    const key = `${type}:${batch}`;
    this.locks.delete(key);
    this.progress.delete(key);
    logger.info({ key }, "Audit lock released");
  }

  /**
   * Check if an audit is currently running.
   * @param {string} type 
   * @param {string} batch 
   * @returns {boolean}
   */
  isLocked(type, batch) {
    const key = `${type}:${batch}`;
    return this.locks.has(key);
  }
}

// Singleton instance to be initialized in socket.js
let auditManagerInstance = null;

module.exports = {
  AuditManager,
  initAuditManager: (ydoc) => {
    if (!auditManagerInstance) {
      auditManagerInstance = new AuditManager(ydoc);
    }
    return auditManagerInstance;
  },
  getAuditManager: () => {
    if (!auditManagerInstance) {
      throw new Error("AuditManager not initialized. Call initAuditManager first.");
    }
    return auditManagerInstance;
  }
};