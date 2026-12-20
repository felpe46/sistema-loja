import { readFileSync } from 'node:fs';
import { createHash, createPrivateKey, X509Certificate } from 'node:crypto';
export function readTlsContext(keyPath, certPath) {
  const key = readFileSync(keyPath), cert = readFileSync(certPath);
  if (!new X509Certificate(cert).checkPrivateKey(createPrivateKey(key)))
    throw Error('A chave e o certificado HTTPS não correspondem.');
  return { key, cert, signature: createHash('sha256').update(key).update(cert).digest('hex') };
}
