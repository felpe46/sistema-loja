import { X509Certificate, createPrivateKey } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, writeFile, rename, rm, chmod } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hostname } from '../domain/hostname.mjs';
const execute = promisify(execFile);
export function localNames() {
  const configured = (process.env.COMANDA_LOCAL_HOSTS || '').split(',').map((name) => name.trim()).filter(Boolean).map(hostname);
  const dns = ['localhost', os.hostname(), os.hostname() + '.local', ...configured].map((name) => name.toLowerCase())
    .filter((name) => /^[a-z0-9.-]+$/.test(name));
  const ips = ['127.0.0.1', ...Object.values(os.networkInterfaces()).flat()
    .filter((n) => n?.family === 'IPv4').map((n) => n.address)];
  return { dns: [...new Set(dns)], ips: [...new Set(ips)] };
}
export async function ensureLocalTls(directory, names = localNames()) {
  await mkdir(directory, { recursive: true, mode: 0o700 }); await chmod(directory, 0o700);
  const caKey = path.join(directory, 'ca.key'), caCert = path.join(directory, 'comanda-ca.crt'),
    key = path.join(directory, 'server.key'), cert = path.join(directory, 'server.crt');
  if (existsSync(caKey) !== existsSync(caCert)) throw Error('Certificado interno incompleto. Restaure a autoridade local antes de continuar.');
  const temp = await mkdtemp(path.join(directory, '.renew-'));
  try {
    if (!existsSync(caKey)) {
      await execute('openssl', ['req', '-x509', '-newkey', 'rsa:3072', '-noenc', '-sha256', '-days', '3650',
        '-keyout', path.join(temp, 'ca.key'), '-out', path.join(temp, 'ca.crt'),
        '-subj', '/CN=Comanda Loja - Autoridade Local', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0',
        '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
      await rename(path.join(temp, 'ca.key'), caKey); await rename(path.join(temp, 'ca.crt'), caCert);
    }
    const authority = new X509Certificate(await readFile(caCert));
    if (Date.parse(authority.validTo) < Date.now() + 90 * 86400000)
      throw Error('A autoridade local precisa ser renovada e reinstalada nos dispositivos.');
    let renew = true;
    if (existsSync(key) && existsSync(cert)) {
      try {
        const certificate = new X509Certificate(await readFile(cert));
        renew = !certificate.checkPrivateKey(createPrivateKey(await readFile(key))) ||
          Date.parse(certificate.validTo) < Date.now() + 30 * 86400000 || !certificate.verify(authority.publicKey) ||
          names.dns.some((name) => !certificate.checkHost(name)) || names.ips.some((ip) => !certificate.checkIP(ip));
      } catch { renew = true; }
    }
    if (renew) {
      const extension = ['basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature,keyEncipherment',
        'extendedKeyUsage=serverAuth', 'subjectAltName=' + [...names.dns.map((n) => 'DNS:' + n), ...names.ips.map((n) => 'IP:' + n)].join(',')].join('\n');
      await writeFile(path.join(temp, 'extension.cnf'), extension, { mode: 0o600 });
      await execute('openssl', ['req', '-new', '-newkey', 'rsa:2048', '-noenc', '-keyout', path.join(temp, 'server.key'),
        '-out', path.join(temp, 'server.csr'), '-subj', '/CN=Comanda Loja']);
      await execute('openssl', ['x509', '-req', '-in', path.join(temp, 'server.csr'), '-CA', caCert, '-CAkey', caKey,
        '-set_serial', '0x' + (await import('node:crypto')).randomBytes(16).toString('hex'), '-days', '90', '-sha256',
        '-extfile', path.join(temp, 'extension.cnf'), '-out', path.join(temp, 'server.crt')]);
      await rename(path.join(temp, 'server.key'), key); await rename(path.join(temp, 'server.crt'), cert);
    }
    await Promise.all([chmod(caKey, 0o600), chmod(key, 0o600), chmod(caCert, 0o644), chmod(cert, 0o644)]);
    return { key, cert, caCert, changed: renew };
  } finally { await rm(temp, { recursive: true, force: true }); }
}
