import { timingSafeEqual } from 'node:crypto';
import { check } from '../domain/validation.mjs';

const destination = 'agente-da-loja';

function authorized(header, secret) {
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(header || '');
  return !!secret && !!match && timingSafeEqual(
    Buffer.from(match[1], 'hex'), Buffer.from(secret, 'hex'),
  );
}

export async function printAgentRoutes({ req, url, jobs, secret, body, json }) {
  if (!url.pathname.startsWith('/api/print-agent/')) return false;
  check(req.method === 'POST', 'Página não encontrada.', 404);
  check(authorized(req.headers.authorization, secret), 'Agente não autorizado.', 401);
  check(!req.headers.origin && req.headers['sec-fetch-site'] !== 'cross-site', 'Origem inválida.', 403);
  const data = await body(req);
  if (url.pathname === '/api/print-agent/heartbeat') {
    jobs.heartbeat();
    json(200, { connected: true });
    return true;
  }
  if (url.pathname === '/api/print-agent/claim') {
    jobs.heartbeat();
    const job = jobs.claim(Date.now(), destination);
    json(200, { job: job ? {
      id: job.id, lease: job.lease, kind: job.kind, payload: job.payload,
    } : null });
    return true;
  }
  if (url.pathname === '/api/print-agent/result') {
    check(Number.isSafeInteger(data.id) && data.id > 0 &&
      Number.isSafeInteger(data.lease) && data.lease > 0 &&
      ['sent', 'retry', 'failed', 'uncertain'].includes(data.status) &&
      (data.error === undefined || (typeof data.error === 'string' && data.error.length <= 180)),
    'Resultado de impressão inválido.');
    check(jobs.finishRemote(data.id, data.lease, {
      status: data.status, error: data.error ?? null,
    }, Date.now(), destination), 'Comanda já resolvida ou reserva expirada.', 409);
    json(200, { accepted: true });
    return true;
  }
  return false;
}
