import { spawn } from 'node:child_process';
import path from 'node:path';
const api = spawn(process.execPath, ['--watch', 'server.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: '3182', COMANDA_HOST: '127.0.0.1', COMANDA_DEV: '1',
    COMANDA_DATA: process.env.COMANDA_DEV_DATA || path.resolve('dados-dev'),
    COMANDA_TUNNEL_HOST: '', COMANDA_PUBLIC_HOST: '',
    COMANDA_TLS_KEY: '', COMANDA_TLS_CERT: '', COMANDA_CA_CERT: '', COMANDA_LOCAL_TLS_DIR: '' },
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
