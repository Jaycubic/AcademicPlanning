const DegreeProgressAudit = require('./server/models/DegreeProgressAudit');
const { Op } = require('sequelize');

async function checkBatchData(batch) {
    try {
        console.log(`Checking data for batch: "${batch}"`);
        
        const countAll = await DegreeProgressAudit.count({
            where: { class_year: batch }
        });
        console.log(`Total records for batch (no status filter): ${countAll}`);

        const distinctStatuses = await DegreeProgressAudit.findAll({
            where: { class_year: batch },
            attributes: [[DegreeProgressAudit.sequelize.fn('DISTINCT', DegreeProgressAudit.sequelize.col('enrollment_status')), 'enrollment_status']],
            raw: true
        });
        console.log('Enrollment statuses found:', distinctStatuses.map(s => s.enrollment_status));

        const activeCount = await DegreeProgressAudit.count({
            where: {
                class_year: batch,
                enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
            }
        });
        console.log(`Active records (filtered): ${activeCount}`);

        const top10 = await DegreeProgressAudit.findAll({
            where: { class_year: batch },
            limit: 5,
            raw: true
        });
        console.log('Sample records:', JSON.stringify(top10, null, 2));

        // Check if records exist under UGDES2023 instead
        if (batch.startsWith('BDES')) {
            const altBatch = batch.replace('BDES', 'UGDES');
            const altCount = await DegreeProgressAudit.count({ where: { class_year: altBatch } });
            console.log(`Checking alternative batch "${altBatch}" count: ${altCount}`);
        }

    } catch (error) {
        console.error('Error:', error);
    } finally {
        process.exit();
    }
}

const batch = process.argv[2] || 'BDES2023';
checkBatchData(batch);
