import { ApiEnvelope, PaginationMeta } from '@/types/lms';

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

let accessTokenStore: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  accessTokenStore = token;
}

export function getAccessToken(): string | null {
  return accessTokenStore;
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        setAccessToken(null);
        return null;
      }
      const json = (await res.json()) as ApiEnvelope<{ accessToken: string }>;
      if (json.success && json.data?.accessToken) {
        setAccessToken(json.data.accessToken);
        return json.data.accessToken;
      }
      setAccessToken(null);
      return null;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export interface ApiResult<T> {
  data: T;
  meta: (PaginationMeta & { technicalSupportOnly?: boolean }) | null;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true
): Promise<ApiResult<T>> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (accessTokenStore) {
    headers.set('Authorization', `Bearer ${accessTokenStore}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && retryOn401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiRequest<T>(path, options, false);
    }
  }

  const json = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!res.ok || !json || !json.success) {
    throw new ApiClientError(
      res.status,
      json?.error?.code || 'REQUEST_FAILED',
      json?.error?.message || `HTTP ${res.status}`,
      json?.error?.details
    );
  }

  return {
    data: json.data,
    meta: json.meta,
  };
}

export async function downloadAuthorizedFile(
  path: string,
  fallbackFileName: string,
  retryOn401 = true
): Promise<void> {
  const headers = new Headers();
  if (accessTokenStore) {
    headers.set('Authorization', `Bearer ${accessTokenStore}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && retryOn401) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return downloadAuthorizedFile(path, fallbackFileName, false);
    }
  }

  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as ApiEnvelope<null> | null;
    throw new ApiClientError(
      res.status,
      json?.error?.code || 'DOWNLOAD_FAILED',
      json?.error?.message || `Download failed (HTTP ${res.status})`,
      json?.error?.details
    );
  }

  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const fileName = match?.[1] || fallbackFileName;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
