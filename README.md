# Broker Sandbox (working name)

Training app of a fictional broker: buy and sell made-up stocks, portfolio, orders, history.
It is built as a **target for test automation**:

- **API** — honest status codes, one error format, OpenAPI + Swagger UI, JSON Schemas for contract
  checks, idempotency, rate limits, async jobs, a flaky endpoint and concurrency rules.
- **Web UI** — the same broker in the browser: forms, sortable and filtered tables, dialogs, toasts,
  tooltips, a custom calendar, file upload and download, native dialogs. The markup is deliberately
  uneven, like in real projects (see [Web UI](#web-ui)).

All data is made up.

> Not a real broker and not financial software. Fictional tickers, fictional money,
> no real accounts and no personal data. Built for practising test automation.

## Why this exists

Public practice APIs give you CRUD and little else — no idempotency, no 429, no async jobs,
no concurrency conflicts. The cases that actually come up in interviews are the ones you
cannot practise anywhere.

So I built my own target: a small but honest API where every one of those cases is
reproducible on demand, plus `/api/test/*` endpoints so test data never depends on what
someone else did before you.

Built by Andrii Bykov — test automation engineer, 11 years in testing.
[LinkedIn](https://www.linkedin.com/in/andrii-bykov-933357a8/) · C# test suite against this API: coming soon.

## Run

```bash
# Docker (local copy)
docker compose up --build          # UI: http://localhost:3000, API docs: /api/docs

# Node 22+
npm install                        # also generates the Prisma client
npm run build:web                  # once: builds the UI into web/dist
npm run dev                        # API + built UI on http://localhost:3000
```

Without `web/dist` the API works on its own and `/` redirects to Swagger UI.

The app applies database migrations and creates reference data on start.
Demo accounts: `client@test.local`, `admin@test.local`, password `Password1!`.

| URL | What |
|-----|------|
| `/` | Web UI |
| `/api/docs` | Swagger UI |
| `/api/v1/openapi.json` | OpenAPI 3.0 document |
| `/api/v1/schemas`, `/api/v1/schemas/{Name}` | JSON Schemas (draft-07) of key responses |
| `/api/v1/rules` | Business rules in plain English |
| `/api/health` | Health check |

Settings are environment variables, see [.env.example](.env.example).

## Web UI

React + TypeScript, built with Vite into `web/dist` and served by the same Express server, so the UI
and the API share one origin (no CORS). Every screen calls the public API; there are no hidden endpoints.

| Path | Page |
|------|------|
| `/` | Home: what you can practise, demo accounts |
| `/login`, `/register`, `/welcome` | Log in, sign up, first screen after sign-up |
| `/market` | Instruments: sorting, sector filter, search with suggestions, pages, loading spinner |
| `/market/{ticker}` | Price, chart, your position, Buy / Sell dialog with live totals and a tooltip |
| `/portfolio` | Cash, positions, profit and loss, totals, Sell |
| `/orders` | Status and period filters (custom calendar), cancel with confirmation, toasts |
| `/history` | Operations with native date fields, rows per page, CSV export |
| `/profile` | Name, password, documents (upload, download, delete with a native confirm), notification settings |
| `/rules` | Business rules and error codes in plain English |
| `/learn` | About the course |

Filters live in the URL (`/orders?status=new&from=2026-12-01`), so a test can open a prepared state directly.
Tokens are kept in `localStorage`, so Playwright `storageState` can save a logged-in session.
An expired access token is refreshed once, silently; any other 401 sends the user to `/login`.

**Uneven markup on purpose.** About a third of the key elements have `data-testid`; some are reachable
only by role and accessible name; some are marked up badly (a `<div>` instead of a button, inputs
without labels, a table inside a table); a few ids change on every page load. Comments in the code
mark these places.

```bash
npm run dev            # API on :3000
npm run dev:web        # UI with hot reload on :5173, proxies /api to :3000
npm run build:web      # production build into web/dist
```

Build-time setting: `VITE_COURSE_URL` — where the course links lead (with UTM tags). Empty = the `/learn` page.

## Conventions

- **Versioning:** everything under `/api/v1`. Any other version → `404 UNSUPPORTED_API_VERSION`.
- **One error format:** `{ "code": "ORDER_NOT_FOUND", "message": "...", "details": [{ "field", "issue", "message" }] }`.
  The full list of codes is in Swagger (top of the page) and in [src/lib/errors.ts](src/lib/errors.ts).
- **400 vs 422:** 400 — the request does not fit the schema (malformed JSON, missing field, wrong type,
  unknown enum value, bad query/path parameter). 422 — the shape is right, but a value breaks a rule
  (`quantity` 0 or 1.5, unknown ticker, weak password, 3 decimals in a price).
- **Other honest codes:** 401 vs 403, 404 for unknown routes, 405 with `Allow`, 406 for an `Accept`
  the route cannot produce, 409 for business conflicts, 413/415 for uploads.
- **Money:** numbers with 2 decimals; stored as integer cents; rounding is half up.
- **Pagination:** `page` (from 1), `size` (1..100) → `{ items, page, size, totalItems, totalPages }`.
  A page past the end is `200` with empty `items`.
- **Dates:** ISO 8601 UTC. Period filters `from` / `to` accept `YYYY-MM-DD` (whole day) or a full timestamp.
- **`X-Request-Id`** on every response (send your own to correlate with server logs).

## Endpoints

| Method | Path | Notes |
|--------|------|-------|
| POST | `/auth/register`, `/auth/login` | access (JWT, 15 min) + refresh (7 days) tokens |
| POST | `/auth/refresh` | refresh tokens are single-use (rotation) |
| POST | `/auth/logout` | kills both tokens of the session immediately |
| GET, PATCH | `/me` | profile |
| POST | `/me/password` | closes other sessions |
| GET, PUT, PATCH | `/me/settings` | PUT = full replace (all fields required), PATCH = partial |
| GET | `/instruments` | `page`, `size`, `sort=price` / `sort=-price`, `sector`, `q` |
| GET | `/instruments/{ticker}` | 404 for unknown |
| GET | `/instruments/{ticker}/history` | made-up daily prices for the chart, `days` 2..90, deterministic |
| POST | `/orders` | 201 + `Location`; 400/422/409; `Idempotency-Key` |
| GET | `/orders` | `status`, `side`, `ticker`, `from`, `to`, pagination |
| GET | `/orders/{id}` | 404; 403 for someone else's order |
| POST | `/orders/{id}/cancel` | 409 unless status is `new` |
| POST | `/orders/bulk` | 202 + `Location: /jobs/{id}` |
| GET | `/jobs/{id}` | `pending` → `done`, `Retry-After: 1` while pending |
| GET | `/portfolio` | cash, positions, average price, value, profit |
| GET | `/transactions` | period and type filters, pagination |
| GET | `/transactions/export` | CSV, `Content-Disposition: attachment` |
| POST | `/documents` | multipart, field `file`; 413 > 1 MB; 415 wrong type |
| GET, DELETE | `/documents`, `/documents/{id}`, `/documents/{id}/content` | |
| GET | `/admin/users`, `/admin/users/{id}` | admin only (client → 403) |
| POST | `/admin/users/{id}/block`, `/unblock` | idempotent |
| PATCH | `/admin/instruments/{ticker}` | price change in the admin's sandbox; fills limit orders |
| GET | `/flaky` | random or deterministic 500/502/503 and slow responses |
| GET | `/rate-limited` | 5 requests per 10 s → 429 + `Retry-After` |

## Business rules

1. Commission 0.5% of the amount, min 1.00.
2. Buy needs available balance ≥ amount + commission, otherwise the order is created with status `rejected` (201, not an HTTP error).
3. Selling more than the available position → 409 `INSUFFICIENT_POSITION`, nothing is created.
4. Average price after a buy: (old qty × old avg + qty × price) / total qty, rounded half up.
5. Only a `new` order can be cancelled.
6. At most 10 `new` orders → 409 `TOO_MANY_ACTIVE_ORDERS`.
7. Quantity is a whole number > 0.
8. No `limitPrice` = market order, filled at once. With `limitPrice` = limit order: filled at once if the
   price is good enough, otherwise it stays `new` and reserves money (buy) or shares (sell) until an admin
   changes the price or the order is cancelled.

## Interview topics: how to practice

| Topic | How |
|-------|-----|
| Idempotency | Send `POST /orders` twice with the same `Idempotency-Key`: one order, same response, `Idempotent-Replayed: true`. Same key with another body → 422 `IDEMPOTENCY_KEY_REUSED`. Failed requests are not stored. Parallel requests with one key also create one order. |
| 429 | Call `GET /rate-limited` 6 times within 10 s. Check `X-RateLimit-*` headers and `Retry-After`. `POST /api/test/reset` clears the counter. |
| 202 + polling | `POST /orders/bulk?delayMs=3000` → poll the `Location` until `status` is `done`. Per-order business errors are in `results[i].error`. |
| Retries | `GET /flaky?key=<uuid>&failTimes=2` → 500, 500, 200 (deterministic). `failWith=503` adds `Retry-After`. `timeoutRate=1&delayMs=10000` for client timeouts. |
| Concurrency | Two parallel sells of the whole position → one 201, one 409. Parallel buys cannot spend the same money twice. |
| Expired / forged token | `POST /api/test/expired-token` gives a signed but expired token → 401 `TOKEN_EXPIRED`. Change a character → 401 `TOKEN_INVALID`. |
| PUT vs PATCH | `/me/settings`. |
| Contract | Validate responses with `/api/v1/schemas/{Name}`; schemas are strict (`additionalProperties: false`). |

## Test support

Outside the versioned API, require a token, touch only the caller's data:

- `POST /api/test/reset` — your balance, positions, orders, history, documents, jobs, idempotency keys, settings, rate-limit counters.
- `POST /api/test/reset?scope=sandbox` — every account of your sandbox, admin price changes, accounts created by seeds.
- `POST /api/test/reset?scope=all` — whole database, only with `APP_MODE=local`.
- `POST /api/test/seed?scenario=` `empty-portfolio` | `with-positions` | `zero-balance` | `ten-active-orders` | `blocked-user` | `admin-user`.
  The last two create a separate account in your sandbox and return its credentials.

## Sandboxes

Every registered user gets an own sandbox. An admin sees and changes only the users and prices of their
sandbox, so on a public server one person's admin tests do not affect others (and nobody sees other
people's emails). Demo accounts share the `demo` sandbox. To practice admin tests with your own account:
`POST /api/test/seed?scenario=admin-user`.

## Code map

```
web/                   the UI (React + Vite)
  src/api/client.ts    the only place that calls the API: tokens, refresh, errors
  src/pages/           one file per page
  src/components/      layout, dialogs, toasts, calendar, chart, order dialog
src/
  server.ts            start: migrate, seed reference data, listen
  app.ts               middleware order and route mounting — start reading here
  config.ts            environment variables
  lib/route.ts         defineRoute: Express route + OpenAPI entry + 401/403/405/406/415 checks
  lib/validation.ts    zod validation, the 400 vs 422 rule
  lib/errors.ts        ApiError and the catalog of error codes
  domain/              business rules without HTTP: orders.ts, rules.ts, pricing.ts
  modules/<area>/      routes.ts (+ schemas.ts, service.ts) per area
  openapi/             registry and generation of OpenAPI / JSON Schemas
  seed/                instruments, demo accounts, seed scenarios
prisma/                schema.prisma, migrations
tests/                 end-to-end tests (vitest) against a running server
```

The same zod schemas validate requests, generate the OpenAPI document and the JSON Schemas,
so the documentation cannot drift away from the code.

## Development

```bash
npm run dev            # watch mode
npm run typecheck      # API and UI
npm run test:e2e       # needs a running server; API_BASE_URL=http://localhost:3000 by default
npm run build && npm start   # API + UI
npm run openapi:export # writes openapi.json
```

Migrations: the app applies `prisma/migrations/*` on start and records them in `_prisma_migrations`,
like `prisma migrate deploy`. For schema changes use `npx prisma migrate dev` as usual.

## Limits

- One instance only: SQLite and in-memory rate-limit counters and job runner.
- Jobs do not survive a restart: unfinished ones are marked `failed` on start.

## License

MIT — see [LICENSE](LICENSE).
