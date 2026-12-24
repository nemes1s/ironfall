// Runs playtest jobs on worker threads. tasks: [{ id, opts }] (opts as for playJob, plain
// data only). Results come back in task order; a worker error becomes a crash result.
const path = require('path'), os = require('os');
const { Worker } = require('node:worker_threads');

const defaultWorkers = () => Math.max(1, os.cpus().length - 1);

function runPool(tasks, workers = defaultWorkers(), { progress = true } = {}) {
  return new Promise((resolve, reject) => {
    const results = new Array(tasks.length);
    let next = 0, done = 0;
    if (!tasks.length) return resolve(results);
    const pool = Array.from({ length: Math.min(workers, tasks.length) }, () =>
      new Worker(path.join(__dirname, 'play.js'), { workerData: { playtestWorker: true } }));
    const feed = w => { if (next < tasks.length) { w.index = next; w.postMessage(tasks[next++]); } else w.terminate(); };
    for (const w of pool) {
      w.on('message', msg => {
        results[w.index] = msg.error
          ? { id: msg.id, outcome: 'crash', missions: [], stats: {}, findings: [{ kind: 'crash', severity: 'bug', detail: msg.error, t: 0, context: [] }] }
          : msg.result;
        if (progress) process.stderr.write(`\r${++done}/${tasks.length} jobs`); else done++;
        if (done === tasks.length) { if (progress) process.stderr.write('\n'); resolve(results); }
        feed(w);
      });
      w.on('error', reject);
      feed(w);
    }
  });
}

module.exports = { runPool, defaultWorkers };
