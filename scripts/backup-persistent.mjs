import { DatabaseSync, backup } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const config = process.env.COMANDA_CONFIG_FILE || path.join(os.homedir(), '.config/comanda-loja.env');
if (existsSync(config)) process.loadEnvFile(config);
const source = path.resolve(process.argv[2] || process.env.COMANDA_DATA || path.resolve('dados'));
const destination = path.resolve(process.argv[3] || process.env.COMANDA_BACKUP_DIR || '');
if (!process.argv[3] && !process.env.COMANDA_BACKUP_DIR) throw Error('Informe o destino de backup.');
if (source === destination || destination.startsWith(source + path.sep)) throw Error('O destino deve ficar fora dos dados.');
const dbPath = path.join(source, 'comanda.sqlite');
const keyPath = path.join(source, 'security.key');
if ((await stat(keyPath)).size !== 32) throw Error('security.key inválida.');
const db = new DatabaseSync(dbPath, { readOnly: true });
const stamp = new Date().toISOString().replaceAll(':', '-');
const folder = path.join(destination, 'comanda-' + stamp);
const temp = folder + '.tmp';
try {
  await mkdir(destination, { recursive: true });
  await mkdir(temp);
  await backup(db, path.join(temp, 'comanda.sqlite'));
  const copy = new DatabaseSync(path.join(temp, 'comanda.sqlite'), { readOnly: true });
  try {
    if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw Error('Cópia SQLite inválida.');
  } finally { copy.close(); }
  await rm(path.join(temp, 'comanda.sqlite-shm'), { force: true });
  await rm(path.join(temp, 'comanda.sqlite-wal'), { force: true });
  await copyFile(keyPath, path.join(temp, 'security.key'));
  const hashes = {};
  for (const file of ['comanda.sqlite', 'security.key'])
    hashes[file] = createHash('sha256').update(await readFile(path.join(temp, file))).digest('hex');
  await writeFile(path.join(temp, 'manifest.json'), JSON.stringify({ created: new Date().toISOString(), source, hashes }) + '\n');
  await rename(temp, folder);
  console.log(folder);
} catch (error) {
  await rm(temp, { recursive: true, force: true });
  throw error;
} finally { db.close(); }
