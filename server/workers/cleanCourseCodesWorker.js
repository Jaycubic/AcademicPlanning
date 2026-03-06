// server/workers/cleanCourseCodesWorker.js
const { parentPort, workerData } = require('worker_threads');
const sequelize = require('../config/connection');

async function runCleanup() {
    try {
        const { batch } = workerData || {};
        
        // This query trims ALL trailing '#' from the course_code column.
        let query = `
            UPDATE "app"."degreeprogressaudit" 
            SET course_code = regexp_replace(course_code, '#+$', '') 
            WHERE course_code LIKE '%#'
        `;
        let replacements = {};

        if (batch) {
            query += ` AND class_year = :batch`;
            replacements.batch = batch;
            // console.log(`[CleanCourseCodesWorker] Starting trailing hash cleanup for batch ${batch}...`);
        } else {
            // console.log(`[CleanCourseCodesWorker] Starting global trailing hash cleanup...`);
        }

        const [results, metadata] = await sequelize.query(query, { replacements });
        const updatedCount = metadata.rowCount || 0;
        
        if (updatedCount > 0) {
            console.log(`[CleanCourseCodesWorker] SUCCESS: Cleaned ${updatedCount} records with trailing '#' symbols.`);
        }

        if (parentPort) {
            parentPort.postMessage({ success: true, updatedCount });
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
