export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly errorCode: string;

  constructor(status: number, errorCode: string, message: string) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
  }
}

export interface ApiClientOptions {
  getToken: () => string | null;
  onUnauthorized?: () => void;
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    token?: string | null;
    onUnauthorized?: () => void;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    credentials: 'same-origin',
  });

  if (response.status === 204) {
    return undefined as T;
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }

  if (!response.ok) {
    if (response.status === 401 && options.onUnauthorized) {
      options.onUnauthorized();
    }
    const errorCode =
      typeof payload.errorCode === 'string' ? payload.errorCode : 'HTTP_ERROR';
    const message =
      typeof payload.message === 'string'
        ? payload.message
        : `Request failed with status ${response.status}`;
    throw new ApiRequestError(response.status, errorCode, message);
  }

  return payload as T;
}

export async function apiDownloadBlob(
  path: string,
  options: {
    token?: string | null;
    fallbackFilename: string;
    onUnauthorized?: () => void;
  },
): Promise<{blob: Blob; filename: string}> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(path, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
  });

  if (!response.ok) {
    if (response.status === 401 && options.onUnauthorized) {
      options.onUnauthorized();
    }
    let errorCode = 'HTTP_ERROR';
    let message = `Request failed with status ${response.status}`;
    try {
      const payload = (await response.json()) as Record<string, unknown>;
      if (typeof payload.errorCode === 'string') {
        errorCode = payload.errorCode;
      }
      if (typeof payload.message === 'string') {
        message = payload.message;
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiRequestError(response.status, errorCode, message);
  }

  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/i.exec(disposition);
  const filename = match?.[1] ?? options.fallbackFilename;
  const blob = await response.blob();
  return {blob, filename};
}
