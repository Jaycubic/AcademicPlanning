// server/service/cleanupGeneratedPdfs.js
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');

const PDF_DIR = '/opt/View/AcademicPlanning/server/generated_pdfs';

async function cleanupPdfs() {
    console.log('Running midnight cleanup for generated PDFs...');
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
            console.log(`Cleanup completed. Deleted ${count} PDF files.`);
        } else {
            console.warn(`PDF directory not found: ${PDF_DIR}`);
        }
    } catch (error) {
        console.error('Error during PDF cleanup:', error);
    }
}

function startCleanupCron() {
    // Runs at 00:00 every day (Midnight)
    cron.schedule('0 0 * * *', cleanupPdfs);
    console.log('Midnight PDF cleanup cron job scheduled.');
}

module.exports = startCleanupCron;
