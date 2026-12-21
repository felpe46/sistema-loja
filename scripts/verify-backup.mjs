import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

if (!process.argv[2]) throw Error('Informe a pasta datada do backup.');
const folder = path.resolve(process.argv[2]);
const manifest = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8'));
for (const file of ['comanda.sqlite', 'security.key']) {
  const hash = createHash('sha256').update(await readFile(path.join(folder, file))).digest('hex');
  if (hash !== manifest.hashes[file]) throw Error('Hash incorreto: ' + file);
}
if ((await stat(path.join(folder, 'security.key'))).size !== 32) throw Error('security.key inválida.');
const db = new DatabaseSync(path.join(folder, 'comanda.sqlite'), { readOnly: true });
try {
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw Error('SQLite inválido.');
} finally { db.close(); }
console.log('Backup íntegro: ' + folder);
