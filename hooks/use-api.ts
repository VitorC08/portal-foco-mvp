'use client';
import { useMemo, useSyncExternalStore } from 'react';

type Snapshot<T> = { data: T | null; error: string; loading: boolean };

function createStore<T>(path: string | null, timeoutMs: number) {
  const initial: Snapshot<T> = { data: null, error: '', loading: path !== null };
  let snapshot = initial;
  let controller: AbortController | null = null;
  const listeners = new Set<() => void>();
  const notify = (value: Snapshot<T>) => { snapshot = value; for (const listener of listeners) listener(); };
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initial,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (path && !controller) {
        const current = new AbortController();
        controller = current;
        fetch(path, { signal: AbortSignal.any([current.signal, AbortSignal.timeout(timeoutMs)]), cache: 'no-store' })
          .then(async response => {
            if (current.signal.aborted) return;
            if (response.status === 401) window.dispatchEvent(new Event('foco-session-expired'));
            if (!response.ok) {
              const body = await response.json().catch(() => ({})) as { error?: string };
              throw new Error(body.error || `Falha na consulta (HTTP ${response.status}).`);
            }
            const data = await response.json() as T;
            if (!current.signal.aborted) notify({ data, error: '', loading: false });
          })
          .catch(error => {
            if (!current.signal.aborted) notify({ data: null, loading: false, error: error.name === 'TimeoutError' ? 'A consulta excedeu o tempo de espera. Tente novamente.' : error.message });
          });
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) { controller?.abort(); controller = null; }
      };
    },
  };
}

export function useApi<T>(path: string | null, timeoutMs = 50000) {
  const store = useMemo(() => createStore<T>(path, timeoutMs), [path, timeoutMs]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}
