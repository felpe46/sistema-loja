import { check } from '../domain/validation.mjs';

export function createOrderEvents(store) {
  const clients = new Map();

  function send(res, identity, revision) {
    try {
      // A conexão não conta como atividade nem mantém uma sessão revogada viva.
      store.account.access(store.account.live(identity));
      if (!res.write('data: ' + revision + '\n\n')) {
        // Um consumidor lento retoma com a última revisão, sem enfileirar pedidos.
        clients.delete(res);
        res.destroy();
      }
    } catch (error) {
      clients.delete(res);
      if (error.status === 401 || error.status === 403) {
        res.end('event: restricted\ndata: reload\n\n');
      } else {
        console.error('Falha no fluxo de pedidos:', error.message);
        res.destroy();
      }
    }
  }

  function broadcast(revision) {
    for (const [res, identity] of clients) send(res, identity, revision);
  }
  const unsubscribe = store.subscribe(broadcast);
  const heartbeat = setInterval(() => broadcast(store.revision), 15000);

  function connect(res, user) {
    const { id, sessionId } = user;
    const count = [...clients.values()].filter((client) => client.sessionId === sessionId).length;
    check(count < 8 && clients.size < 256, 'Limite de conexões simultâneas atingido.', 429);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    const identity = { id, sessionId };
    clients.set(res, identity);
    res.once('close', () => clients.delete(res));
    res.once('error', () => clients.delete(res));
    send(res, identity, store.revision);
  }

  function close() {
    clearInterval(heartbeat);
    unsubscribe();
    for (const res of clients.keys()) res.end();
    clients.clear();
  }
  return { connect, close };
}
