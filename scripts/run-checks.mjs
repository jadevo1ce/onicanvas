import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const srcDir = path.join(root, 'src');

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
