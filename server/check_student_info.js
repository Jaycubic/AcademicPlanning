
const sequelize = require('./config/connection');
const StudentsMajorMinor = require('./models/StudentsMajorMinor');

async function checkData() {
    try {
        await sequelize.authenticate();
        console.log('Connection has been established successfully.');
        
        const student = await StudentsMajorMinor.findOne({
            where: { student_id: '230246' },
            raw: true
        });
        
        if (student) {
            console.log('StudentsMajorMinor for 230246:');
            console.log(`Major: "${student.major}", Minor: "${student.minor}"`);
        } else {
            console.log('No record found in StudentsMajorMinor for 230246');
        }
        
        process.exit(0);
    } catch (error) {
        process.exit(1);
    }
}

checkData();
