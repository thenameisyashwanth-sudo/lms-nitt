import { ApiEnvelope, AuthPayload, PaginationMeta } from '@/types/lms';

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

let accessTokenStore: string | null = null;
let refreshPromise: Promise<AuthPayload | null> | null = null;
let authEpoch = 0;
let appointmentId: string | null = null;

export function setAppointment(id: string | null) {
  appointmentId = id;
}

type AuthRefreshListener = {
  onRefreshed?: (payload: AuthPayload) => void;
  onRefreshFailed?: () => void;
};
let authListeners: AuthRefreshListener = {};

export function registerAuthListeners(listeners: AuthRefreshListener) {
  authListeners = listeners;
}

export function bumpAuthEpoch() {
  authEpoch += 1;
}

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

export async function refreshAccessToken(): Promise<AuthPayload | null> {
  if (refreshPromise) return refreshPromise;

  const startEpoch = authEpoch;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (startEpoch !== authEpoch) {
        return null;
      }
      if (!res.ok) {
        setAccessToken(null);
        authListeners.onRefreshFailed?.();
        return null;
      }
      const json = (await res.json()) as ApiEnvelope<AuthPayload>;
      if (startEpoch !== authEpoch) {
        return null;
      }
      if (json.success && json.data?.accessToken) {
        setAccessToken(json.data.accessToken);
        authListeners.onRefreshed?.(json.data);
        return json.data;
      }
      setAccessToken(null);
      authListeners.onRefreshFailed?.();
      return null;
    } catch {
      if (startEpoch === authEpoch) {
        setAccessToken(null);
        authListeners.onRefreshFailed?.();
      }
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
  const selected = appointmentId;
  if (selected && !path.startsWith('/auth/')) headers.set('X-Active-Assignment', selected);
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
    if (newToken && selected === appointmentId) {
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

export async function fetchAllPages<T>(
  basePath: string,
  pageSize = 100,
  maxPages = 20
): Promise<T[]> {
  const results: T[] = [];
  const sep = basePath.includes('?') ? '&' : '?';
  for (let page = 1; page <= maxPages; page++) {
    const res = await apiRequest<T[]>(`${basePath}${sep}page=${page}&limit=${pageSize}`);
    results.push(...res.data);
    if (!res.meta || page >= res.meta.totalPages || res.data.length < pageSize) {
      break;
    }
  }
  return results;
}

export async function downloadAuthorizedFile(
  path: string,
  fallbackFileName: string,
  retryOn401 = true
): Promise<void> {
  const headers = new Headers();
  const selected = appointmentId;
  if (selected) headers.set('X-Active-Assignment', selected);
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
    if (newToken && selected === appointmentId) {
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
  const utf8Match = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  const plainMatch =
    disposition.match(/filename\s*=\s*"([^"]+)"/i) ?? disposition.match(/filename\s*=\s*([^;]+)/i);
  let fileName = fallbackFileName;
  if (utf8Match?.[1]) {
    try {
      fileName = decodeURIComponent(utf8Match[1].trim());
    } catch {
      fileName = utf8Match[1].trim();
    }
  } else if (plainMatch?.[1]) {
    fileName = plainMatch[1].trim();
  }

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
