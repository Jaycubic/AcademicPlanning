const axios = require('axios');

const BASE_URL = 'http://localhost:5000/api'; // Adjust port if necessary
const BATCH = 'UG-2023';
const ACADEMIC_YEAR = '2023-2024';

async function testConcurrency(type, endpoint) {
  console.log(`\n--- Testing ${type} Auditing Concurrency ---`);
  
  const payload = {
    batch: BATCH,
    academicYear: ACADEMIC_YEAR,
    period: 'Term-1'
  };

  try {
    console.log(`[${type}] Sending two simultaneous requests...`);
    const [req1, req2] = await Promise.allSettled([
      axios.post(`${BASE_URL}${endpoint}`, payload),
      axios.post(`${BASE_URL}${endpoint}`, payload)
    ]);

    if (req1.status === 'fulfilled') {
      console.log(`[${type}] Request 1: SUCCESS (${req1.value.status})`);
    } else {
      console.log(`[${type}] Request 1: FAILED (${req1.reason.response ? req1.reason.response.status : req1.reason.message})`);
    }

    if (req2.status === 'fulfilled') {
      console.log(`[${type}] Request 2: SUCCESS (${req2.value.status})`);
    } else {
      const status = req2.reason.response ? req2.reason.response.status : 'N/A';
      const message = req2.reason.response ? req2.reason.response.data.message : req2.reason.message;
      console.log(`[${type}] Request 2: BLOCKED as expected (Status: ${status}, Message: ${message})`);
      
      if (status === 409) {
        console.log(`[${type}] VERIFIED: Concurrency lock working.`);
      } else {
        console.log(`[${type}] WARNING: Unexpected block status ${status}`);
      }
    }
  } catch (err) {
    console.error(`[${type}] Test encountered error:`, err.message);
  }
}

async function runTests() {
  // Test one of the auditing types (Foundation Core) as a representative
  await testConcurrency('Foundation Core', '/foundation-core-auditing/trigger');
  
  // Test UOK
  await testConcurrency('UOK', '/uok-auditing/trigger');
}

runTests();
