// server/scripts/runOcrPipelineMigration.js
const fs = require('fs');
const path = require('path');
const sequelize = require('../config/connection');

async function runMigration() {
  try {
    console.log('[Phase 1 Migration] Connecting to database...');
    await sequelize.authenticate();
    console.log('[Phase 1 Migration] Database connection established.');

    const sqlPath = path.join(__dirname, 'sql', '2026_sports_masterclass_ocr_pipeline.sql');
    const sqlContent = fs.readFileSync(sqlPath, 'utf8');

    console.log('[Phase 1 Migration] Executing migration SQL...');
    await sequelize.query(sqlContent);
    console.log('[Phase 1 Migration] Migration executed successfully.');

    // Definition of done validation checks (in a rollback transaction or cleaned up)
    console.log('[Phase 1 Verification] Starting validation tests...');
    
    // Check 1: columns and table exist
    const [cols] = await sequelize.query(`
      SELECT column_name, is_nullable, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'app' AND table_name = 'sports_masterclass_registrations'
        AND column_name IN ('transaction_id', 'payment_screenshot_path');
    `);
    console.log('[Phase 1 Verification] Registration columns:', cols);

    const [tableExists] = await sequelize.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'app' AND table_name = 'sports_masterclass_payment_processing';
    `);
    console.log('[Phase 1 Verification] Payment processing table exists:', tableExists.length > 0);

    // Check 2: Test NULL transaction_id support with test event and student
    // We'll use a transaction that rolls back so we leave no test artifacts
    const t = await sequelize.transaction();
    try {
      // Find an existing event or create a temporary one
      let [events] = await sequelize.query(
        `SELECT event_uid FROM app.sports_masterclass_events LIMIT 1;`,
        { transaction: t }
      );
      
      let testEventUid = events.length > 0 ? events[0].event_uid : 'TEST_EVT_01';
      if (events.length === 0) {
        await sequelize.query(`
          INSERT INTO app.sports_masterclass_events (event_uid, title, event_date, start_time, end_time, venue, fee_amount, max_capacity, is_active)
          VALUES ('TEST_EVT_01', 'Test Event', CURRENT_DATE, '10:00:00', '12:00:00', 'Gym', 500, 100, true);
        `, { transaction: t });
      }

      // Test inserting row 1 with transaction_id = NULL
      const [reg1] = await sequelize.query(`
        INSERT INTO app.sports_masterclass_registrations 
          (event_uid, stu_num, student_name, boosted_sport_course, transaction_id, payment_screenshot_path)
        VALUES 
          (:event_uid, 'TESTSTU001', 'Test Student One', 'Football', NULL, 'staging/test1.jpg')
        RETURNING id;
      `, {
        replacements: { event_uid: testEventUid },
        transaction: t
      });
      const regId1 = reg1[0].id;
      console.log(`[Phase 1 Verification] Insert 1 with transaction_id = NULL succeeded (id=${regId1})`);

      // Test inserting row 2 with transaction_id = NULL (confirms Postgres multiple NULLs under UNIQUE)
      const [reg2] = await sequelize.query(`
        INSERT INTO app.sports_masterclass_registrations 
          (event_uid, stu_num, student_name, boosted_sport_course, transaction_id, payment_screenshot_path)
        VALUES 
          (:event_uid, 'TESTSTU002', 'Test Student Two', 'Tennis', NULL, 'staging/test2.jpg')
        RETURNING id;
      `, {
        replacements: { event_uid: testEventUid },
        transaction: t
      });
      const regId2 = reg2[0].id;
      console.log(`[Phase 1 Verification] Insert 2 with transaction_id = NULL succeeded (id=${regId2})`);

      // Test inserting into sports_masterclass_payment_processing
      await sequelize.query(`
        INSERT INTO app.sports_masterclass_payment_processing 
          (registration_id, screenshot_path, screenshot_original_filename, image_width, image_height, file_size_bytes, brightness_score, contrast_score, sharpness_score, quality_passed)
        VALUES 
          (:regId, 'staging/test1.jpg', 'my_screenshot.png', 1080, 2400, 150000, 120.5, 45.2, 110.8, true);
      `, {
        replacements: { regId: regId1 },
        transaction: t
      });
      console.log(`[Phase 1 Verification] Insert into payment_processing succeeded`);

      // Test inserting duplicate registration_id into payment_processing (should fail)
      let duplicateCaught = false;
      try {
        await sequelize.query(`
          INSERT INTO app.sports_masterclass_payment_processing 
            (registration_id, screenshot_path, screenshot_original_filename)
          VALUES 
            (:regId, 'staging/test1_dup.jpg', 'dup.png');
        `, {
          replacements: { regId: regId1 },
          transaction: t
        });
      } catch (dupErr) {
        duplicateCaught = true;
        console.log(`[Phase 1 Verification] Expected duplicate violation caught: ${dupErr.message}`);
      }

      if (!duplicateCaught) {
        throw new Error('Expected duplicate registration_id to fail on unique constraint!');
      }

      // Roll back the test data so the database stays completely clean
      await t.rollback();
      console.log('[Phase 1 Verification] All validation tests passed cleanly! (Test transaction rolled back)');

    } catch (testErr) {
      await t.rollback();
      throw testErr;
    }

  } catch (err) {
    console.error('[Phase 1 Migration Error]:', err);
    process.exit(1);
  } finally {
    await sequelize.close();
  }
}

runMigration();
