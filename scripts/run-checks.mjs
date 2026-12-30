import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const srcDir = path.join(root, 'src');

// These white-box tests inject a test-only solver or inspect its counters.
// The host and probe must see the same module instance for that test. All
// other default checks, like the actual app, resolve the installed package.
const instrumented = new Set([
  'foldPreviewMerge.store.check.ts',
  'materialSurplusFixtures.store.check.ts',
  'releaseOperationSequences.store.check.ts',
  'zeroCycle.store.check.ts',
].map(name => path.join(srcDir,'solver',name)));

async function collectChecks(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return collectChecks(fullPath);
    return entry.isFile() && entry.name.endsWith('.check.ts') ? [fullPath] : [];
  }));
  return files.flat();
}

function runCheck(file) {
  return new Promise((resolve) => {
    const display = path.relative(root, file);
    console.log(`\n### ${display}`);
    const child = spawn(process.execPath, ['--import', 'tsx', file], {
      cwd: root,
      env: instrumented.has(file) ? {
        ...process.env, TSX_TSCONFIG_PATH:path.join(root,'tsconfig.instrumented.json'),
      } : process.env,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    child.on('close', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

const checks = (await collectChecks(srcDir)).sort();
for (const file of checks) {
  const code = await runCheck(file);
  if (code !== 0) process.exit(code);
}
