import { ensureLocalTls, localNames } from '../backend/infrastructure/local-tls.mjs';
import { mkdir, readFile, writeFile, chmod } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { X509Certificate } from 'node:crypto';
process.umask(0o077);
const directory = path.join(os.homedir(), '.config/comanda-loja/tls');
const file = path.join(os.homedir(), '.config/comanda-loja.env');
if (existsSync(file)) process.loadEnvFile(file);
const result = await ensureLocalTls(directory);
let original = '';
try { original = await readFile(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const settings = { COMANDA_TLS_KEY: result.key, COMANDA_TLS_CERT: result.cert, COMANDA_CA_CERT: result.caCert,
  COMANDA_LOCAL_TLS_DIR: directory, COMANDA_HTTP_CERT_PORT: '3183' };
const lines = original.split('\n').filter((line) => !Object.keys(settings).some((key) => line.startsWith(key + '=')));
for (const [key, value] of Object.entries(settings)) lines.push(key + '=' + JSON.stringify(value));
await mkdir(path.dirname(file), { recursive: true });
await writeFile(file, lines.filter(Boolean).join('\n') + '\n', { mode: 0o600 }); await chmod(file, 0o600);
const names = localNames();
console.log('HTTPS interno preparado. Certificado público para instalar nos dispositivos: ' + result.caCert);
console.log('Impressão digital SHA-256 para conferir no dispositivo: ' + new X509Certificate(await readFile(result.caCert)).fingerprint256);
for (const ip of names.ips.filter((ip) => ip !== '127.0.0.1')) console.log('Endereço da loja: https://' + ip + ':3180');
console.log('No Ubuntu, instale somente o certificado público com:');
console.log('sudo install -m 644 ' + JSON.stringify(result.caCert) + ' /usr/local/share/ca-certificates/comanda-loja.crt');
console.log('sudo update-ca-certificates');
console.log('Reinicie o serviço após instalar a confiança: systemctl --user restart comanda-loja.service');
console.log('Os celulares podem baixar apenas o certificado público pela porta 3183 e instalá-lo como certificado de CA.');
