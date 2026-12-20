import { createEmailSender } from './backend/infrastructure/email.mjs';
import { openDatabase } from './backend/infrastructure/database.mjs';
import { createRepositories } from './backend/infrastructure/repositories.mjs';
import { createSecurity } from './backend/infrastructure/security.mjs';
import { accountSecurityRepository } from './backend/infrastructure/account-security-repository.mjs';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { createStore } from './backend/application/store.mjs';
export { Problem, check } from './backend/domain/validation.mjs';
process.env.TZ = 'America/Maceio';
export function openStore(file, clock = Date.now, policy = {}) {
  const setting = (name, fallback, min, max) => {
    const value = process.env[name] === undefined ? fallback : Number(process.env[name]);
    if (!Number.isFinite(value) || value < min || value > max) throw Error('Configuração inválida: ' + name);
    return value;
  };
  policy = { idleAdmin: setting('COMANDA_ADMIN_IDLE_MINUTES', 15, 2, 60) * 60000,
    idleStaff: setting('COMANDA_STAFF_IDLE_MINUTES', 30, 2, 120) * 60000,
    lifetime: setting('COMANDA_SESSION_HOURS', 12, 1, 16) * 3600000, ...policy };
  const database = openDatabase(file);
  const keyFile = process.env.COMANDA_SECURITY_KEY_FILE || path.join(path.dirname(file), 'security.key');
  if (!existsSync(keyFile) && database.get('SELECT id FROM users WHERE totp_enabled=1 LIMIT 1')) {
    database.db.close();
    throw Error('A chave de segurança está ausente. Restaure security.key junto com o banco.');
  }
  return createStore({
    database,
    repositories: createRepositories(database),
    securityRepository: accountSecurityRepository(database),
    security: createSecurity(keyFile),
    sendEmail: policy.sendEmail || createEmailSender(),
    policy,
    clock,
  });
}
