// server/controllers/sportsMasterClassSettingsController.js
const sequelize = require('../../../config/connection');
const SportsMasterClassRegistrationSettings = require('../../../models/SportsMasterClassRegistrationSettings');
const logger = require('../../../utils/logger');

/**
 * Helper to fetch settings row along with DB-computed helper function values.
 */
async function getSettingsWithStatus() {
  let settings = await SportsMasterClassRegistrationSettings.findByPk(1);
  if (!settings) {
    // Defensive seed if row 1 is missing
    settings = await SportsMasterClassRegistrationSettings.create({
      id: 1,
      opens_at: new Date('2000-01-01T00:00:00.000Z'),
      closes_at: new Date('2000-01-02T00:00:00.000Z'),
      regular_fee: 200.00,
      emergency_fee: 300.00,
      emergency_override_active: false,
    });
  }

  let isOpen = false;
  let currentFee = 200.00;

  try {
    const [results] = await sequelize.query(
      `SELECT app.fn_masterclass_registration_is_open() AS is_open,
              app.fn_masterclass_current_fee() AS current_fee`
    );
    if (results && results.length > 0) {
      isOpen = Boolean(results[0].is_open);
      currentFee = parseFloat(results[0].current_fee) || 200.00;
    }
  } catch (sqlErr) {
    logger.warn({ err: sqlErr.message }, 'Failed to query fn_masterclass_registration_is_open, using JS fallback');
    const now = new Date();
    isOpen = settings.emergency_override_active || (now >= new Date(settings.opens_at) && now <= new Date(settings.closes_at));
    currentFee = settings.emergency_override_active ? parseFloat(settings.emergency_fee) : parseFloat(settings.regular_fee);
  }

  return {
    ...settings.toJSON(),
    is_open: isOpen,
    current_fee: currentFee,
  };
}

const sportsMasterClassSettingsController = {
  /**
   * Get registration settings, current window status, and fee.
   */
  async getSettings(req, res) {
    try {
      const data = await getSettingsWithStatus();
      res.json({
        success: true,
        data,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in getSettings');
      res.status(500).json({ message: 'Error fetching settings', error: error.message });
    }
  },

  /**
   * Update registration window and fees.
   */
  async updateSettings(req, res) {
    try {
      const {
        opens_at,
        closes_at,
        regular_fee,
        emergency_fee,
      } = req.body;

      const user = req.user || {};
      const updated_by_user_id = user.userId || user.id || 0;
      const updated_by_username = user.username || user.employeeName || 'admin';

      let settings = await SportsMasterClassRegistrationSettings.findByPk(1);
      if (!settings) {
        return res.status(404).json({ message: 'Registration settings row not found' });
      }

      const newOpensAt = opens_at ? new Date(opens_at) : new Date(settings.opens_at);
      const newClosesAt = closes_at ? new Date(closes_at) : new Date(settings.closes_at);

      if (isNaN(newOpensAt.getTime()) || isNaN(newClosesAt.getTime())) {
        return res.status(400).json({ message: 'Invalid opens_at or closes_at date format' });
      }

      if (newClosesAt <= newOpensAt) {
        return res.status(400).json({ message: 'Registration window invalid: closes_at must be later than opens_at' });
      }

      await settings.update({
        opens_at: newOpensAt,
        closes_at: newClosesAt,
        regular_fee: regular_fee !== undefined ? parseFloat(regular_fee) : settings.regular_fee,
        emergency_fee: emergency_fee !== undefined ? parseFloat(emergency_fee) : settings.emergency_fee,
        updated_by_user_id,
        updated_by_username,
      });

      logger.info({ updated_by_username, opens_at: newOpensAt, closes_at: newClosesAt }, 'MasterClass settings updated');

      const data = await getSettingsWithStatus();
      res.json({
        success: true,
        data,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in updateSettings');
      res.status(500).json({ message: 'Error updating settings', error: error.message });
    }
  },

  /**
   * Toggle the immediate emergency override switch.
   */
  async toggleEmergencyOverride(req, res) {
    try {
      const { active, note } = req.body;

      if (typeof active !== 'boolean') {
        return res.status(400).json({ message: 'Field "active" must be a boolean (true/false)' });
      }

      const user = req.user || {};
      const userId = user.userId || user.id || 0;
      const username = user.username || user.employeeName || 'admin';

      let settings = await SportsMasterClassRegistrationSettings.findByPk(1);
      if (!settings) {
        return res.status(404).json({ message: 'Registration settings row not found' });
      }

      const updatePayload = {
        emergency_override_active: active,
        updated_by_user_id: userId,
        updated_by_username: username,
      };

      if (active) {
        updatePayload.emergency_activated_by_user_id = userId;
        updatePayload.emergency_activated_by_username = username;
        updatePayload.emergency_activated_at = new Date();
        if (note !== undefined) {
          updatePayload.emergency_override_note = note ? note.trim() : null;
        }
      } else {
        if (note !== undefined) {
          updatePayload.emergency_override_note = note ? note.trim() : null;
        }
      }

      await settings.update(updatePayload);

      logger.info(
        { active, username, note: updatePayload.emergency_override_note },
        'MasterClass emergency override status updated'
      );

      const data = await getSettingsWithStatus();
      res.json({
        success: true,
        data,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Error in toggleEmergencyOverride');
      res.status(500).json({ message: 'Error updating emergency override', error: error.message });
    }
  },
};

module.exports = sportsMasterClassSettingsController;
