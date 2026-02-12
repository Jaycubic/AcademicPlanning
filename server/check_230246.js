
const sequelize = require('./config/connection');
const DegreeProgressAudit = require('./models/DegreeProgressAudit');

async function checkData() {
    try {
        await sequelize.authenticate();
        console.log('Connection has been established successfully.');
        
        const records = await DegreeProgressAudit.findAll({
            where: { student_id: '230246' },
            attributes: ['major', 'minor', 'course_code'],
            raw: true
        });
        
        console.log('Records for 230246:');
        records.forEach((r, i) => {
            console.log(`${i}: Major: "${r.major}", Minor: "${r.minor}", Course: "${r.course_code}"`);
        });
        
        process.exit(0);
    } catch (error) {
        console.error('Unable to connect to the database:', error);
        process.exit(1);
    }
}

checkData();
