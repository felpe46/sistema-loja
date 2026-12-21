import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../services/http';
type Loader<T> = (signal: AbortSignal) => Promise<T>;
interface Result<T> {
  loader: Loader<T>;
  data: T | null;
  error: string;
  loading: boolean;
  retryable?: boolean;
}
export function useResource<T>(loader: Loader<T>, pollMs = 0, revision: string | null = '') {
  const [result, setResult] = useState<Result<T>>({ loader, data: null, error: '', loading: true });
  const sequence = useRef(0),
    active = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const request = ++sequence.current;
    try {
      const data = await loader(controller.signal);
      if (!controller.signal.aborted && request === sequence.current) {
        setResult((previous) => previous.loader === loader && previous.data === data && !previous.error && !previous.loading
          ? previous : { loader, data, error: '', loading: false });
      }
      return data;
    } catch (problem) {
      if (!controller.signal.aborted && request === sequence.current)
        setResult((previous) => ({
          loader,
          data: previous.loader === loader && !(problem instanceof ApiError && [401, 403, 404].includes(problem.status))
            ? previous.data : null,
          retryable: !(problem instanceof ApiError) || problem.status === 0 || problem.status >= 500,
          loading: false,
          error: problem instanceof Error ? problem.message : 'Falha ao carregar.',
        }));
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [loader]);
  const refresh = useCallback(
    async (silent = false) => {
      if (!silent) setResult((previous) => ({ ...previous, loading: true }));
      return load();
    },
    [load],
  );
  useEffect(() => {
    if (revision === null) return;
    void load();
    // Uma resposta lenta precisa poder terminar antes da próxima consulta automática.
    const poll = () => {
      if (!document.hidden && !active.current) void load();
    };
    const resume = () => {
      if (!document.hidden) void load();
    };
    const timer = pollMs ? window.setInterval(poll, pollMs) : undefined;
    if (pollMs) document.addEventListener('visibilitychange', resume);
    return () => {
      active.current?.abort();
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [load, pollMs, revision]);
  // Transmissão ativa e leitura HTTP têm falhas independentes. Tente de novo após uma falha transitória.
  useEffect(() => {
    if (!revision || pollMs || !result.retryable || result.loader !== loader || active.current) return;
    const retry = window.setTimeout(() => void load(), 5000);
    return () => window.clearTimeout(retry);
  }, [load, loader, pollMs, result, revision]);
  const current = result.loader === loader;
  return {
    data: current ? result.data : null,
    error: current ? result.error : '',
    loading: !current || result.loading,
    refresh,
  };
}
