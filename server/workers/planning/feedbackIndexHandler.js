// server/workers/planning/feedbackIndexHandler.js
'use strict';

const { register } = require('./registry');
const { rebuild } = require('../../service/planning/feedbackIndex');

register('FEEDBACK_INDEX_REFRESH', async (job) => {
  return await rebuild();
});
