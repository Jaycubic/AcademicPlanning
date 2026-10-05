// server/workers/planning/pipelineHandler.js
'use strict';

const { register } = require('./registry');
const pipelineRunner = require('../../service/planning/guide/pipelineRunner');

register('PIPELINE_RUN', async (job) => {
  const { cycleId, body = {}, user = null } = job.data;

  return await pipelineRunner.run(cycleId, body, {
    user,
    onProgress: (p) => {
      try {
        job.updateProgress(p);
      } catch {
        /* best effort */
      }
      if (global.io && typeof global.io.emit === 'function') {
        global.io.emit('planning:job', {
          jobId: job.id,
          type: 'PIPELINE_RUN',
          state: 'progress',
          progress: p,
        });
      }
    },
  });
});
