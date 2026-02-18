const DegreeProgressAudit = require('./models/DegreeProgressAudit');
const { Op } = require('sequelize');

async function checkData() {
  try {
    const records = await DegreeProgressAudit.findAll({
      where: {
        pe_group_name: { [Op.iLike]: '%Sports Courses%' }
      },
      attributes: ['course_code', 'course_title'],
      limit: 20,
      raw: true
    });
    console.log('Sample Sports Records:');
    console.table(records);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

checkData();
