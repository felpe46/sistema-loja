import { useSyncExternalStore } from 'react';
import { useResource } from '../../shared/useResource';

type Channel = 'connecting' | 'live' | 'fallback' | 'hidden';
interface Snapshot {
  channel: Channel;
  revision: string | null;
}
let snapshot: Snapshot = { channel: 'connecting', revision: null };
const listeners = new Set<() => void>();

function publish(channel: Channel, revision: string | null = null) {
  // O servidor repete a revisão para confirmar que a conexão continua ativa.
  if (snapshot.channel === channel && snapshot.revision === revision) return;
  snapshot = { channel, revision };
  for (const notify of listeners) notify();
}

function connect() {
  let source: EventSource | undefined;
  let timer: number | undefined;

  function stop() {
    window.clearTimeout(timer);
    source?.close();
    source = undefined;
  }
  function fallback() {
    stop();
    publish('fallback', 'poll');
    if (typeof EventSource !== 'undefined') timer = window.setTimeout(start, 10000);
  }
  function start() {
    stop();
    if (document.hidden) return publish('hidden');
    if (typeof EventSource === 'undefined') return fallback();
    try {
      const stream = new EventSource('/api/orders/events');
      source = stream;
      // Detecta também intermediários que aceitam a conexão e retêm os eventos.
      timer = window.setTimeout(fallback, 4000);
      stream.onmessage = (event) => {
        if (source !== stream) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(fallback, 35000);
        publish('live', event.data);
      };
      stream.onerror = () => {
        if (source === stream) fallback();
      };
      stream.addEventListener('restricted', () => {
        if (source !== stream) return;
        fallback();
        window.dispatchEvent(new Event('account-restricted'));
      });
    } catch {
      fallback();
    }
  }
  start();
  document.addEventListener('visibilitychange', start);
  window.addEventListener('online', start);
  window.addEventListener('offline', fallback);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', start);
    window.removeEventListener('online', start);
    window.removeEventListener('offline', fallback);
  };
}

// O cabeçalho e a página compartilham uma conexão por aba.
let disconnect: (() => void) | undefined;
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) disconnect = connect();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      disconnect?.();
      disconnect = undefined;
      snapshot = { channel: 'connecting', revision: null };
    }
  };
}
const readSnapshot = () => snapshot;
export function useOrderUpdates() {
  return useSyncExternalStore(subscribe, readSnapshot);
}

export function useOrderResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const { channel, revision } = useOrderUpdates();
  const resource = useResource(load, channel === 'fallback' ? 5000 : 0, revision);
  return { ...resource, live: channel === 'live' };
}
