// server/scripts/monitor_memory.js
const v8 = require('v8');

console.log('Starting Memory Monitor...');
console.log('Press Ctrl+C to stop.');

function formatBytes(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

setInterval(() => {
  const memoryUsage = process.memoryUsage();
  const heapStats = v8.getHeapStatistics();

  console.clear();
  console.log(`=== Memory Usage Report - ${new Date().toISOString()} ===`);
  console.log(`RSS: ${formatBytes(memoryUsage.rss)}`);
  console.log(`Heap Total: ${formatBytes(memoryUsage.heapTotal)}`);
  console.log(`Heap Used: ${formatBytes(memoryUsage.heapUsed)}`);
  console.log(`External: ${formatBytes(memoryUsage.external)}`);
  console.log(`Array Buffers: ${formatBytes(memoryUsage.arrayBuffers)}`);
  console.log('-----------------------------------');
  console.log(`Heap Size Limit: ${formatBytes(heapStats.heap_size_limit)}`);
  console.log(`Total Available Size: ${formatBytes(heapStats.total_available_size)}`);
  console.log('===================================');

  // Optional: Trigger GC if using --expose-gc flag
  if (global.gc) {
    // global.gc();
    // console.log('GC Triggered');
  }
}, 5000);
