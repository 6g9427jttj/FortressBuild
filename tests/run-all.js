// Runs every tests/*.test.js in its own Node process and exits with an error if any of them fails.
// Usage: node tests/run-all.js   (Node 22 or newer, nothing to install)
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const files = readdirSync(dir).filter((name) => name.endsWith('.test.js')).sort();
let failed = 0;

for (const file of files) {
  const run = spawnSync(process.execPath, [`${dir}${file}`], { encoding: 'utf8' });
  const ok = run.status === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${file}`);
  if (!ok) {
    failed++;
    console.log(run.stdout + run.stderr);
  }
}

console.log(`\n${files.length - failed} of ${files.length} test files passed`);
process.exit(failed ? 1 : 0);
