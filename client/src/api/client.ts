import { getStoredToken } from '../lib/token';
import type { ApiErrorEnvelope, ApiFieldDetail, ApiResponse } from '../types/api';

export class ApiError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: unknown;
  public readonly requestId: string;

  constructor(params: {
    code: string;
    message: string;
    status: number;
    details?: unknown;
    requestId?: string;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.code = params.code;
    this.status = params.status;
    this.details = params.details;
    this.requestId = params.requestId ?? 'unknown';
  }

  public getFieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) {
      return {};
    }
    const map: Record<string, string> = {};
    for (const item of this.details as ApiFieldDetail[]) {
      if (item && typeof item.path === 'string' && typeof item.message === 'string') {
        map[item.path] = item.message;
      }
    }
    return map;
  }
}

const API_ORIGIN = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
const API_BASE = `${API_ORIGIN}/api/v1`;

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuthRedirect?: boolean;
}

export async function apiRequest<T, M = Record<string, unknown>>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiResponse<T, M>> {
  const { body, headers: customHeaders, skipAuthRedirect = false, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const token = getStoredToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...rest,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err: unknown) {
    throw new ApiError({
      code: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Unable to reach the server',
      status: 0,
    });
  }

  const requestId = response.headers.get('X-Request-Id') ?? 'unknown';
  let parsed: unknown = null;
  const text = await response.text();
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !skipAuthRedirect && unauthorizedHandler) {
      unauthorizedHandler();
    }

    const envelope = parsed as Partial<ApiErrorEnvelope> | null;
    if (envelope?.error) {
      throw new ApiError({
        code: envelope.error.code ?? 'INTERNAL',
        message: envelope.error.message ?? `Request failed (${response.status})`,
        details: envelope.error.details,
        requestId: envelope.error.requestId ?? requestId,
        status: response.status,
      });
    }

    throw new ApiError({
      code: 'INTERNAL',
      message: `Request failed with HTTP ${response.status}`,
      status: response.status,
      requestId,
    });
  }

  return (parsed ?? { data: null }) as ApiResponse<T, M>;
}

export async function apiGet<T, M = Record<string, unknown>>(
  path: string,
  options?: RequestOptions,
): Promise<ApiResponse<T, M>> {
  return apiRequest<T, M>(path, { ...options, method: 'GET' });
}

export async function apiPost<T>(
  path: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { ...options, method: 'POST', body });
}

export async function apiPatch<T>(
  path: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { ...options, method: 'PATCH', body });
}

export async function apiPut<T>(
  path: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { ...options, method: 'PUT', body });
}

export async function apiDelete<T>(
  path: string,
  options?: RequestOptions,
): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { ...options, method: 'DELETE' });
}
