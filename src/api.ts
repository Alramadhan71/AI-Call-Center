import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(public codes: string[]) {
    super(codes.join(", "));
  }
}

export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(["offline"]);
  }
  const data = await response.json().catch(() => null);
  if (response.ok && data) return data as T;
  const codes: string[] = data?.errors ?? ["server_error"];
  if (codes.includes("signed_out")) window.dispatchEvent(new Event("signed-out"));
  throw new ApiError(codes);
}

export const codesOf = (error: unknown) => (error instanceof ApiError ? error.codes : ["server_error"]);

// Loads a URL, reloads on demand, and optionally refreshes while the tab is visible.
export function useApi<T>(url: string | null, refreshSeconds = 0) {
  const [state, setState] = useState<{ url: string | null; data: T | null; errors: string[] | null }>({ url: null, data: null, errors: null });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!url) return;
    const run = ++latest.current;
    try {
      const data = await api<T>(url);
      if (run === latest.current) setState({ url, data, errors: null });
    } catch (error) {
      if (run === latest.current) setState((old) => ({ url, data: old.url === url ? old.data : null, errors: codesOf(error) }));
    }
  }, [url]);

  useEffect(() => {
    void reload();
    if (!refreshSeconds) return () => void latest.current++;
    const timer = window.setInterval(() => document.visibilityState === "visible" && void reload(), refreshSeconds * 1000);
    return () => {
      latest.current++;
      window.clearInterval(timer);
    };
  }, [reload, refreshSeconds]);

  const current = state.url === url;
  return { data: current ? state.data : null, errors: current ? state.errors : null, reload };
}
