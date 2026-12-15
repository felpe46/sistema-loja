import { spawn } from 'node:child_process';
const api = spawn(process.execPath, ['--watch', 'server.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: '3182', COMANDA_HOST: '127.0.0.1', COMANDA_DEV: '1' },
});
const frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' });
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  api.kill('SIGTERM');
  frontend.kill('SIGTERM');
  process.exitCode = code;
}
api.once('error', (error) => {
  console.error(error.message);
  stop(1);
});
frontend.once('error', (error) => {
  console.error(error.message);
  stop(1);
});
api.once('exit', (code) => stop(code || 0));
frontend.once('exit', (code) => stop(code || 0));
process.once('SIGINT', () => stop());
process.once('SIGTERM', () => stop());
