import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('../../scripts/print-thermal.ps1', import.meta.url));
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const date = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Maceio',
});
const amount = (value) => money.format(value / 100);

export function receiptRows(job) {
  const receipt = JSON.parse(job.payload);
  const rows = [
    'MAC BURGUER DO JOAQUIM',
    job.kind === 'copy' ? 'SALÃO • REIMPRESSÃO'
      : job.kind === 'addition' ? 'SALÃO • COMANDA ATUALIZADA' : 'SALÃO • NOVA COMANDA',
    'Pedido #' + receipt.number + ' • ' + date.format(receipt.at),
    'Cliente: ' + receipt.customer,
    '',
  ];
  const additions = receipt.lines.filter((line) => line.added > 0);
  const append = (line, qty) => {
    rows.push(qty + '× ' + line.name + '  ' + amount(line.price * qty));
    if (line.notes) rows.push('Obs.: ' + line.notes);
  };
  if (receipt.addition) {
    rows.push('ACRÉSCIMOS DESTA COMANDA');
    additions.forEach((line) => append(line, line.added));
    rows.push('');
  }
  rows.push('PEDIDO COMPLETO');
  receipt.lines.forEach((line) => append(line, line.qty));
  rows.push('', 'TOTAL: ' + amount(receipt.total), 'Recebido: ' + amount(receipt.paid),
    'Saldo a receber: ' + amount(receipt.balance));
  return rows;
}

export function sendWindowsReceipt(job, queue, width) {
  const payload = JSON.stringify({ queue, width, document: 'Comanda Salão ' + job.id, rows: receiptRows(job) });
  return new Promise((resolve) => {
    const child = execFile('powershell.exe', [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper,
    ], { windowsHide: true, timeout: 40000 }, (error) => {
      if (!error) resolve({ status: 'sent' });
      else if (error.code === 20) resolve({ status: 'retry', error: 'Térmica indisponível. Confira a fila do Windows.' });
      else if (error.code === 21 || error.code === 'ENOENT')
        resolve({ status: 'failed', error: 'Confira a configuração e o adaptador da térmica.' });
      else resolve({ status: 'uncertain', error: 'Confira a impressora antes de reimprimir.' });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(payload, 'utf8');
  });
}

export function startWindowsPrinting(jobs, {
  queue = process.env.COMANDA_THERMAL_PRINTER?.trim(),
  width = Number(process.env.COMANDA_THERMAL_WIDTH_MM ?? 80),
  platform = process.platform,
  disabled = process.env.COMANDA_DEV === '1',
  adapter = sendWindowsReceipt,
} = {}) {
  const configured = !disabled && platform === 'win32' && !!queue && [58, 80].includes(width);
  jobs.configure(configured);
  if (!configured) return () => {};
  let stopped = false;
  let timer;
  const next = async () => {
    try {
      const job = jobs.claim(Date.now(), queue);
      if (job) {
        let outcome;
        try { outcome = await adapter(job, queue, width); }
        catch { outcome = { status: 'uncertain', error: 'Confira a impressora antes de reimprimir.' }; }
        jobs.finish(job, outcome, Date.now());
      }
    } catch (error) {
      console.error('Fila de impressão:', error.message);
    } finally {
      if (!stopped) timer = setTimeout(next, 1000);
    }
  };
  timer = setTimeout(next, 0);
  return () => { stopped = true; clearTimeout(timer); };
}
