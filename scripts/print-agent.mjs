import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sendWindowsReceipt } from '../backend/infrastructure/windows-printing.mjs';

export function printAgentConfig(values) {
  const url = new URL(values.COMANDA_PRINT_SERVER_URL || '');
  if (url.protocol !== 'https:' || url.username || url.password ||
    url.pathname !== '/' || url.search || url.hash) {
    throw Error('Configure COMANDA_PRINT_SERVER_URL com a origem HTTPS do sistema.');
  }
  const token = values.COMANDA_PRINT_AGENT_TOKEN || '';
  if (!/^[a-f0-9]{64}$/i.test(token)) throw Error('Token de impressão inválido.');
  const queue = values.COMANDA_THERMAL_PRINTER?.trim() || '';
  if (!queue || queue.length > 100 || /[\r\n]/.test(queue)) throw Error('Informe a fila da térmica no Windows.');
  const width = Number(values.COMANDA_THERMAL_WIDTH_MM || 80);
  if (![58, 80].includes(width)) throw Error('A largura da térmica deve ser 58 ou 80 mm.');
  return { origin: url.origin, token, queue, width };
}

export async function runPrintAgentOnce(config, { request = fetch, print = sendWindowsReceipt } = {}) {
  async function post(route, payload = {}) {
    const response = await request(config.origin + '/api/print-agent/' + route, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error || 'Falha de comunicação com o servidor.');
      error.status = response.status;
      throw error;
    }
    return result;
  }
  await post('heartbeat');
  const { job } = await post('claim');
  if (!job) return null;
  let outcome;
  try {
    outcome = await print(job, config.queue, config.width);
  } catch {
    outcome = { status: 'uncertain', error: 'Confira a térmica antes de reimprimir.' };
  }
  await post('result', { id: job.id, lease: job.lease, ...outcome });
  return { id: job.id, status: outcome.status };
}

async function main() {
  const configFile = process.env.COMANDA_PRINT_AGENT_CONFIG ||
    'C:/ProgramData/ComandaPrintAgent/agent.env';
  if (!existsSync(configFile)) throw Error('Configuração do agente não encontrada: ' + configFile);
  process.loadEnvFile(configFile);
  const config = printAgentConfig(process.env);
  console.log('Agente de impressão iniciado.');
  while (true) {
    let delay = 2000;
    try {
      const result = await runPrintAgentOnce(config);
      if (result) {
        console.log('Comanda #' + result.id + ': ' + result.status);
        delay = 200;
      }
    } catch (error) {
      console.error('Agente de impressão:', error.message);
      if (error.status === 401 || error.status === 403) throw error;
      delay = 5000;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
