const sequelize = require('../config/connection');
const User = require('./User');
const Role = require('./Role');
const RoleSetting = require('./RoleSetting');

// Define associations
User.belongsTo(Role, {
  foreignKey: 'role_id',
  onUpdate: 'NO ACTION',
  onDelete: 'SET NULL',
});

Role.hasMany(User, {
  foreignKey: 'role_id',
  onUpdate: 'NO ACTION',
  onDelete: 'SET NULL',
});

RoleSetting.belongsTo(Role, {
  foreignKey: 'role_id',
  onUpdate: 'NO ACTION',
  onDelete: 'CASCADE',
});

Role.hasMany(RoleSetting, {
  foreignKey: 'role_id',
  onUpdate: 'NO ACTION',
  onDelete: 'CASCADE',
});

// Function to seed default roles and settings
async function seedDefaults() {
  try {
    // Sync models (alter in development, force: false in production)
    await sequelize.sync({ alter: process.env.NODE_ENV === 'development' });

    // Seed default roles
    await Role.upsert({
      id: 1,
      name: 'admin',
      permissions: JSON.stringify({}), // Replace with actual permissions if needed
      description: 'Administrator role',
      created_at: new Date(),
      updated_at: new Date()
    });

    await Role.upsert({
      id: 2,
      name: 'user',
      permissions: JSON.stringify({}),
      description: 'Regular user role',
      created_at: new Date(),
      updated_at: new Date()
    });

    // Seed default role settings (example for 2FA)
    await RoleSetting.upsert({
      role_id: 1,
      setting_key: '2fa_enabled',
      setting_value: 'true' // or 'false' based on your needs
    });

    await RoleSetting.upsert({
      role_id: 2,
      setting_key: '2fa_enabled',
      setting_value: 'false'
    });

    console.log('Default roles and settings seeded successfully.');
  } catch (error) {
    console.error('Error seeding defaults:', error);
  }
}

// Run seeding automatically on startup
seedDefaults();

// Export the sequelize instance and models
module.exports = {
  sequelize,
  User,
  Role,
  RoleSetting,
};