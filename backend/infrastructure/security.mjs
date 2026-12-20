import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual, createCipheriv, createDecipheriv } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import * as OTPAuth from 'otpauth';
const PROFILE = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
let running = 0;
const waiting = [];
async function derive(password, salt, options) {
  if (running >= 2) {
    if (waiting.length >= 64) throw Object.assign(new Error('Aguarde e tente novamente.'), { status: 503 });
    await new Promise((resolve) => waiting.push(resolve));
  } else running++;
  try {
    return await new Promise((resolve, reject) => scrypt(password, salt, 64, options,
      (error, value) => error ? reject(error) : resolve(value)));
  } finally {
    const next = waiting.shift();
    if (next) next(); else running--;
  }
}
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const token = () => randomBytes(32).toString('hex');
export async function protect(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt, PROFILE);
  return `scrypt$${PROFILE.N}$${PROFILE.r}$${PROFILE.p}$${salt}$${hash.toString('hex')}`;
}
export async function verify(password, stored) {
  const inputValid = typeof password === 'string' && Array.from(password).length <= 128;
  let salt = '0'.repeat(32), expected = '0'.repeat(128), options = PROFILE;
  if (/^[a-f0-9]{32}\.[a-f0-9]{128}$/.test(stored || '')) {
    [salt, expected] = stored.split('.');
    options = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
  } else if (/^scrypt\$32768\$8\$3\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(stored || '')) {
    [, , , , salt, expected] = stored.split('$');
  }
  const actual = await derive(inputValid ? password : '', salt, options);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex')) && inputValid;
}
export const needsUpgrade = (stored) => !String(stored).startsWith('scrypt$32768$8$3$');
export function createSecurity(keyFile) {
  if (!existsSync(keyFile)) {
    try { writeFileSync(keyFile, randomBytes(32), { mode: 0o600, flag: 'wx' }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  chmodSync(keyFile, 0o600);
  const key = readFileSync(keyFile);
  if (key.length !== 32) throw Error('Chave de segurança inválida. Restaure a chave junto com o backup.');
  const encrypt = (text) => {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, nonce);
    const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
  };
  const decrypt = (text) => {
    const value = Buffer.from(text, 'base64'), decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12));
    decipher.setAuthTag(value.subarray(12, 28));
    return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString('utf8');
  };
  const totp = (secret, login = '') => new OTPAuth.TOTP({ issuer: 'Comanda', label: login,
    algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) });
  return { digest, token, protect, verify, needsUpgrade, encrypt, decrypt,
    emailCodeHash: (value) => createHmac('sha256', key).update('email-code:' + value).digest('hex'),
    csrf: (sessionToken) => createHmac('sha256', key).update('csrf:' + sessionToken).digest('hex'),
    equal: (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) &&
      timingSafeEqual(Buffer.from(a), Buffer.from(b)),
    mfaSecret: () => new OTPAuth.Secret({ size: 20 }).base32,
    mfaUri: (secret, login) => totp(secret, login).toString(),
    mfaCounter: (secret, value, now) => {
      if (!/^\d{6}$/.test(value || '')) return null;
      const delta = totp(secret).validate({ token: value, timestamp: now, window: 1 });
      return delta === null ? null : Math.floor(now / 30000) + delta;
    },
    recoveryCodes: () => Array.from({ length: 10 }, () => randomBytes(12).toString('hex').match(/.{1,4}/g).join('-')),
  };
}
