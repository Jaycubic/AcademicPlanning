// server/controllers/pgExcelImportController.js
const { spawn } = require('child_process');
const path = require('path');
const { CONTROLLERS_DIR } = require('../runtime/paths'); // was __dirname (server/controllers)
const fs = require('fs');
const multer = require('multer');

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const tempDir = path.join(CONTROLLERS_DIR, '../temp/uploads');
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
        cb(null, tempDir);
    },
    filename: (req, file, cb) => {
        cb(null, `pg_excel_import_${Date.now()}_${file.originalname}`);
    }
});

const upload = multer({ 
    storage,
    limits: { fileSize: 100 * 1024 * 1024 } // 100MB limit
}).single('file');

const pgExcelImportController = {
    async importExcel(req, res) {
        upload(req, res, async (err) => {
            if (err) return res.status(500).json({ message: 'File upload failed', error: err.message });
            if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

            // Warning for files > 90MB
            const isLargeFile = req.file.size > 90 * 1024 * 1024;
            if (isLargeFile) {
                console.warn(`[PGExcelImport] Large file detected: ${req.file.size} bytes. User should be notified.`);
            }

            const filePath = req.file.path;
            const pythonScript = path.join(CONTROLLERS_DIR, '../scripts/pg_excel_bulk_import.py');
            const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';

            console.log(`[PGExcelImport] Starting process for file: ${filePath}`);

            const pythonProcess = spawn(pythonCmd, [pythonScript, filePath], {
                env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
            });

            let output = '';
            let errorOutput = '';

            pythonProcess.stdout.on('data', (data) => {
                output += data.toString();
            });

            pythonProcess.stderr.on('data', (data) => {
                errorOutput += data.toString();
            });

            pythonProcess.on('close', (code) => {
                try { fs.unlinkSync(filePath); } catch (e) {}

                if (code === 0) {
                    res.json({ 
                        success: true, 
                        message: 'PG Bulk import completed successfully.', 
                        warning: req.file.size > 90 * 1024 * 1024 ? 'File is very large (>90MB). Consider splitting it into smaller files for faster processing next time.' : null,
                        output: output.trim().split('\n')
                    });

                    // Trigger PG Batch Academic Year Update
                    try {
                        const { updatePgBatchAcademicYears } = require('../service/updatePgBatchAcademicYears');
                        updatePgBatchAcademicYears().catch(err => {
                            console.error('[PGExcelImport] Failed to trigger PgBatchAcademicYears update:', err);
                        });
                    } catch (serviceErr) {}
                } else {
                    res.status(500).json({ 
                        success: false, 
                        message: `PG Bulk import failed (Code ${code})`, 
                        error: errorOutput.trim() || 'Unknown error occurred in PG Python script.',
                        details: output.trim() || null
                    });
                }
            });
        });
    }
};

module.exports = pgExcelImportController;
