'use strict';
const cluster = require('cluster');
const workers = 2;
cluster.setupMaster({ exec: 'dist/bundle.js', execArgv: ['--max_old_space_size=1024'] });
function log(event, fields) {
  console.error(JSON.stringify(Object.assign({event, timestamp: new Date().toISOString()}, fields)));
}
let sequence = 0;
function start() {
  const application_name = 'flybase-graphql-worker-' + (++sequence);
  const worker = cluster.fork({PGAPPNAME: application_name});
  log('graphql_worker_started', {pid: worker.process.pid, application_name});
}
for (let i=0; i<workers; i++) start();
cluster.on('exit', (worker, code, signal) => {
  log('graphql_worker_exit', {pid: worker.process.pid, code, signal});
  setTimeout(start, 1000);
});
