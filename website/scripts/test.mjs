// Runs Vitest from a normalised working directory.
// On Windows a lower-case drive letter (d:\ rather than D:\, as some editor terminals report) makes
// Vitest load its runner twice and fail with "failed to find the current suite".
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

let cwd = process.cwd();
if (process.platform === 'win32' && /^[a-z]:/.test(cwd)) cwd = cwd[0].toUpperCase() + cwd.slice(1);
const bin = join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const r = spawnSync(process.execPath, [bin, 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(r.status ?? 1);
