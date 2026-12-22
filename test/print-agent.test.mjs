import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { httpFixture } from './http-fixture.mjs';
import { openDatabase } from '../backend/infrastructure/database.mjs';
import { createPrintJobs } from '../backend/infrastructure/print-jobs.mjs';
import { printAgentConfig, runPrintAgentOnce } from '../scripts/print-agent.mjs';

const token = 'a'.repeat(64);
const config = (fixture) => ({
  origin: new URL(fixture.url).origin, token, queue: 'Termica da loja', width: 80,
});
const headers = { Authorization: 'Bearer ' + token };

test('agente autentica, imprime inicial e acréscimo uma vez e atualiza o estado', async (t) => {
  const fixture = await httpFixture(t, { COMANDA_PRINT_AGENT_TOKEN: token, COMANDA_THERMAL_PRINTER: '' });
  const admin = await fixture.setup();
  await fixture.json('/products', 'POST', { name: 'Pão', category: 'Lanches', price: 1200 }, admin);
  const [product] = await fixture.json('/products', 'GET', undefined, admin);
  const payload = { customer: 'Maria', order_type: 'salao',
    items: [{ product: product.id, price: 1200, qty: 1, notes: 'Sem cebola' }] };
  const order = await fixture.json('/orders', 'POST', payload, admin);
  assert.equal((await fixture.json('/orders/' + order.id + '/print-jobs', 'GET', undefined, admin)).configured, false);
  assert.equal((await fixture.request('/print-agent/claim', 'POST', {}, admin)).status, 401);
  assert.equal((await fixture.request('/print-agent/claim', 'POST', {}, undefined,
    { Authorization: 'Bearer ' + 'b'.repeat(64) })).status, 401);
  const printed = [];
  const print = async (job, queue, width) => {
    printed.push({ job, queue, width });
    return { status: 'sent' };
  };
  assert.deepEqual(await runPrintAgentOnce(config(fixture), { print }), { id: order.print_job, status: 'sent' });
  assert.equal(printed[0].queue, 'Termica da loja');
  assert.equal(printed[0].width, 80);
  assert.equal(JSON.parse(printed[0].job.payload).customer, 'Maria');
  assert.equal((await fixture.json('/orders/' + order.id + '/print-jobs', 'GET', undefined, admin)).jobs[0].status, 'sent');
  assert.equal((await fixture.json('/orders/print-pending', 'GET', undefined, admin)).configured, true);
  assert.equal(await runPrintAgentOnce(config(fixture), { print }), null);
  assert.equal(printed.length, 1);
  const original = await fixture.json('/orders/' + order.id, 'GET', undefined, admin);
  const addition = await fixture.json('/orders/' + order.id + '/items', 'POST', {
    opened: original.opened, items: payload.items,
  }, admin);
  assert.deepEqual(await runPrintAgentOnce(config(fixture), { print }), { id: addition.print_job, status: 'sent' });
  assert.equal(printed[1].job.kind, 'addition');
  assert.equal(JSON.parse(printed[1].job.payload).lines[0].added, 1);
  assert.equal(printed.length, 2);
  assert.deepEqual((await fixture.json('/orders/print-pending', 'GET', undefined, admin)).orders, []);
});

test('reserva expirada ou confirmação repetida não duplica uma comanda', async (t) => {
  const fixture = await httpFixture(t, { COMANDA_PRINT_AGENT_TOKEN: token, COMANDA_THERMAL_PRINTER: '' });
  const admin = await fixture.setup();
  await fixture.json('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 900 }, admin);
  const [product] = await fixture.json('/products', 'GET', undefined, admin);
  const order = await fixture.json('/orders', 'POST', { customer: 'João', order_type: 'salao',
    items: [{ product: product.id, price: 900, qty: 1 }] }, admin);
  const first = (await fixture.json('/print-agent/claim', 'POST', {}, undefined, headers)).job;
  assert.equal(first.id, order.print_job);
  assert.equal((await fixture.json('/print-agent/claim', 'POST', {}, undefined, headers)).job, null);
  assert.equal((await fixture.request('/print-agent/result', 'POST', {
    id: first.id, lease: first.lease + 1, status: 'sent',
  }, undefined, headers)).status, 409);
  assert.equal((await fixture.request('/print-agent/result', 'POST', {
    id: first.id, lease: first.lease, status: 'unknown',
  }, undefined, headers)).status, 400);
  const db = openDatabase(path.join(fixture.data, 'comanda.sqlite'));
  fixture.trackDb(db.db);
  const jobs = createPrintJobs(db);
  assert.equal(jobs.finishRemote(first.id, first.lease, { status: 'sent' }, first.lease, 'agente-da-loja'), false);
  assert.equal(jobs.claim(first.lease + 1, 'agente-da-loja'), null);
  assert.equal((await fixture.request('/print-agent/result', 'POST', {
    id: first.id, lease: first.lease, status: 'sent',
  }, undefined, headers)).status, 409);
  assert.equal((await fixture.json('/orders/' + order.id + '/print-jobs', 'GET', undefined, admin)).jobs[0].status, 'uncertain');
});

test('agente usa o domínio público e marca falha incerta sem reimprimir', async (t) => {
  const host = 'pedidos.macburguerdojoaquim.com.br';
  const fixture = await httpFixture(t, { COMANDA_PRINT_AGENT_TOKEN: token,
    COMANDA_TUNNEL_HOST: host, COMANDA_THERMAL_PRINTER: '' });
  const admin = await fixture.setup();
  await fixture.json('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 900 }, admin);
  const [product] = await fixture.json('/products', 'GET', undefined, admin);
  const order = await fixture.json('/orders', 'POST', { customer: 'Ana', order_type: 'salao',
    items: [{ product: product.id, price: 900, qty: 1 }] }, admin);
  const request = (url, options) => new Promise((resolve, reject) => {
    const call = http.request(url, { method: options.method, headers: { ...options.headers,
      Host: host, 'CF-Connecting-IP': '203.0.113.10', 'X-Forwarded-Proto': 'https',
      'Content-Length': Buffer.byteLength(options.body) } }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: response.statusCode })));
    });
    call.on('error', reject);
    call.end(options.body);
  });
  const result = await runPrintAgentOnce(config(fixture), { request,
    print: async () => { throw Error('Falha durante o envio ao Windows'); } });
  assert.deepEqual(result, { id: order.print_job, status: 'uncertain' });
  assert.equal((await fixture.json('/orders/' + order.id + '/print-jobs', 'GET', undefined, admin)).jobs[0].status, 'uncertain');
  assert.equal(await runPrintAgentOnce(config(fixture), { request }), null);
});

test('agente exige configuração HTTPS, token e fila válidos', () => {
  assert.throws(() => printAgentConfig({ COMANDA_PRINT_SERVER_URL: 'http://example.com' }), /HTTPS/);
  assert.throws(() => printAgentConfig({ COMANDA_PRINT_SERVER_URL: 'https://example.com',
    COMANDA_PRINT_AGENT_TOKEN: token }), /fila/);
  assert.deepEqual(printAgentConfig({ COMANDA_PRINT_SERVER_URL: 'https://example.com',
    COMANDA_PRINT_AGENT_TOKEN: token, COMANDA_THERMAL_PRINTER: 'Termica', COMANDA_THERMAL_WIDTH_MM: '58' }),
  { origin: 'https://example.com', token, queue: 'Termica', width: 58 });
});
