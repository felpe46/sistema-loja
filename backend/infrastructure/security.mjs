import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const token = () => randomBytes(32).toString('hex');
export function protect(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + '.' + scryptSync(password, salt, 64).toString('hex');
}
export function verify(password, stored) {
  const [salt, hash] = (stored || '00000000000000000000000000000000.' + '0'.repeat(128)).split('.');
  return timingSafeEqual(scryptSync(String(password).slice(0, 129), salt, 64), Buffer.from(hash, 'hex'));
}
