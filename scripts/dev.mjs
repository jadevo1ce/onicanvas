import { spawn } from 'node:child_process';

const children = [];
let stopping = false;

function start(command, args, env = {}) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: process.platform === 'win32',
  });
  children.push(child);
  child.on('exit', (code, signal) => {
    if (stopping) return;
    stopping = true;
    for (const sibling of children) if (sibling !== child && !sibling.killed) sibling.kill('SIGTERM');
    process.exitCode = code ?? (signal ? 1 : 0);
  });
  child.on('error', (error) => {
    console.error(`[dev] 无法启动 ${command}:`, error);
    if (!stopping) stop('SIGTERM');
  });
  return child;
}

function stop(signal) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (!child.killed) child.kill(signal);
}

start(process.execPath, ['server/index.mjs'], { API_ONLY: '1', PORT: '8787' });
start('pnpm', ['exec', 'vite', '--host', '0.0.0.0']);

process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
