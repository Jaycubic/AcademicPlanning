// server/controllers/sectionCodingController.js
const SectionCoding = require('../../../models/SectionCoding');

const sectionCodingController = {
  async getAllSectionCodings(req, res) {
    try {
      const sectionCodings = await SectionCoding.findAll();
      res.json(sectionCodings);
    } catch (error) {
      console.error('Error fetching section codings:', error);
      res.status(500).json({ message: 'Error fetching section codings', error: error.message });
    }
  },

  async createSectionCoding(req, res) {
    try {
      const { code, section_alphabet } = req.body;
      if (!code || !section_alphabet) {
        return res.status(400).json({ message: 'Missing required fields: code, section_alphabet' });
      }
      const existingSectionCoding = await SectionCoding.findOne({ where: { code } });
      if (existingSectionCoding) {
        return res.status(400).json({ message: 'Section coding code already exists' });
      }
      const newSectionCoding = await SectionCoding.create({
        code,
        section_alphabet,
      });
      res.status(201).json({ message: 'Section coding created successfully', sectionCoding: newSectionCoding });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'Section coding code already exists' });
      }
      console.error('Error creating section coding:', error);
      res.status(500).json({ message: 'Error creating section coding', error: error.message });
    }
  },

  async getSectionCodingById(req, res) {
    try {
      const { id } = req.params;
      const sectionCoding = await SectionCoding.findByPk(id);
      if (!sectionCoding) {
        return res.status(404).json({ message: 'Section coding not found' });
      }
      res.json(sectionCoding);
    } catch (error) {
      console.error('Error fetching section coding:', error);
      res.status(500).json({ message: 'Error fetching section coding', error: error.message });
    }
  },

  async updateSectionCoding(req, res) {
    try {
      const { id } = req.params;
      const { code, section_alphabet } = req.body;
      const sectionCoding = await SectionCoding.findByPk(id);
      if (!sectionCoding) {
        return res.status(404).json({ message: 'Section coding not found' });
      }
      const updateData = {};
      if (code !== undefined) updateData.code = code;
      if (section_alphabet !== undefined) updateData.section_alphabet = section_alphabet;
      await sectionCoding.update(updateData);
      res.json({ message: 'Section coding updated successfully', sectionCoding });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({ message: 'Section coding code already exists' });
      }
      console.error('Error updating section coding:', error);
      res.status(500).json({ message: 'Error updating section coding', error: error.message });
    }
  },

  async deleteSectionCoding(req, res) {
    try {
      const { id } = req.params;
      const sectionCoding = await SectionCoding.findByPk(id);
      if (!sectionCoding) {
        return res.status(404).json({ message: 'Section coding not found' });
      }
      await sectionCoding.destroy();
      res.json({ message: 'Section coding deleted successfully' });
    } catch (error) {
      console.error('Error deleting section coding:', error);
      res.status(500).json({ message: 'Error deleting section coding', error: error.message });
    }
  },
};

module.exports = sectionCodingController;