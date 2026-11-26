// server/controllers/pdfController.js
const { PDFDocument, StandardFonts, PDFName, PDFNumber, rgb } = require('pdf-lib');
const path = require('path');
const fs = require('fs');
const { getStudentsByIdsForPDF } = require('../../../service/studentService');
const FourthYearStudentData = require('../../../models/FourthYearStudentData');
const StudentData = require('../../../models/StudentData');
const { Op } = require('sequelize');

const { User } = require('../../../models');
const nodemailer = require('nodemailer');

// Nodemailer transporter setup (copied from authController)
const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
});

const sendGenerationReportEmail = async (userId, numberOfIds) => {
    try {
        const user = await User.findByPk(userId);
        if (!user) return console.error('User not found for ID:', userId);
        const generationTime = new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
        const emailContent = `
      <h2>ID Card Generation Report</h2>
      <p><strong>User:</strong> ${user.username} (${user.email})</p>
      <p><strong>Number of IDs generated:</strong> ${numberOfIds}</p>
      <p><strong>Date and Time:</strong> ${generationTime}</p>
    `;
        await transporter.sendMail({
            from: `"FLAME STS" <${process.env.EMAIL_USER}>`,
            to: 'adminsctsc@flame.edu.in',
            cc: 'adminsctsc@flame.edu.in',
            subject: 'ID Card Generation Report',
            html: emailContent,
        });
    } catch (err) {
        console.error('Error sending email:', err);
    }
};

const getPhotoPath = (photoId) => {
    if (!photoId) return null; // null, undefined, empty string → no photo
    const photoDir = '/opt/View/StudentTrackingSystem/server/Photos';
    for (const ext of ['.jpg', '.jpeg', '.png']) {
        const file = path.join(photoDir, `${photoId}${ext}`);
        if (fs.existsSync(file)) return file;
    }
    console.warn(`Photo not found for ID ${photoId}`);
    return null;
};

// Helper function to format dates as DD-MM-YYYY
// Dates arrive as timezone-neutral YYYY-MM-DD strings (from studentService / fourthYearRoutes)
// so no day-shifting is needed — just reformat to DD-MM-YYYY.
const formatDate = (date) => {
    if (!date) return 'N/A';

    let d;
    if (typeof date === 'string') {
        // If it's a string, try to parse YYYY-MM-DD manually as a local date
        const match = date.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
            // Construct as local date to avoid any UTC shifting
            d = new Date(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]));
        } else {
            // Check if it's already in DD-MM-YYYY format
            const matchDDMM = date.match(/^(\d{2})-(\d{2})-(\d{4})$/);
            if (matchDDMM) {
                d = new Date(parseInt(matchDDMM[3]), parseInt(matchDDMM[2]) - 1, parseInt(matchDDMM[1]));
            } else {
                d = new Date(date);
            }
        }
    } else {
        d = (date instanceof Date) ? new Date(date.getTime()) : new Date(date);
        // If it's a Date object at UTC midnight, use UTC components to avoid local timezone shift
        if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) {
            const day   = String(d.getUTCDate()).padStart(2, '0');
            const month = String(d.getUTCMonth() + 1).padStart(2, '0');
            const year  = d.getUTCFullYear();
            return `${day}-${month}-${year}`;
        }
    }

    if (isNaN(d.getTime())) return 'Invalid Date';

    const day   = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year  = d.getFullYear();
    return `${day}-${month}-${year}`;
};

// ── Name font-size configuration ──────────────────────────────────────────
//
// THRESHOLD    – character count of "Anjana Kuppuswamy S" (19).
//                Names strictly longer than this trigger auto-shrink.
//                Raise this number if you want shrinking to kick in later.
//
// DEFAULT_SIZE – font size used when the name fits comfortably (≤ threshold).
//
// MIN_SIZE     – the smallest size we will ever render a name.
//                Lower this (e.g. to 6) if very long names are still clipped.
//
// FIELD_PADDING – points subtracted from the field width to account for the
//                 inner left+right padding that the PDF viewer adds.
//                 Increase if text is still visually touching the field edge.
//
const NAME_FONT = {
    DEFAULT_SIZE  : 10,   // pt  — normal name font size
    MIN_SIZE      :  7,   // pt  — floor; go lower if names are still cut off
    THRESHOLD     : 19,   // chars — length of "Anjana Kuppuswamy S"
    FIELD_PADDING :  6,   // pt  — estimated left+right inner padding of the field
};

/**
 * Return the largest font size at which `name` fits inside `fieldWidth`.
 * Only activates when the name is strictly longer than NAME_FONT.THRESHOLD.
 *
 * @param {string}  name        – student's full name
 * @param {number}  fieldWidth  – width of the PDF form field in points
 * @param {object}  font        – embedded PDFFont (used to measure text width)
 * @returns {number} font size, clamped to [NAME_FONT.MIN_SIZE, NAME_FONT.DEFAULT_SIZE]
 */
const getNameFontSize = (name, fieldWidth, font) => {
    // Short names: use the normal size, no measurement needed
    if (!name || name.length <= NAME_FONT.THRESHOLD) {
        return NAME_FONT.DEFAULT_SIZE;
    }

    const usableWidth = fieldWidth - NAME_FONT.FIELD_PADDING;
    let size = NAME_FONT.DEFAULT_SIZE;

    // Step down by 0.5 pt increments until the text fits or we hit the floor
    while (size > NAME_FONT.MIN_SIZE) {
        if (font.widthOfTextAtSize(name, size) <= usableWidth) break;
        size -= 0.5;
    }

    return Math.max(size, NAME_FONT.MIN_SIZE);
};

// ── Multi-template helpers ──────────────────────────────────────────────────

// Template base directory (production path)
const TEMPLATE_DIR = '/opt/View/AcademicPlanning/server/controllers';

/**
 * Return the path to the template PDF that supports `n` cards per page.
 *   n === 5  →  IDtemplate.pdf       (original naming kept)
 *   n === 1–4 → ID_template_{n}.pdf
 */
const getTemplatePath = (n) => {
    if (n === 5) return path.join(TEMPLATE_DIR, 'IDtemplate.pdf');
    return path.join(TEMPLATE_DIR, `ID_template_${n}.pdf`);
};

/**
 * Given a total number of students, compute the optimal sequence of
 * template sizes so that every page is fully utilised (zero blank cards).
 *
 * Strategy: fill as many 5-card pages as possible, then use the exact
 * remainder template (1–4) for leftovers.
 *
 * Returns an array of numbers, e.g. [5, 5, 3] for 13 students.
 */
const computePagePlan = (total) => {
    if (total <= 0) return [];
    const plan = [];
    const fullPages = Math.floor(total / 5);
    const remainder = total % 5;
    for (let i = 0; i < fullPages; i++) plan.push(5);
    if (remainder > 0) plan.push(remainder);
    return plan;
};

/**
 * Render a single page: load the appropriate template, fill text fields,
 * draw Batch in white, and place photos.
 *
 * @param {PDFDocument} finalDoc    – the output document to append to
 * @param {Array}       students    – slice of student objects for this page
 * @param {number}      slotsOnPage – how many card slots the template has (1–5)
 */
const renderPage = async (finalDoc, students, slotsOnPage) => {
    const templateBytes = fs.readFileSync(getTemplatePath(slotsOnPage));
    const pdf      = await PDFDocument.load(templateBytes);
    const form     = pdf.getForm();
    const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
    const page     = pdf.getPages()[0];

    // 1) Fill text fields: Name, StudentID, DOB, Validity, Blood
    for (let i = 0; i < students.length; i++) {
        const student = students[i];
        const slot    = i + 1; // 1-based
        for (const label of ['Name', 'StudentID', 'DOB', 'Validity', 'Blood']) {
            const fieldName = label + (slot > 1 ? ` ${slot}` : '');
            try {
                const field = form.getTextField(fieldName);
                let txt;
                if (label === 'Name')           txt = student.StudentName;
                else if (label === 'StudentID') txt = student.StudentCvueNo;
                else {
                    const key = label === 'DOB' ? 'DOB' : label === 'Validity' ? 'Validity' : 'Blood';
                    txt = `: ${student[key]}`;
                }
                field.setText(txt);

                let size;
                if (label === 'Name') {
                    // Auto-shrink: measure the actual field width from the PDF widget
                    // so the font scales precisely to what this template allows.
                    const widgets    = field.acroField.getWidgets();
                    const fieldWidth = widgets.length
                        ? widgets[0].getRectangle().width
                        : 120; // safe fallback if widget info unavailable
                    size = getNameFontSize(txt, fieldWidth, boldFont);
                    if (size < NAME_FONT.DEFAULT_SIZE) {
                        console.log(
                            `[PDF] Name auto-shrink: "${txt}" → ${size}pt` +
                            ` (field ${fieldWidth}pt, chars ${txt.length})`
                        );
                    }
                } else {
                    size = (label === 'StudentID') ? 10 : 8;
                }

                field.setFontSize(size);
                field.updateAppearances(boldFont);
            } catch (_) { /* field absent on template — ignore */ }
        }
    }

    // 2) Draw Batch in white
    for (let i = 0; i < students.length; i++) {
        const student = students[i];
        let batch = student.Batch;
        if (typeof batch === 'string' && batch.startsWith('PH') && batch.length > 3) {
            batch = batch.slice(0, 3);
        }
        const fieldName = 'Batch' + (i > 0 ? ` ${i + 1}` : '');
        try {
            const acroField = form.getTextField(fieldName).acroField;
            acroField.dict.set(PDFName.of('MaxLen'), PDFNumber.of(3));
            const widget = acroField.getWidgets()[0];
            const { x, y, width, height } = widget.getRectangle();
            const fontSize   = 8;
            const textWidth  = boldFont.widthOfTextAtSize(batch, fontSize);
            const textHeight = boldFont.heightAtSize(fontSize);
            page.drawText(batch, {
                x    : x + (width  - textWidth)  / 2,
                y    : y + (height - textHeight) / 2,
                size : fontSize,
                font : boldFont,
                color: rgb(1, 1, 1),
            });
        } catch (e) {
            console.warn(`Batch draw failed for ${fieldName}:`, e);
        }
    }

    // 3) Place photos
    for (let i = 0; i < students.length; i++) {
        const student = students[i];
        if (!student.Photo) continue;
        const slotIndex      = i + 1;
        const photoFieldName = slotIndex === 1 ? 'Photo' : `Photo ${slotIndex}`;
        try {
            const photoField = form.getTextField(photoFieldName);
            const widgets    = photoField.acroField.getWidgets();
            if (widgets.length) {
                const widget     = widgets[0];
                const rect       = widget.getRectangle();
                const imageBytes = Buffer.from(student.Photo, 'base64');
                let embeddedImage;
                try {
                    embeddedImage = await pdf.embedJpg(imageBytes);
                } catch {
                    embeddedImage = await pdf.embedPng(imageBytes);
                }
                const scale = Math.min(rect.width / embeddedImage.width, rect.height / embeddedImage.height);
                const w = embeddedImage.width  * scale;
                const h = embeddedImage.height * scale;
                const x = rect.x + (rect.width  - w) / 2;
                const y = rect.y + (rect.height - h) / 2;
                page.drawImage(embeddedImage, { x, y, width: w, height: h });
            }
        } catch (err) {
            console.warn(`Error placing photo for ${photoFieldName}:`, err);
        }
    }

    form.flatten();
    const [copiedPage] = await finalDoc.copyPages(pdf, [0]);
    finalDoc.addPage(copiedPage);
};

// ── PDF Generation Endpoints ────────────────────────────────────────────────

const triggerPDFGeneration = async (req, res) => {
    try {
        const { studentIds } = req.body;
        if (!Array.isArray(studentIds) || studentIds.length === 0) {
            return res.status(400).json({ message: 'Student IDs are required and must be an array' });
        }

        const ids = studentIds.map(Number).filter(n => !isNaN(n));
        if (ids.length === 0) {
            return res.status(400).json({ message: 'All student IDs must be valid numbers' });
        }

        const students = await getStudentsByIdsForPDF(ids);
        if (!students.length) {
            return res.status(404).json({ message: 'No students found for those IDs' });
        }

        // Prepare student data with DOB and Validity formatted as DD-MM-YYYY
        const studentsForPDF = students.map(s => {
            const photoPath = getPhotoPath(s.Photo);
            let photoBase64 = null;
            if (photoPath) {
                try {
                    photoBase64 = fs.readFileSync(photoPath).toString('base64');
                } catch (e) {
                    console.error('Photo encode error:', e);
                }
            }
            console.log(`[PDF] Student ${s.StudentCvueNo}: Photo column="${s.Photo}", file=${photoPath ? 'FOUND' : 'NONE'}`);
            return {
                StudentName: s.StudentName || 'N/A',
                StudentCvueNo: s.StudentCvueNo?.toString() || 'N/A',
                DOB: formatDate(s.DOB),
                Validity: formatDate(s.Validity),
                Blood: s.BloodGroup || 'N/A',
                Batch: s.Batch || 'N/A',
                Photo: photoBase64
            };
        });

        // Paths
        const outputDir = '/opt/View/AcademicPlanning/server/generated_pdfs';
        if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
        const outputPath = path.join(outputDir, `student_ids_${Date.now()}.pdf`);

        // Build final PDF using optimal multi-template page plan
        const finalDoc  = await PDFDocument.create();
        const pagePlan  = computePagePlan(studentsForPDF.length);
        let offset = 0;

        for (const slotsOnPage of pagePlan) {
            const slice = studentsForPDF.slice(offset, offset + slotsOnPage);
            await renderPage(finalDoc, slice, slotsOnPage);
            offset += slotsOnPage;
        }

        // Save and write
        const pdfBytes = await finalDoc.save();
        fs.writeFileSync(outputPath, pdfBytes);
        console.log(`PDF saved to ${outputPath}`);

        // Mark these students as ID card generated
        await StudentData.update(
            { IdCardGeneratedStatus: 1, IdCardGenerated_At: new Date() },
            { where: { StudentCvueNo: { [Op.in]: ids } } }
        );

        const pdfUrl = `/generated_pdfs/${path.basename(outputPath)}`;
        res.json({ message: 'PDF generated successfully', path: pdfUrl });

        // Send email report if authenticated
        if (req.user?.userId) {
            sendGenerationReportEmail(req.user.userId, studentIds.length);
        } else {
            console.error('User not authenticated');
        }
    } catch (error) {
        console.error('Error in triggerPDFGeneration:', error);
        res.status(500).json({ message: 'Failed to generate PDF', error: error.message });
    }
};

const triggerFourthYearPDFGeneration = async (req, res) => {
    try {
        const { studentIds } = req.body;
        if (!Array.isArray(studentIds) || studentIds.length === 0) {
            return res.status(400).json({ message: 'Student IDs are required and must be an array' });
        }

        const ids = studentIds.map(Number).filter(n => !isNaN(n));
        if (ids.length === 0) {
            return res.status(400).json({ message: 'All student IDs must be valid numbers' });
        }

        // Fetch from PSQL fourth_year_student_data
        const rawStudents = await FourthYearStudentData.findAll({
            attributes: ['StudentCvueNo', 'StudentName', 'Batch', 'DOB', 'Photo', 'BloodGroup', 'Validity'],
            where: { StudentCvueNo: { [Op.in]: ids } },
            raw: true,
        });

        if (!rawStudents.length) {
            return res.status(404).json({ message: 'No 4th Year students found for those IDs' });
        }

        // Prepare student data — same shape as regular ID card generation
        const studentsForPDF = rawStudents.map(s => {
            const photoPath = getPhotoPath(s.Photo);
            let photoBase64 = null;
            if (photoPath) {
                try {
                    photoBase64 = fs.readFileSync(photoPath).toString('base64');
                } catch (e) {
                    console.error('Photo encode error:', e);
                }
            }
            console.log(`[4thYear PDF] Student ${s.StudentCvueNo}: Photo column="${s.Photo}", file=${photoPath ? 'FOUND' : 'NONE'}`);
            // Batch: slice to 2 chars max (e.g. "UG") — same logic as regular IDs
            let batch = s.Batch || 'NA';
            if (typeof batch === 'string' && batch.startsWith('PH') && batch.length > 3) {
                batch = batch.slice(0, 3);
            } else {
                batch = batch.slice(0, 2);
            }
            return {
                StudentName   : s.StudentName || 'N/A',
                StudentCvueNo : s.StudentCvueNo?.toString() || 'N/A',
                DOB           : formatDate(s.DOB),
                Validity      : formatDate(s.Validity),
                Blood         : s.BloodGroup  || 'N/A',
                Batch         : batch,
                Photo         : photoBase64,
            };
        });

        // Paths — uses multi-template system (same as regular ID cards)
        const outputDir    = '/opt/View/AcademicPlanning/server/generated_pdfs';
        if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
        const outputPath = path.join(outputDir, `fourth_year_ids_${Date.now()}.pdf`);

        // Build final PDF using optimal multi-template page plan
        const finalDoc = await PDFDocument.create();
        const pagePlan = computePagePlan(studentsForPDF.length);
        let offset = 0;

        for (const slotsOnPage of pagePlan) {
            const slice = studentsForPDF.slice(offset, offset + slotsOnPage);
            await renderPage(finalDoc, slice, slotsOnPage);
            offset += slotsOnPage;
        }

        const pdfBytes = await finalDoc.save();
        fs.writeFileSync(outputPath, pdfBytes);
        console.log(`[4thYear PDF] Saved to ${outputPath}`);

        // Mark these students as ID card generated (in MySQL studentdata)
        await StudentData.update(
            { IdCardGeneratedStatus: 1, IdCardGenerated_At: new Date() },
            { where: { StudentCvueNo: { [Op.in]: ids } } }
        );

        const pdfUrl = `/generated_pdfs/${path.basename(outputPath)}`;
        res.json({ message: '4th Year PDF generated successfully', path: pdfUrl });

        if (req.user?.userId) {
            sendGenerationReportEmail(req.user.userId, studentIds.length);
        }
    } catch (error) {
        console.error('[4thYear PDF] Error:', error);
        res.status(500).json({ message: 'Failed to generate 4th Year PDF', error: error.message });
    }
};

// ── Validity Date Update Endpoints ─────────────────────────────────────────

/**
 * PUT /api/pdf/validity/batch
 * Update Validity for all students in a given batch (regular StudentData / MySQL).
 * Body: { batch: string, validityDate: 'YYYY-MM-DD' }
 */
const updateValidityByBatch = async (req, res) => {
    try {
        const { batch, validityDate } = req.body;
        if (!batch || !validityDate) {
            return res.status(400).json({ message: 'batch and validityDate are required' });
        }

        const [affectedCount] = await StudentData.update(
            { Validity: validityDate },
            { where: { Batch: batch } }
        );

        res.json({ message: `Validity updated for ${affectedCount} students in batch ${batch}`, count: affectedCount });
    } catch (error) {
        console.error('Error in updateValidityByBatch:', error);
        res.status(500).json({ message: 'Failed to update validity', error: error.message });
    }
};

/**
 * PUT /api/pdf/validity/student
 * Update Validity for a single student by StudentCvueNo (regular StudentData / MySQL).
 * Body: { studentId: number, validityDate: 'YYYY-MM-DD' }
 */
const updateValidityByStudent = async (req, res) => {
    try {
        const { studentId, validityDate } = req.body;
        if (!studentId || !validityDate) {
            return res.status(400).json({ message: 'studentId and validityDate are required' });
        }

        const student = await StudentData.findOne({ where: { StudentCvueNo: Number(studentId) }, raw: true });
        if (!student) {
            return res.status(404).json({ message: `Student with ID ${studentId} not found` });
        }

        await StudentData.update(
            { Validity: validityDate },
            { where: { StudentCvueNo: Number(studentId) } }
        );

        res.json({
            message: `Validity updated for ${student.StudentName} (ID: ${studentId})`,
            studentName: student.StudentName,
            studentId: studentId,
        });
    } catch (error) {
        console.error('Error in updateValidityByStudent:', error);
        res.status(500).json({ message: 'Failed to update validity', error: error.message });
    }
};

/**
 * PUT /api/pdf/validity/fourth-year/batch
 * Update Validity for all 4th Year students in a given batch (FourthYearStudentData / PSQL).
 * Body: { batch: string, validityDate: 'YYYY-MM-DD' }
 */
const updateFourthYearValidityByBatch = async (req, res) => {
    try {
        const { batch, validityDate } = req.body;
        if (!batch || !validityDate) {
            return res.status(400).json({ message: 'batch and validityDate are required' });
        }

        const [affectedCount] = await FourthYearStudentData.update(
            { Validity: validityDate },
            { where: { Batch: batch } }
        );

        res.json({ message: `Validity updated for ${affectedCount} 4th Year students in batch ${batch}`, count: affectedCount });
    } catch (error) {
        console.error('Error in updateFourthYearValidityByBatch:', error);
        res.status(500).json({ message: 'Failed to update 4th Year validity', error: error.message });
    }
};

/**
 * PUT /api/pdf/validity/fourth-year/student
 * Update Validity for a single 4th Year student by StudentCvueNo (PSQL).
 * Body: { studentId: number, validityDate: 'YYYY-MM-DD' }
 */
const updateFourthYearValidityByStudent = async (req, res) => {
    try {
        const { studentId, validityDate } = req.body;
        if (!studentId || !validityDate) {
            return res.status(400).json({ message: 'studentId and validityDate are required' });
        }

        const student = await FourthYearStudentData.findOne({ where: { StudentCvueNo: Number(studentId) }, raw: true });
        if (!student) {
            return res.status(404).json({ message: `4th Year student with ID ${studentId} not found` });
        }

        await FourthYearStudentData.update(
            { Validity: validityDate },
            { where: { StudentCvueNo: Number(studentId) } }
        );

        res.json({
            message: `Validity updated for ${student.StudentName} (ID: ${studentId})`,
            studentName: student.StudentName,
            studentId: studentId,
        });
    } catch (error) {
        console.error('Error in updateFourthYearValidityByStudent:', error);
        res.status(500).json({ message: 'Failed to update 4th Year validity', error: error.message });
    }
};

module.exports = {
    triggerPDFGeneration,
    triggerFourthYearPDFGeneration,
    updateValidityByBatch,
    updateValidityByStudent,
    updateFourthYearValidityByBatch,
    updateFourthYearValidityByStudent,
};