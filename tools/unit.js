#!/usr/bin/env node
// Unit tests, then co-op. Co-op uses the real clock; running it beside the rest of
// the suite starves its frames and 20 s waits (npm test timed out: orders / room).
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');

const root = path.join(__dirname, '..');
const files = fs.readdirSync(path.join(root, 'test'))
  .filter(f => f.endsWith('.test.js') && f !== 'coop.test.js')
  .sort()
  .map(f => path.join('test', f));
const run = args => spawnSync(process.execPath, ['--test', ...args], { cwd: root, stdio: 'inherit' }).status ?? 1;
const other = run(files);
process.exit(other || run(['test/coop.test.js']));
