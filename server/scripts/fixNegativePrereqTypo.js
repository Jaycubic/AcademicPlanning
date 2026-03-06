// server/scripts/fixNegativePrereqTypo.js
const { Op } = require('sequelize');
const NegativePrerequisite = require('../models/NegativePrerequisite');
const sequelize = require('../config/connection');

async function fixTypo() {
    try {
        await sequelize.authenticate();
        console.log('Connected to database.');

        // Find rules containing 'S0CY281'
        const rulesWithTypo = await NegativePrerequisite.findAll({
            where: {
                negative_prerequisites: {
                    [Op.like]: '%S0CY281%'
                }
            }
        });

        console.log(`Found ${rulesWithTypo.length} rules with the typo 'S0CY281'.`);

        for (const rule of rulesWithTypo) {
            const oldVal = rule.negative_prerequisites;
            const newVal = oldVal.replace(/S0CY281/g, 'SOCY281');
            
            await rule.update({ negative_prerequisites: newVal });
            console.log(`Updated rule ID ${rule.id} from '${oldVal}' to '${newVal}'`);
        }

        console.log('Typo fix completed successfully.');
        process.exit(0);
    } catch (error) {
        console.error('Error fixing typo:', error);
        process.exit(1);
    }
}

fixTypo();
