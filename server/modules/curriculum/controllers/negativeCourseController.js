// server/controllers/negativeCourseController.js
const { Op, fn, col } = require('sequelize');
const NegativePrerequisite = require('../../../models/NegativePrerequisite');
const { importNegativeCourseData } = require('./importNegativeCourseController');

const negativeCourseController = {
    async getAllNegativeCourses(req, res) {
        try {
            const page = parseInt(req.query.page) || 1;
            const limit = parseInt(req.query.limit) || 100;
            const offset = (page - 1) * limit;
            const search = req.query.search || '';
            const sortField = req.query.sortField || 'id';
            const sortDir = req.query.sortDir || 'ASC';

            const filters = {};
            if (search) {
                filters[Op.or] = [
                    { batch: { [Op.iLike]: `%${search}%` } },
                    { major: { [Op.iLike]: `%${search}%` } },
                    { minor: { [Op.iLike]: `%${search}%` } },
                    { course_code: { [Op.iLike]: `%${search}%` } },
                    { negative_prerequisites: { [Op.iLike]: `%${search}%` } },
                ];
            }

            const columns = ['batch', 'major', 'minor', 'course_code', 'negative_prerequisites'];
            for (const column of columns) {
                if (req.query[column]) {
                    const vals = req.query[column].split(',');
                    const nonEmpty = vals.filter(v => v !== '');
                    const hasBlank = vals.includes('');
                    const colFilter = [];
                    if (nonEmpty.length > 0) colFilter.push({ [Op.in]: nonEmpty });
                    if (hasBlank) colFilter.push({ [Op.is]: null });
                    if (colFilter.length > 0) filters[column] = { [Op.or]: colFilter };
                }
            }

            const { count, rows } = await NegativePrerequisite.findAndCountAll({
                where: filters,
                limit,
                offset,
                order: [[sortField, sortDir]],
            });

            res.json({
                data: rows,
                total: count,
                page,
                pages: Math.ceil(count / limit),
            });
        } catch (error) {
            console.error('Error fetching negative courses:', error);
            res.status(500).json({ message: 'Error fetching negative courses', error: error.message });
        }
    },

    async getUnique(req, res) {
        try {
            const { column } = req.query;
            const search = req.query.search || '';
            const allowedColumns = ['batch', 'major', 'minor', 'course_code', 'negative_prerequisites'];
            if (!allowedColumns.includes(column)) {
                return res.status(400).json({ message: 'Invalid column' });
            }

            const where = { [column]: { [Op.not]: null } };
            if (search) where[column][Op.iLike] = `%${search}%`;

            const values = await NegativePrerequisite.findAll({
                attributes: [[fn('DISTINCT', col(column)), column]],
                where,
                order: [[column, 'ASC']],
                raw: true,
            });

            const unique = values.map(v => v[column]).filter(val => val !== '');
            res.json(unique);
        } catch (error) {
            console.error('Error fetching unique values:', error);
            res.status(500).json({ message: 'Error fetching unique values', error: error.message });
        }
    },

    async create(req, res) {
        try {
            const { batch, major, minor, course_code, negative_prerequisites } = req.body;
            if (!batch) return res.status(400).json({ message: 'Batch is required' });
            if (!String(major || '').trim() && !String(minor || '').trim()) {
                return res.status(400).json({ message: 'A negative prerequisite must name a Major, a Minor, or both' });
            }

            const mainCode = (course_code || '').trim().toUpperCase();
            const newItem = await NegativePrerequisite.create({
                batch,
                major: major || null,
                minor: minor || null,
                course_code: mainCode,
                negative_prerequisites,
            });

            // Automatically create or update reciprocal (vice-versa) records
            const conflicts = (negative_prerequisites || '').split(/[,/]/).map(c => c.trim().toUpperCase()).filter(Boolean);
            for (const conflict of conflicts) {
                if (conflict === mainCode) continue;
                const existing = await NegativePrerequisite.findOne({
                    where: {
                        batch,
                        major: major || null,
                        minor: minor || null,
                        course_code: conflict,
                    },
                });
                if (existing) {
                    const currentCodes = (existing.negative_prerequisites || '').split(/[,/]/).map(c => c.trim().toUpperCase()).filter(Boolean);
                    if (!currentCodes.includes(mainCode)) {
                        currentCodes.push(mainCode);
                        await existing.update({ negative_prerequisites: currentCodes.join(', ') });
                    }
                } else {
                    await NegativePrerequisite.create({
                        batch,
                        major: major || null,
                        minor: minor || null,
                        course_code: conflict,
                        negative_prerequisites: mainCode,
                    });
                }
            }

            res.status(201).json({ message: 'Negative prerequisite created successfully', data: newItem });
        } catch (error) {
            console.error('Error creating negative course:', error);
            res.status(500).json({ message: 'Error creating negative course', error: error.message });
        }
    },

    async update(req, res) {
        try {
            const { id } = req.params;
            const item = await NegativePrerequisite.findByPk(id);
            if (!item) return res.status(404).json({ message: 'Not found' });

            await item.update(req.body);
            res.json({ message: 'Updated successfully', data: item });
        } catch (error) {
            console.error('Error updating negative course:', error);
            res.status(500).json({ message: 'Error updating negative course', error: error.message });
        }
    },

    async delete(req, res) {
        try {
            const { id } = req.params;
            const item = await NegativePrerequisite.findByPk(id);
            if (!item) return res.status(404).json({ message: 'Not found' });

            await item.destroy();
            res.json({ message: 'Deleted successfully' });
        } catch (error) {
            console.error('Error deleting negative course:', error);
            res.status(500).json({ message: 'Error deleting negative course', error: error.message });
        }
    },

    async importFromSheet(req, res) {
        try {
            const response = await importNegativeCourseData();
            if (response.success) {
                res.json({ message: response.message });
            } else {
                res.status(400).json({ message: response.message });
            }
        } catch (error) {
            console.error('Error importing from sheet:', error);
            res.status(500).json({ message: 'Error importing from sheet', error: error.message });
        }
    },
};

module.exports = negativeCourseController;
