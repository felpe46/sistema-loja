import { useCallback, useEffect, useRef, useState } from 'react';
type Loader<T> = (signal: AbortSignal) => Promise<T>;
interface Result<T> {
  loader: Loader<T>;
  data: T | null;
  error: string;
  loading: boolean;
}
export function useResource<T>(loader: Loader<T>, pollMs = 0) {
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
          data: previous.loader === loader ? previous.data : null,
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
  }, [load, pollMs]);
  const current = result.loader === loader;
  return {
    data: current ? result.data : null,
    error: current ? result.error : '',
    loading: !current || result.loading,
    refresh,
  };
}
