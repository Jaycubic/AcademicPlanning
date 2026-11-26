const DegreeProgressAudit = require('./models/DegreeProgressAudit');
const sequelize = require('./config/connection');

async function check() {
  try {
    const records = await DegreeProgressAudit.findAll({
      where: {
        discipline_req_shortname: { [require('sequelize').Op.in]: ['MjCo', 'MjEl', 'MnCo', 'MnEl'] }
      },
      limit: 10,
      raw: true
    });
    console.log('Sample Specialization Records:');
    records.forEach(r => {
      console.log(`Student: ${r.student_id}, Major: ${r.major}, Group: ${r.pe_group_name}, Shortname: ${r.discipline_req_shortname}, Credits: ${r.course_credits_earned}`);
    });

    const groups = await DegreeProgressAudit.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('pe_group_name')), 'group']],
      raw: true
    });
    console.log('Distinct PE Groups:', groups.map(g => g.group));

    const shortnames = await DegreeProgressAudit.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('discipline_req_shortname')), 'sn']],
      raw: true
    });
    console.log('Distinct Shortnames:', shortnames.map(s => s.sn));

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await sequelize.close();
  }
}

check();
