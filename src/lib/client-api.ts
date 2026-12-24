'use client';

import { useEffect, useState, useCallback, useRef } from 'react';

export async function apiFetch<T>(input: RequestInfo, init: RequestInit = {}): Promise<T> {
  const res = await fetch(input, {
    credentials: 'include',
    headers: { Accept: 'application/json', ...(init.headers ?? {}) },
    ...init,
  });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error ?? `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return body as T;
}

export async function postJSON<T>(url: string, data: unknown): Promise<T> {
  return apiFetch<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function patchJSON<T>(url: string, data: unknown): Promise<T> {
  return apiFetch<T>(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!!url);

  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    if (!url) {
      requestId.current += 1;
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    const current = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<T>(url);
      if (current !== requestId.current) return;
      setData(result);
    } catch (err) {
      if (current !== requestId.current) return;
      setData(null);
      setError((err as Error).message);
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    setData(null);
    if (!url) {
      requestId.current += 1;
      setLoading(false);
      return;
    }
    void refresh();
  }, [url, refresh]);

  return { data, error, loading, refresh, setData };
}
