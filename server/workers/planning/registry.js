// server/workers/planning/registry.js
'use strict';

const fs = require('fs');
const path = require('path');

const handlers = new Map();

/**
 * Registers a handler for a planning job type.
 * @param {string} type - job type name (e.g. 'DEMAND_RUN', 'SECTIONING_RUN')
 * @param {Function} handler - async (job) => result
 */
function register(type, handler) {
  if (typeof handler !== 'function') {
    throw new Error(`Handler for ${type} must be a function`);
  }
  handlers.set(type, handler);
}

// Auto-discover and require all *Handler.js files in this directory
function loadHandlers() {
  const dir = __dirname;
  const files = fs.readdirSync(dir);

  for (const file of files) {
    if (file.endsWith('Handler.js')) {
      try {
        require(path.join(dir, file));
      } catch (err) {
        console.error(`[Planning Worker Registry] Failed to load handler ${file}:`, err.message);
      }
    }
  }
}

// Attach exports BEFORE loading handlers so that handler files can
// require('./registry').register without hitting an empty circular ref.
exports.handlers = handlers;
exports.register = register;
exports.loadHandlers = loadHandlers;

// Now auto-discover handlers — they can safely access exports.register
loadHandlers();

console.log(`[planning] handlers: ${Array.from(handlers.keys()).join(', ')}`);

