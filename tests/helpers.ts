// Tiny HTTP client for the e2e tests. Every test works with its own fresh user,
// so tests do not depend on each other and can run in parallel.

import { randomUUID } from "node:crypto";

export const BASE_URL = process.env.API_BASE_URL ?? "http://localhost:3000";
export const API = `${BASE_URL}/api/v1`;

export interface ApiResponse<T = any> {
  status: number;
  headers: Headers;
  body: T;
  text: string;
}

export async function call<T = any>(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; headers?: Record<string, string>; raw?: RequestInit["body"] } = {},
): Promise<ApiResponse<T>> {
  const url = path.startsWith("http") ? path : path.startsWith("/api") ? `${BASE_URL}${path}` : `${API}${path}`;
  const headers: Record<string, string> = { ...options.headers };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: RequestInit["body"] = options.raw;
  if (options.body !== undefined) {
    headers["Content-Type"] ??= "application/json";
    body = JSON.stringify(options.body);
  }
  const response = await fetch(url, { method, headers, body });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    /* not JSON (CSV, HTML) */
  }
  return { status: response.status, headers: response.headers, body: parsed as T, text };
}

export interface TestUser {
  id: number;
  email: string;
  password: string;
  token: string;
  refreshToken: string;
}

export async function newUser(): Promise<TestUser> {
  const email = `e2e.${randomUUID()}@example.com`;
  const password = "Password1!";
  const res = await call("POST", "/auth/register", { body: { email, password } });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${res.text}`);
  return { id: res.body.user.id, email, password, token: res.body.accessToken, refreshToken: res.body.refreshToken };
}

export async function login(email: string, password = "Password1!") {
  const res = await call("POST", "/auth/login", { body: { email, password } });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${res.text}`);
  return res.body.accessToken as string;
}

export const seed = (token: string, scenario: string) => call("POST", `/api/test/seed?scenario=${scenario}`, { token });

export const buy = (token: string, ticker: string, quantity: number, limitPrice?: number) =>
  call("POST", "/orders", { token, body: { ticker, side: "buy", quantity, ...(limitPrice ? { limitPrice } : {}) } });

export const sell = (token: string, ticker: string, quantity: number, limitPrice?: number) =>
  call("POST", "/orders", { token, body: { ticker, side: "sell", quantity, ...(limitPrice ? { limitPrice } : {}) } });

export const round2 = (value: number) => Math.round(value * 100) / 100;
