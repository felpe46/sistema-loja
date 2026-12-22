export function createPrintJobs({ get, all, run, tx }) {
  let localConfigured = false;
  let agentSeen = 0;
  const configured = () => localConfigured || (agentSeen > 0 && Date.now() - agentSeen < 60000);
  const insert = (orderId, actor, now, kind, payload, originalId = null) => Number(run(
    'INSERT INTO print_jobs(order_id,actor,created,kind,payload,original_id) VALUES(?,?,?,?,?,?)',
    orderId, actor, now, kind, payload, originalId,
  ).lastInsertRowid);
  const finish = (job, outcome, now) => {
    let { status, error = null } = outcome;
    const retry = status === 'retry';
    if (retry) status = 'queued';
    return run(`UPDATE print_jobs SET status=?,error=?,next_attempt=?
      WHERE id=? AND status='sending' AND next_attempt=? AND destination=?`,
    status, error, retry ? now + 5000 * 2 ** Math.min(job.attempts - 1, 4) : 0,
    job.id, job.lease, job.destination).changes > 0;
  };
  return {
    configure: (ready) => { localConfigured = ready; },
    heartbeat: () => { agentSeen = Date.now(); },
    exists: (id) => !!get('SELECT 1 FROM print_jobs WHERE id=?', id),
    list: (orderId) => ({
      configured: configured(),
      jobs: all(`SELECT id,kind,created,status,error FROM print_jobs
        WHERE order_id=? ORDER BY id DESC`, orderId),
    }),
    pending: () => ({
      configured: configured(),
      orders: all(`SELECT o.id,o.customer,o.order_number,COUNT(*) AS pending
        FROM print_jobs p JOIN orders o ON o.id=p.order_id
        WHERE p.resolved=0 AND p.status IN ('queued','sending','failed','uncertain')
        GROUP BY o.id ORDER BY MAX(p.id) DESC LIMIT 30`),
    }),
    enqueue(order, before, actor, now) {
      const quantities = new Map(before?.lines.map((line) => [line.id, line.qty]));
      const lines = order.lines.map(({ id, name, qty, notes, price }) => ({
        name, qty, notes, price, added: qty - (quantities.get(id) ?? 0),
      }));
      const payload = JSON.stringify({
        number: order.order_number ?? order.id, customer: order.customer,
        at: now, total: order.total, paid: order.paid, balance: order.balance, lines, addition: !!before,
      });
      return insert(order.id, actor, now, before ? 'addition' : 'initial', payload);
    },
    copy(orderId, jobId, actor, now) {
      const original = get('SELECT * FROM print_jobs WHERE id=? AND order_id=?', jobId, orderId);
      if (!original) return null;
      if (['queued', 'sending'].includes(original.status)) return original.id;
      if (original.status === 'failed') {
        run("UPDATE print_jobs SET status='queued', attempts=0, next_attempt=0, error=NULL WHERE id=?", original.id);
        return original.id;
      }
      const rootId = original.original_id ?? original.id;
      const pendingCopy = get(`SELECT id FROM print_jobs WHERE original_id=? AND order_id=?
        AND status IN ('queued','sending') ORDER BY id DESC LIMIT 1`, rootId, orderId);
      if (pendingCopy) return pendingCopy.id;
      const id = insert(orderId, actor, now, 'copy', original.payload, rootId);
      // A pendência passa para a nova tentativa solicitada pelo atendente.
      if (original.status === 'uncertain') run('UPDATE print_jobs SET resolved=1 WHERE id=?', original.id);
      return id;
    },
    claim(now, destination) {
      return tx(() => {
        // Um envio interrompido pode ter chegado ao spooler. Aguarde conferência.
        run(`UPDATE print_jobs SET status='uncertain',error='Confira a impressora antes de reimprimir.'
          WHERE status='sending' AND next_attempt<=?`, now);
        const job = get(`SELECT queued.* FROM print_jobs queued
          WHERE queued.status='queued' AND queued.next_attempt<=?
          AND NOT EXISTS (SELECT 1 FROM print_jobs earlier WHERE earlier.order_id=queued.order_id
            AND earlier.id<queued.id AND earlier.status IN ('queued','sending','failed'))
          AND NOT EXISTS (SELECT 1 FROM print_jobs active WHERE active.status='sending')
          ORDER BY queued.id LIMIT 1`, now);
        if (!job) return null;
        // Inclui margem sobre o limite de execução do adaptador Windows.
        const lease = now + 120000;
        run(`UPDATE print_jobs SET status='sending', attempts=attempts+1,
          next_attempt=?,destination=?,error=NULL WHERE id=?`, lease, destination, job.id);
        return { ...job, destination, attempts: job.attempts + 1, lease };
      });
    },
    finish,
    finishRemote(id, lease, outcome, now, destination) {
      return tx(() => {
        const job = get('SELECT id,attempts,next_attempt AS lease,destination,status FROM print_jobs WHERE id=?', id);
        return !!job && job.status === 'sending' && job.lease === lease && lease > now &&
          job.destination === destination && finish(job, outcome, now);
      });
    },
  };
}
