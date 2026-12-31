"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "./api";
import { ApiError } from "./api/client";

const POLL = 3000;
/** For what hardly ever changes, such as the signed-in person and the settings. */
export const RARELY = 60000;

const toApiError = (error: unknown) =>
  error instanceof ApiError ? error : new ApiError("server_error", "Something went wrong. Try again.");

/**
 * Loads, then refreshes while the page is visible; the next refresh waits for the last one to finish. The last
 * good data stays through a lost connection, and with `keep` also while another key loads.
 */
export function useData<R>(load: () => Promise<R>, key: string, { every = POLL, keep = false } = {}) {
  const [state, setState] = useState<{ key: string; data?: R; error?: ApiError; at?: string }>({ key });
  const loader = useRef(load);
  const latest = useRef(0);
  useEffect(() => { loader.current = load; });

  const reload = useCallback(async () => {
    const turn = (latest.current += 1);
    try {
      const data = await loader.current();
      if (turn === latest.current) setState({ key, data, at: new Date().toISOString() });
    } catch (error) {
      if (turn !== latest.current) return;
      setState((old) => ({ ...(old.key === key || keep ? old : {}), key, error: toApiError(error) }));
    }
  }, [key, keep]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!document.hidden) await reload();
      if (!stopped) timer = setTimeout(poll, every);
    };
    void reload().then(() => { if (!stopped) timer = setTimeout(poll, every); });
    const stop = api.demo?.subscribe(() => void reload());
    return () => { stopped = true; clearTimeout(timer); stop?.(); };
  }, [reload, every]);

  const current = state.key === key || keep ? state : { key };
  return {
    data: current.data, error: current.error, at: current.at, reload,
    loading: current.data === undefined && current.error === undefined,
  };
}

/** Runs one change at a time, so a double press acts once. */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();
  const busy = useRef(false);
  const run = useCallback(async (change: () => Promise<unknown>): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setError(undefined);
    try {
      await change();
      return true;
    } catch (caught) {
      setError(toApiError(caught));
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, []);
  return { run, pending, error, clear: useCallback(() => setError(undefined), []) };
}

/** Asks before an in-app link leaves a page with unsaved work. */
export function useLeaveGuard(dirty: boolean, ask: (to: string) => void) {
  const asked = useRef(ask);
  useEffect(() => { asked.current = ask; });
  useEffect(() => {
    if (!dirty) return;
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      // Before the framework's own handler, which leaves a prevented click alone.
      event.preventDefault();
      asked.current(url.pathname + url.search);
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [dirty]);
}

const subscribeOnline = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => { window.removeEventListener("online", notify); window.removeEventListener("offline", notify); };
};
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

export function save({ filename, blob }: { filename: string; blob: Blob }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
