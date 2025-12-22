// server/tests/test_import_job.js
const importQueue = require('../queues/importQueue');
const worker = require('../workers/importWorker');
require('dotenv').config();

async function test() {
  console.log('Starting test import job...');
  
  // Mock data
  const jobData = {
    refreshToken: 'mock_token',
    spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
    sheetName: 'DegreeAudit',
    fieldToHeader: {
      student_id: 'CVUE Student Number',
      student_name: 'Contact: Full Name',
      email: 'Contact: Email',
      course_code: 'Course Code (Transcript)',
      course_title: 'Course Offering ID: Course: Transcript Course Name',
      enrollment_status: 'Enrollment Status',
      term_name: 'Term: Term Name',
      course_connection_id: 'Course Connection ID',
    },
    dbFields: ['student_id', 'student_name', 'email', 'course_code', 'course_title', 'enrollment_status', 'term_name', 'course_connection_id']
  };

  try {
    const job = await importQueue.add('testJob', jobData);
    console.log(`Job added with ID: ${job.id}`);
    
    // In a real test, we'd wait for the worker to pick it up.
    // Since the worker is also exported and running in this script (if we let it), 
    // it will process the job if Redis is reachable.
  } catch (err) {
    console.error('Test failed:', err);
  }
}

test();
