// Loads data from a GET endpoint and reloads when the path changes.
// Keeps the previous data while the next request is running, so tables do not jump.
// "loading" turns true in the same render in which the path changes, not one frame later.

import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";

interface ApiState<T> {
  data?: T;
  error?: unknown;
  loadedPath?: string | null; // the path the current data/error belongs to
  inFlight: boolean;
}

export function useApi<T>(path: string | null, options: { minLoadingMs?: number } = {}) {
  const [state, setState] = useState<ApiState<T>>({ inFlight: false });
  const [version, setVersion] = useState(0);
  const { minLoadingMs = 0 } = options;

  useEffect(() => {
    if (path === null) return;
    let cancelled = false;
    setState((previous) => ({ data: previous.data, loadedPath: previous.loadedPath, inFlight: true }));
    const delay = new Promise((resolve) => setTimeout(resolve, minLoadingMs));
    Promise.all([api<T>(path), delay]).then(
      ([data]) => !cancelled && setState({ data, loadedPath: path, inFlight: false }),
      (error: unknown) => !cancelled && setState((previous) => ({ data: previous.data, error, loadedPath: path, inFlight: false })),
    );
    return () => {
      cancelled = true;
    };
  }, [path, version, minLoadingMs]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const loading = path !== null && (state.inFlight || state.loadedPath !== path);
  return { data: state.data, error: state.error, loading, reload };
}
