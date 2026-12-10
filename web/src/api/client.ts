// The only module that talks to the API.
// - adds "Authorization: Bearer <access token>" to every request
// - when the access token has expired (401 TOKEN_EXPIRED), refreshes it once and repeats the request
// - turns every error response into ApiError, which carries the API error code
//
// Tokens live in localStorage, so Playwright's storageState can save a logged-in session.

import type { AuthResponse } from "./types";

const API_PREFIX = "/api/v1";
const STORAGE_KEY = "broker-sandbox.session";

export interface ErrorDetail {
  field?: string;
  issue: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ErrorDetail[] = [],
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export interface Session {
  accessToken: string;
  refreshToken: string;
}

export const sessionStore = {
  read(): Session | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      return null;
    }
  },
  save(auth: Pick<AuthResponse, "accessToken" | "refreshToken">) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ accessToken: auth.accessToken, refreshToken: auth.refreshToken }));
  },
  clear() {
    localStorage.removeItem(STORAGE_KEY);
  },
};

// The auth provider subscribes here to send the user to the login page
export type SessionEndReason = "expired" | "blocked";
let sessionEndedListener: ((reason: SessionEndReason) => void) | null = null;
export function onSessionEnded(listener: (reason: SessionEndReason) => void) {
  sessionEndedListener = listener;
  return () => {
    if (sessionEndedListener === listener) sessionEndedListener = null;
  };
}

export interface RequestOptions {
  method?: string;
  body?: unknown; // sent as JSON
  form?: FormData; // sent as multipart/form-data
  headers?: Record<string, string>;
  accept?: string;
  auth?: boolean; // default true: send the access token
}

async function send(path: string, options: RequestOptions, accessToken?: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: options.accept ?? "application/json", ...options.headers };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  try {
    return await fetch(API_PREFIX + path, { method: options.method ?? "GET", headers, body });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.");
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  const retryAfter = Number(response.headers.get("Retry-After")) || undefined;
  try {
    const body = (await response.clone().json()) as { code: string; message: string; details?: ErrorDetail[] };
    return new ApiError(response.status, body.code, body.message, body.details ?? [], retryAfter);
  } catch {
    return new ApiError(response.status, "UNKNOWN_ERROR", `Request failed with status ${response.status}`, [], retryAfter);
  }
}

// Refresh tokens are single-use: parallel requests must share one refresh call
let refreshing: Promise<boolean> | null = null;
function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const before = sessionStore.read();
    if (!before) return false;
    const response = await send("/auth/refresh", { method: "POST", body: { refreshToken: before.refreshToken } });
    if (response.ok) {
      sessionStore.save((await response.json()) as AuthResponse);
      return true;
    }
    // Another browser tab may have refreshed first and stored new tokens
    return sessionStore.read()?.refreshToken !== before.refreshToken;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function request(path: string, options: RequestOptions = {}): Promise<Response> {
  const auth = options.auth ?? true;
  let response = await send(path, options, auth ? sessionStore.read()?.accessToken : undefined);

  if (auth && response.status === 401 && (await toApiError(response)).code === "TOKEN_EXPIRED") {
    if (await refreshSession()) response = await send(path, options, sessionStore.read()?.accessToken);
  }

  if (!response.ok) {
    const error = await toApiError(response);
    if (auth && (error.status === 401 || error.code === "USER_BLOCKED")) {
      sessionStore.clear();
      sessionEndedListener?.(error.code === "USER_BLOCKED" ? "blocked" : "expired");
    }
    throw error;
  }
  return response;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await request(path, options);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

// Builds "?a=1&b=2" from an object, skipping empty values
export function query(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

// Downloads a file from an endpoint that needs the token (a plain <a href> cannot send it)
export async function downloadFile(path: string, accept: string, fallbackName: string) {
  const response = await request(path, { accept });
  const name = filenameFromDisposition(response.headers.get("Content-Disposition")) ?? fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded) return decodeURIComponent(encoded);
  return /filename="?([^";]+)"?/i.exec(header)?.[1] ?? null;
}

// Text for the user: the API messages are written for humans already
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return `Too many requests. Try again in ${error.retryAfter ?? 10} seconds.`;
    if (error.status >= 500) return "The server failed to process the request. Try again later.";
    return error.message;
  }
  return "Something went wrong. Reload the page and try again.";
}

// Field errors from a 400/422 response: { email: "Email is already registered" }
export function fieldErrors(error: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (error instanceof ApiError) {
    for (const detail of error.details) {
      if (detail.field && !result[detail.field]) result[detail.field] = detail.message;
    }
  }
  return result;
}
