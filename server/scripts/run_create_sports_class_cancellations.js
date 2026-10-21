// server/scripts/run_create_sports_class_cancellations.js
const fs = require('fs');
const path = require('path');
const sequelize = require('../config/connection');

async function run() {
  try {
    const sqlPath = path.join(__dirname, '../db/create_sports_class_cancellations.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    console.log('Running create_sports_class_cancellations.sql...');
    await sequelize.query(sql);
    console.log('Table app.sports_class_cancellations created/verified successfully!');
    process.exit(0);
  } catch (err) {
    console.error('Error creating table:', err);
    process.exit(1);
  }
}

run();
