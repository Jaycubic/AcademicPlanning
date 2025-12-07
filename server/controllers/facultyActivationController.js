// controllers/facultyActivationController.js
const User = require('../models/User');
const Faculty = require('../models/Faculty');
const Role = require('../models/Role');
const bcrypt = require('bcrypt');
const { Op } = require('sequelize');
const redis = require('redis');
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();
async function getRoleId(roleName) {
  const cacheKey = `role_id:${roleName}`;
  let roleId = await redisClient.get(cacheKey);
  if (roleId !== null) {
    return parseInt(roleId);
  }
  const role = await Role.findOne({ where: { name: roleName } });
  if (!role) {
    throw new Error(`Role '${roleName}' not found`);
  }
  roleId = role.id;
  await redisClient.set(cacheKey, roleId, { EX: 3600 }); // Cache for 1 hour
  return roleId;
}
async function getVisitingPasswordHash() {
  const cacheKey = 'visiting_password_hash';
  let hash = await redisClient.get(cacheKey);
  if (hash !== null) {
    return hash;
  }
  hash = await bcrypt.hash('Flame@2026', 10);
  await redisClient.set(cacheKey, hash, { EX: 86400 }); // Cache for 24 hours
  return hash;
}
class FacultyActivationController {
  async createUserSafely(userData) {
    try {
      return await User.create(userData);
    } catch (createErr) {
      if (createErr.name === 'SequelizeUniqueConstraintError' && createErr.errors[0]?.path === 'id') {
        const maxId = await User.max('id');
        const nextId = (maxId || 0) + 1;
        const userWithId = { ...userData, id: nextId };
        return await User.create(userWithId);
      } else {
        throw createErr;
      }
    }
  }
  async activateFaculty(req, res) {
    try {
      const { id } = req.params;
      const faculty = await Faculty.findByPk(id);
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }
      const employeeId = parseInt(faculty.employee_id);
      if (isNaN(employeeId)) {
        return res.status(400).json({ message: 'Invalid employee_id: must be a valid integer' });
      }
      const isVisiting = faculty.designation === 'Visiting Faculty' && faculty.regular_visiting === 'V';
      const roleName = isVisiting ? 'Visiting Faculty' : 'Faculty';
      const roleId = await getRoleId(roleName);
      const department = isVisiting ? 'VISITING FACULTY' : 'FACULTY';
      const password = isVisiting ? await getVisitingPasswordHash() : null;
      const userData = {
        user_id: employeeId,
        username: faculty.name,
        email: faculty.email,
        department,
        password,
        is_active: true,
        role_id: roleId,
        created_at: new Date(),
        updated_at: new Date(),
      };
      const existingUser = await User.findOne({
        where: {
          [Op.or]: [
            { email: faculty.email },
            { user_id: employeeId },
          ],
        },
      });
      if (existingUser) {
        const updateData = { ...userData, updated_at: new Date() };
        await existingUser.update(updateData);
        const updatedUser = await User.findByPk(existingUser.id, {
          attributes: { exclude: ['password'] },
        });
        const json = updatedUser.toJSON();
        const mappedUser = {
          ...json,
          UserID: json.user_id,
          Department: json.department,
          isActive: json.is_active,
          roleId: json.role_id,
          createdAt: json.created_at,
          updatedAt: json.updated_at,
        };
        delete mappedUser.user_id;
        delete mappedUser.department;
        delete mappedUser.is_active;
        delete mappedUser.role_id;
        delete mappedUser.created_at;
        delete mappedUser.updated_at;
        delete mappedUser.access_token;
        delete mappedUser.refresh_token;
        delete mappedUser.expiry_date;
        delete mappedUser.two_fa_secret;
        delete mappedUser.two_fa_setup;
        delete mappedUser.verification_token;
        delete mappedUser.token_expires;
        return res.status(200).json({ message: 'Faculty user activated/updated successfully', user: mappedUser });
      }
      const user = await this.createUserSafely(userData);
      const createdUser = await User.findByPk(user.id, {
        attributes: { exclude: ['password'] },
      });
      const json = createdUser.toJSON();
      const mappedUser = {
        ...json,
        UserID: json.user_id,
        Department: json.department,
        isActive: json.is_active,
        roleId: json.role_id,
        createdAt: json.created_at,
        updatedAt: json.updated_at,
      };
      delete mappedUser.user_id;
      delete mappedUser.department;
      delete mappedUser.is_active;
      delete mappedUser.role_id;
      delete mappedUser.created_at;
      delete mappedUser.updated_at;
      delete mappedUser.access_token;
      delete mappedUser.refresh_token;
      delete mappedUser.expiry_date;
      delete mappedUser.two_fa_secret;
      delete mappedUser.two_fa_setup;
      delete mappedUser.verification_token;
      delete mappedUser.token_expires;
      res.status(201).json({ message: 'Faculty user activated successfully', user: mappedUser });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        const field = error.errors[0].path;
        return res.status(400).json({ message: `${field} already exists` });
      }
      console.error('Error activating faculty user:', error);
      res.status(500).json({ message: 'Error activating faculty user', error: error.message });
    }
  }
  async deactivateFaculty(req, res) {
    try {
      const { id } = req.params;
      const faculty = await Faculty.findByPk(id);
      if (!faculty) {
        return res.status(404).json({ message: 'Faculty not found' });
      }
      const employeeId = parseInt(faculty.employee_id);
      if (isNaN(employeeId)) {
        return res.status(400).json({ message: 'Invalid employee_id: must be a valid integer' });
      }
      const user = await User.findOne({ where: { user_id: employeeId } });
      if (!user) {
        return res.status(404).json({ message: 'User not found for this faculty' });
      }
      await user.destroy();
      res.json({ message: 'Faculty user deactivated successfully' });
    } catch (error) {
      console.error('Error deactivating faculty user:', error);
      res.status(500).json({ message: 'Error deactivating faculty user', error: error.message });
    }
  }
  async activateBulk(req, res) {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ message: 'Invalid or missing faculty IDs array' });
      }
      const faculties = await Faculty.findAll({ where: { id: { [Op.in]: ids } } });
      if (faculties.length !== ids.length) {
        return res.status(400).json({ message: 'Some faculty IDs not found' });
      }
      // Pre-fetch roles and password hash using Redis cache
      const facultyRoleId = await getRoleId('Faculty');
      const visitingRoleId = await getRoleId('Visiting Faculty');
      const visitingPasswordHash = await getVisitingPasswordHash();
      let createdCount = 0;
      let updatedCount = 0;
      const results = [];
      for (const faculty of faculties) {
        const employeeId = parseInt(faculty.employee_id);
        if (isNaN(employeeId)) {
          results.push({ facultyId: faculty.id, error: 'Invalid employee_id' });
          continue;
        }
        const isVisiting = faculty.designation === 'Visiting Faculty' && faculty.regular_visiting === 'V';
        const roleId = isVisiting ? visitingRoleId : facultyRoleId;
        const department = isVisiting ? 'VISITING FACULTY' : 'FACULTY';
        const password = isVisiting ? visitingPasswordHash : null;
        const userData = {
          user_id: employeeId,
          username: faculty.name,
          email: faculty.email,
          department,
          password,
          is_active: true,
          role_id: roleId,
          created_at: new Date(),
          updated_at: new Date(),
        };
        const existingUser = await User.findOne({
          where: {
            [Op.or]: [
              { email: faculty.email },
              { user_id: employeeId },
            ],
          },
        });
        if (existingUser) {
          const updateData = { ...userData, updated_at: new Date() };
          await existingUser.update(updateData);
          updatedCount++;
          results.push({ facultyId: faculty.id, status: 'updated' });
        } else {
          await this.createUserSafely(userData);
          createdCount++;
          results.push({ facultyId: faculty.id, status: 'created' });
        }
      }
      res.json({
        message: 'Bulk activation completed',
        created: createdCount,
        updated: updatedCount,
        total: createdCount + updatedCount,
        results,
      });
    } catch (error) {
      console.error('Error in bulk activation:', error);
      res.status(500).json({ message: 'Error in bulk activation', error: error.message });
    }
  }
  async deactivateBulk(req, res) {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ message: 'Invalid or missing faculty IDs array' });
      }
      const faculties = await Faculty.findAll({ where: { id: { [Op.in]: ids } } });
      if (faculties.length !== ids.length) {
        return res.status(400).json({ message: 'Some faculty IDs not found' });
      }
      const employeeIds = faculties
        .map(f => parseInt(f.employee_id))
        .filter(id => !isNaN(id));
      if (employeeIds.length === 0) {
        return res.json({ message: 'No valid users to deactivate', deleted: 0 });
      }
      const deletedCount = await User.destroy({
        where: { user_id: { [Op.in]: employeeIds } },
      });
      res.json({ message: 'Bulk deactivation completed', deleted: deletedCount });
    } catch (error) {
      console.error('Error in bulk deactivation:', error);
      res.status(500).json({ message: 'Error in bulk deactivation', error: error.message });
    }
  }
  async resetFaculty(req, res) {
    try {
      const { id } = req.params;
      // First deactivate
      await this.deactivateFacultyLogic(id);
      // Then activate
      const activateResult = await this.activateFacultyLogic(id);
      res.status(200).json({ message: 'Faculty user reset successfully', ...activateResult });
    } catch (error) {
      console.error('Error resetting faculty user:', error);
      res.status(500).json({ message: 'Error resetting faculty user', error: error.message });
    }
  }
  async resetBulk(req, res) {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ message: 'Invalid or missing faculty IDs array' });
      }
      // First bulk deactivate
      await this.deactivateBulkLogic(ids);
      // Then bulk activate
      const activateResult = await this.activateBulkLogic({ ids });
      res.json({
        message: 'Bulk reset completed',
        ...activateResult,
      });
    } catch (error) {
      console.error('Error in bulk reset:', error);
      res.status(500).json({ message: 'Error in bulk reset', error: error.message });
    }
  }
  // Internal methods to avoid duplication
  async deactivateFacultyLogic(facultyId) {
    const faculty = await Faculty.findByPk(facultyId);
    if (!faculty) throw new Error('Faculty not found');
    const employeeId = parseInt(faculty.employee_id);
    if (isNaN(employeeId)) throw new Error('Invalid employee_id');
    const user = await User.findOne({ where: { user_id: employeeId } });
    if (user) await user.destroy();
  }
  async activateFacultyLogic(facultyId) {
    const faculty = await Faculty.findByPk(facultyId);
    if (!faculty) throw new Error('Faculty not found');
    const employeeId = parseInt(faculty.employee_id);
    if (isNaN(employeeId)) throw new Error('Invalid employee_id');
    const isVisiting = faculty.designation === 'Visiting Faculty' && faculty.regular_visiting === 'V';
    const roleName = isVisiting ? 'Visiting Faculty' : 'Faculty';
    const roleId = await getRoleId(roleName);
    const department = isVisiting ? 'VISITING FACULTY' : 'FACULTY';
    const password = isVisiting ? await getVisitingPasswordHash() : null;
    const userData = {
      user_id: employeeId,
      username: faculty.name,
      email: faculty.email,
      department,
      password,
      is_active: true,
      role_id: roleId,
      created_at: new Date(),
      updated_at: new Date(),
    };
    const existingUser = await User.findOne({
      where: {
        [Op.or]: [
          { email: faculty.email },
          { user_id: employeeId },
        ],
      },
    });
    if (existingUser) {
      const updateData = { ...userData, updated_at: new Date() };
      await existingUser.update(updateData);
      const updatedUser = await User.findByPk(existingUser.id, { attributes: { exclude: ['password'] } });
      const json = updatedUser.toJSON();
      const mappedUser = {
        ...json,
        UserID: json.user_id,
        Department: json.department,
        isActive: json.is_active,
        roleId: json.role_id,
        createdAt: json.created_at,
        updatedAt: json.updated_at,
      };
      delete mappedUser.user_id;
      delete mappedUser.department;
      delete mappedUser.is_active;
      delete mappedUser.role_id;
      delete mappedUser.created_at;
      delete mappedUser.updated_at;
      delete mappedUser.access_token;
      delete mappedUser.refresh_token;
      delete mappedUser.expiry_date;
      delete mappedUser.two_fa_secret;
      delete mappedUser.two_fa_setup;
      delete mappedUser.verification_token;
      delete mappedUser.token_expires;
      return { status: 'updated', user: mappedUser };
    }
    const user = await this.createUserSafely(userData);
    const createdUser = await User.findByPk(user.id, { attributes: { exclude: ['password'] } });
    const json = createdUser.toJSON();
    const mappedUser = {
      ...json,
      UserID: json.user_id,
      Department: json.department,
      isActive: json.is_active,
      roleId: json.role_id,
      createdAt: json.created_at,
      updatedAt: json.updated_at,
    };
    delete mappedUser.user_id;
    delete mappedUser.department;
    delete mappedUser.is_active;
    delete mappedUser.role_id;
    delete mappedUser.created_at;
    delete mappedUser.updated_at;
    delete mappedUser.access_token;
    delete mappedUser.refresh_token;
    delete mappedUser.expiry_date;
    delete mappedUser.two_fa_secret;
    delete mappedUser.two_fa_setup;
    delete mappedUser.verification_token;
    delete mappedUser.token_expires;
    return { status: 'created', user: mappedUser };
  }
  async deactivateBulkLogic(facultyIds) {
    const faculties = await Faculty.findAll({ where: { id: { [Op.in]: facultyIds } } });
    const employeeIds = faculties
      .map(f => parseInt(f.employee_id))
      .filter(id => !isNaN(id));
    if (employeeIds.length > 0) {
      await User.destroy({ where: { user_id: { [Op.in]: employeeIds } } });
    }
  }
  async activateBulkLogic(body) {
    const { ids } = body;
    const faculties = await Faculty.findAll({ where: { id: { [Op.in]: ids } } });
    // Pre-fetch roles and password hash using Redis cache
    const facultyRoleId = await getRoleId('Faculty');
    const visitingRoleId = await getRoleId('Visiting Faculty');
    const visitingPasswordHash = await getVisitingPasswordHash();
    let createdCount = 0;
    let updatedCount = 0;
    const results = [];
    for (const faculty of faculties) {
      try {
        const employeeId = parseInt(faculty.employee_id);
        if (isNaN(employeeId)) {
          results.push({ facultyId: faculty.id, error: 'Invalid employee_id' });
          continue;
        }
        const isVisiting = faculty.designation === 'Visiting Faculty' && faculty.regular_visiting === 'V';
        const roleId = isVisiting ? visitingRoleId : facultyRoleId;
        const department = isVisiting ? 'VISITING FACULTY' : 'FACULTY';
        const password = isVisiting ? visitingPasswordHash : null;
        const userData = {
          user_id: employeeId,
          username: faculty.name,
          email: faculty.email,
          department,
          password,
          is_active: true,
          role_id: roleId,
          created_at: new Date(),
          updated_at: new Date(),
        };
        const existingUser = await User.findOne({
          where: {
            [Op.or]: [
              { email: faculty.email },
              { user_id: employeeId },
            ],
          },
        });
        if (existingUser) {
          const updateData = { ...userData, updated_at: new Date() };
          await existingUser.update(updateData);
          updatedCount++;
          results.push({ facultyId: faculty.id, status: 'updated' });
        } else {
          await this.createUserSafely(userData);
          createdCount++;
          results.push({ facultyId: faculty.id, status: 'created' });
        }
      } catch (err) {
        results.push({ facultyId: faculty.id, error: err.message });
      }
    }
    return {
      created: createdCount,
      updated: updatedCount,
      total: createdCount + updatedCount,
      results,
    };
  }
}
const controller = new FacultyActivationController();
module.exports = controller;