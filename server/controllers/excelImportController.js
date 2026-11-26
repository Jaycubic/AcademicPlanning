// server/controllers/excelImportController.js
const { spawn } = require('child_process');
const path = require('path');
const { CONTROLLERS_DIR } = require('../runtime/paths'); // was __dirname (server/controllers)
const fs = require('fs');
const multer = require('multer');
const repairQueue = require('../queues/repairQueue');

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const tempDir = path.join(CONTROLLERS_DIR, '../temp/uploads');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
        }
        cb(null, tempDir);
    },
    filename: (req, file, cb) => {
        cb(null, `excel_import_${Date.now()}_${file.originalname}`);
    }
});

const upload = multer({ 
    storage,
    limits: { fileSize: 100 * 1024 * 1024 } // 100MB limit
}).single('file');

const excelImportController = {
    async importExcel(req, res) {
        upload(req, res, async (err) => {
            if (err) {
                console.error('Upload Error:', err);
                return res.status(500).json({ message: 'File upload failed', error: err.message });
            }

            if (!req.file) {
                return res.status(400).json({ message: 'No file uploaded' });
            }

            // Warning for files > 90MB
            const isLargeFile = req.file.size > 90 * 1024 * 1024;
            if (isLargeFile) {
                console.warn(`[ExcelImport] Large file detected: ${req.file.size} bytes. User should be notified.`);
            }

            const filePath = req.file.path;
            const pythonScript = path.join(CONTROLLERS_DIR, '../scripts/excel_bulk_import.py');
            const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';

            console.log(`[ExcelImport] Starting process for file: ${filePath}`);

            // Spawn python process
            const pythonProcess = spawn(pythonCmd, [pythonScript, filePath], {
                env: {
                    ...process.env,
                    PYTHONIOENCODING: 'utf-8'
                }
            });

            let output = '';
            let errorOutput = '';

            pythonProcess.stdout.on('data', (data) => {
                output += data.toString();
                console.log(`[ExcelImport Python]: ${data.toString().trim()}`);
            });

            pythonProcess.stderr.on('data', (data) => {
                const str = data.toString();
                errorOutput += str;
                console.error(`[ExcelImport Python Error]: ${str.trim()}`);
            });

            pythonProcess.on('error', (err) => {
                console.error(`[ExcelImport] Failed to start Python process:`, err);
                errorOutput += `\nFailed to start Python process: ${err.message}`;
                if (err.code === 'ENOENT') {
                    errorOutput += `\nCheck if "python" or "python3" is installed and in the system PATH.`;
                }
            });

            pythonProcess.on('close', (code) => {
                // Cleanup file
                try {
                    fs.unlinkSync(filePath);
                } catch (e) {
                    console.warn(`[ExcelImport] Failed to cleanup file: ${filePath}`);
                }

                if (code === 0) {
                    res.json({ 
                        success: true, 
                        message: 'Bulk import completed successfully.', 
                        warning: req.file.size > 90 * 1024 * 1024 ? 'File is very large (>90MB). Consider splitting it into smaller files for faster processing next time.' : null,
                        output: output.trim().split('\n')
                    });

                    // Trigger Batch Academic Year Update
                    try {
                        const { updateBatchAcademicYears } = require('../service/updateBatchAcademicYears');
                        updateBatchAcademicYears().catch(err => {
                            console.error('[ExcelImport] Failed to trigger BatchAcademicYears update:', err);
                        });
                    } catch (serviceErr) {
                        console.error('[ExcelImport] Could not load BatchAcademicYears service:', serviceErr);
                    }

                    /* 
                    // Trigger Specialization Repair in background
                    repairQueue.add('repairSpecializationMapping', {}).catch(err => {
                        console.error('[ExcelImport] Failed to trigger repair job:', err);
                    });
                    */
                } else {
                    // Try to extract the last line of the error for the main message
                    const errorLines = errorOutput.trim().split('\n');
                    const lastError = errorLines[errorLines.length - 1];
                    const cleanOutput = output.trim();

                    res.status(500).json({ 
                        success: false, 
                        message: `Bulk import failed (Exit Code ${code})`, 
                        error: errorOutput.trim() || 'Unknown error occurred in Python script.',
                        details: cleanOutput || null,
                        suggestion: errorOutput.includes('ModuleNotFoundError') 
                           ? 'One or more Python libraries are missing. Try running: pip install pandas psycopg2-binary sqlalchemy openpyxl'
                           : null
                    });
                }
            });
        });
    }
};

module.exports = excelImportController;
