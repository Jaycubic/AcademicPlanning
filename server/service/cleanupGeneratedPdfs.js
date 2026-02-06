// server/service/cleanupGeneratedPdfs.js
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');


const PDF_DIR = '/opt/View/AcademicPlanning/server/generated_pdfs';

async function cleanupPdfs() {
    logger.info('Running midnight cleanup for generated PDFs...');

    try {
        if (fs.existsSync(PDF_DIR)) {
            const files = fs.readdirSync(PDF_DIR);
            let count = 0;
            for (const file of files) {
                if (file.endsWith('.pdf')) {
                    const filePath = path.join(PDF_DIR, file);
                    fs.unlinkSync(filePath);
                    count++;
                }
            }
            logger.info({ count }, 'Cleanup completed. Deleted PDF files.');
        } else {
            logger.warn({ PDF_DIR }, 'PDF directory not found');
        }
    } catch (error) {
        logger.error(error, 'Error during PDF cleanup');
    }
}


function startCleanupCron() {
    // Runs at 00:00 every day (Midnight)
    cron.schedule('0 0 * * *', cleanupPdfs);
    logger.info('Midnight PDF cleanup cron job scheduled.');
}


module.exports = startCleanupCron;
