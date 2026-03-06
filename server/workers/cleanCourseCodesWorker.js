// server/workers/cleanCourseCodesWorker.js
const { parentPort, workerData } = require('worker_threads');
const sequelize = require('../config/connection');

async function runCleanup() {
    try {
        const { batch } = workerData || {};
        // 1. Trim ALL trailing '#' from the course_code column in degreeprogressaudit
        let hashQuery = `
            UPDATE "app"."degreeprogressaudit" 
            SET course_code = regexp_replace(course_code, '#+$', '') 
            WHERE course_code LIKE '%#'
        `;
        let hashReplacements = {};

        if (batch) {
            hashQuery += ` AND class_year = :batch`;
            hashReplacements.batch = batch;
        }

        const [hashResults, hashMetadata] = await sequelize.query(hashQuery, { replacements: hashReplacements });
        const hashCount = hashMetadata.rowCount || 0;
        
        if (hashCount > 0) {
            console.log(`[CleanCourseCodesWorker] Cleaned ${hashCount} records with trailing '#' symbols.`);
        }

        // 2. Fix 'S0CY281' typo in negative_prerequisites table
        let typoQuery = `
            UPDATE "app"."negative_prerequisites"
            SET negative_prerequisites = regexp_replace(negative_prerequisites, 'S0CY281', 'SOCY281', 'g')
            WHERE negative_prerequisites LIKE '%S0CY281%'
        `;
        const [typoResults, typoMetadata] = await sequelize.query(typoQuery);
        const typoCount = typoMetadata.rowCount || 0;

        if (typoCount > 0) {
            console.log(`[CleanCourseCodesWorker] Fixed 'S0CY281' typo in ${typoCount} negative prerequisite rules.`);
        }

        if (parentPort) {
            parentPort.postMessage({ success: true, hashCount, typoCount });
        }
    } catch (error) {
        console.error(`[CleanCourseCodesWorker] ERROR:`, error);
        if (parentPort) {
            parentPort.postMessage({ success: false, error: error.message });
        }
    }
}

// Execute logic when worker spawns
runCleanup();
