const Y = require('yjs');
const { AuditManager } = require('../utils/AuditManager');

async function testAuditManager() {
  console.log('--- Testing AuditManager Logic ---');
  
  const ydoc = new Y.Doc();
  const auditManager = new AuditManager(ydoc);

  const type = 'CGPA';
  const batch = 'UG-2023';

  // 1. Test lock acquisition
  console.log(`[Test 1] Acquiring lock for ${type}:${batch}...`);
  const firstAcquire = auditManager.acquireLock(type, batch);
  console.log(`Result: ${firstAcquire ? 'SUCCESS' : 'FAILED'}`);
  
  // 2. Test concurrent lock acquisition
  console.log(`[Test 2] Attempting concurrent lock acquisition for ${type}:${batch}...`);
  const secondAcquire = auditManager.acquireLock(type, batch);
  console.log(`Result: ${secondAcquire ? 'SUCCESS' : 'FAILED (Expected)'}`);

  // 3. Test progress update
  console.log(`[Test 3] Updating progress to 50%...`);
  auditManager.updateProgress(type, batch, 50);
  const progress = auditManager.progress.get(`${type}:${batch}`);
  console.log(`Current Progress: ${progress}%`);

  // 4. Test lock release
  console.log(`[Test 4] Releasing lock...`);
  auditManager.releaseLock(type, batch);
  const isLockedAfter = auditManager.locks.has(`${type}:${batch}`);
  const hasProgressAfter = auditManager.progress.has(`${type}:${batch}`);
  console.log(`Locked: ${isLockedAfter}, Progress Tracking: ${hasProgressAfter}`);

  // 5. Test re-acquisition after release
  console.log(`[Test 5] Re-acquiring lock after release...`);
  const thirdAcquire = auditManager.acquireLock(type, batch);
  console.log(`Result: ${thirdAcquire ? 'SUCCESS' : 'FAILED'}`);

  if (firstAcquire && !secondAcquire && progress === 50 && !isLockedAfter && thirdAcquire) {
    console.log('\nVERIFICATION SUCCESSFUL: AuditManager logic is robust.');
  } else {
    console.error('\nVERIFICATION FAILED: Logic check failed.');
    process.exit(1);
  }
}

testAuditManager().catch(err => {
  console.error(err);
  process.exit(1);
});
