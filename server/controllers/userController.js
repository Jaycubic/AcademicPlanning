const { User, Role } = require('../models');
const bcrypt = require('bcrypt');
const { Op } = require('sequelize');

const userController = {
  async getAllUsers(req, res) {
    try {
      const users = await User.findAll({
        include: [{ model: Role, attributes: ['name', 'permissions'] }],
        attributes: { exclude: ['password'] },
      });
      const mappedUsers = users.map(u => {
        const json = u.toJSON();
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
        return mappedUser;
      });
      res.json(mappedUsers);
    } catch (error) {
      res.status(500).json({ message: 'Error fetching users', error: error.message });
    }
  },

  async createUser(req, res) {
    try {
      const { employeeCode, employeeName, department, username, email, password, roleId } = req.body;
      // Basic required fields check
      if (!employeeCode || !username || !email || !roleId) {
        return res.status(400).json({ message: 'Missing required fields' });
      }
      const role = await Role.findByPk(roleId);
      if (!role) {
        return res.status(400).json({ message: 'Invalid role ID' });
      }
      // Password is mandatory for all roles except 'rc'
      if (role.name.toLowerCase() !== 'rc' && !password) {
        return res.status(400).json({ message: 'Password is required for this role. Please provide a password.' });
      }
      const userData = {
        user_id: parseInt(employeeCode),
        username,
        email,
        department: department,
        is_active: true,
        role_id: roleId,
        created_at: new Date(),
        updated_at: new Date()
      };
      if (password) {
        userData.password = await bcrypt.hash(password, 10);
      } else {
        userData.password = null;
      }
      const existingUser = await User.findOne({
        where: {
          [Op.or]: [
            { email: email },
            { user_id: parseInt(employeeCode) }
          ]
        }
      });
      if (existingUser) {
        const updateData = { ...userData, updated_at: new Date() };
        await existingUser.update(updateData);
        const updatedUser = await User.findByPk(existingUser.id, {
          include: [{ model: Role, attributes: ['name', 'permissions'] }],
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
        return res.status(200).json({ message: 'User updated successfully', user: mappedUser });
      }
      const user = await User.create(userData);
      const createdUser = await User.findByPk(user.id, {
        include: [{ model: Role, attributes: ['name', 'permissions'] }],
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
      res.status(201).json({ message: 'User created successfully', user: mappedUser });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        const field = error.errors[0].path;
        return res.status(400).json({ message: `${field} already exists` });
      }
      console.error('Error creating user:', error);
      res.status(500).json({ message: 'Error creating user', error: error.message });
    }
  },

  async getUserById(req, res) {
    try {
      const { id } = req.params;
      const user = await User.findByPk(id, {
        include: [{ model: Role, attributes: ['name', 'permissions'] }],
        attributes: { exclude: ['password'] },
      });
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const json = user.toJSON();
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
      res.json(mappedUser);
    } catch (error) {
      res.status(500).json({ message: 'Error fetching user', error: error.message });
    }
  },

  async updateUserRole(req, res) {
    try {
      const { id } = req.params;
      const { roleId } = req.body;
      const user = await User.findByPk(id);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const role = await Role.findByPk(roleId);
      if (!role) {
        return res.status(404).json({ message: 'Role not found' });
      }
      await user.update({ role_id: roleId, updated_at: new Date() });
      res.json({ message: 'User role updated successfully' });
    } catch (error) {
      res.status(500).json({ message: 'Error updating user role', error: error.message });
    }
  },

  async updateUser(req, res) {
    try {
      const { id } = req.params;
      const { UserID, username, email, Department, isActive, roleId, password } = req.body;
      const user = await User.findByPk(id);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      let finalRoleId = roleId || user.role_id;
      const role = await Role.findByPk(finalRoleId);
      if (!role) {
        return res.status(400).json({ message: 'Invalid role ID' });
      }
      const updateData = {
        user_id: UserID || user.user_id,
        username: username || user.username,
        email: email || user.email,
        department: Department || user.department,
        is_active: isActive !== undefined ? isActive : user.is_active,
        role_id: finalRoleId,
        updated_at: new Date()
      };
      if (password) {
        updateData.password = await bcrypt.hash(password, 10);
      }
      await user.update(updateData);
      const updatedUser = await User.findByPk(id, {
        include: [{ model: Role, attributes: ['name', 'permissions'] }],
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
      res.json({ message: 'User updated successfully', user: mappedUser });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        const field = error.errors[0].path;
        return res.status(400).json({ message: `${field} already exists` });
      }
      console.error('Error updating user:', error);
      res.status(500).json({ message: 'Error updating user', error: error.message });
    }
  },

  async deleteUser(req, res) {
    try {
      const { id } = req.params;
      const user = await User.findByPk(id);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      await user.destroy();
      res.json({ message: 'User deleted successfully' });
    } catch (error) {
      console.error('Error deleting user:', error);
      res.status(500).json({ message: 'Error deleting user', error: error.message });
    }
  },

  async getRCUsernames(req, res) {
    try {
      const rcRole = await Role.findOne({ where: { name: 'RC' } });
      if (!rcRole) {
        return res.status(404).json({ message: 'Role RC not found' });
      }
      const rcUsers = await User.findAll({
        where: { role_id: rcRole.id },
        attributes: ['username']
      });
      res.json(rcUsers.map(user => user.username));
    } catch (error) {
      res.status(500).json({ message: 'Error fetching RC usernames', error: error.message });
    }
  }
};

module.exports = userController;