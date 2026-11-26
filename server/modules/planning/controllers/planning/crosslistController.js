// server/controllers/planning/crosslistController.js
'use strict';

const crosslistService = require('../../../../service/planning/crosslist/crosslistService');

const crosslistController = {
  async listRules(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await crosslistService.listRules(cycleId, req.query);
      return res.json({ data: result });
    } catch (err) {
      console.error('[crosslistController.listRules]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async createRule(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const rule = await crosslistService.createRule(cycleId, req.body, req.user);
      return res.status(201).json({ data: rule });
    } catch (err) {
      console.error('[crosslistController.createRule]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async updateRule(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const ruleId = parseInt(req.params.ruleId, 10);
      const rule = await crosslistService.updateRule(cycleId, ruleId, req.body, req.user);
      return res.json({ data: rule });
    } catch (err) {
      console.error('[crosslistController.updateRule]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async bulkSetStatus(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const { ruleIds, status } = req.body;
      const result = await crosslistService.bulkSetStatus(cycleId, ruleIds, status, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[crosslistController.bulkSetStatus]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async snapshot(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const { scopeBatches } = req.body || {};
      const result = await crosslistService.snapshotFromMaster(cycleId, scopeBatches, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[crosslistController.snapshot]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async pullMaster(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await crosslistService.pullFreshMaster(cycleId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[crosslistController.pullMaster]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async impact(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await crosslistService.impactPreview(cycleId, req.body);
      return res.json({ data: result });
    } catch (err) {
      console.error('[crosslistController.impact]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },
};

module.exports = crosslistController;
