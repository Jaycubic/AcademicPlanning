// server/workers/planning/notifyHandler.js
'use strict';

const { register } = require('./registry');
const { processNotification } = require('../../service/planning/notifier');

register('NOTIFY', async (job) => {
  return await processNotification(job.data);
});
