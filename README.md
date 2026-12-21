# MyArchives backend

Express REST API for storing timestamped numerical telemetry with flexible JSON metadata. It is designed for sensor readings, IoT device logs and small time-series archive workflows.

The backend is the trust boundary for the MyArchives frontend: measurements are validated at the API edge, list reads are bounded, errors are consistent JSON, and explicit demo mode can be reviewed without production credentials.

## Stack

- Node.js + Express
- Supabase PostgreSQL in production
- Optional realtime subscriptions through Supabase
- Helmet, exact-origin CORS, bounded JSON bodies and request logging
- Machine-readable OpenAPI 3 contract at `/api/openapi.json`

## API surface

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health` | service health, demo-mode status, and non-secret deployed build commit when available |
| `GET` | `/api/openapi.json` | machine-readable API contract |
| `GET` | `/api/archives` | newest archive measurements first |
| `GET` | `/api/archives/:id` | fetch one record |
| `POST` | `/api/archives` | create a validated record |
| `PUT` | `/api/archives/:id` | update number/timestamp/metadata |
| `DELETE` | `/api/archives/:id` | delete a record |

The response envelope intentionally preserves the frontend contract: `success`, `data`, `count`, `timestamp`, optional `demo`, and mutation `message` fields.

## List contract

`GET /api/archives` sorts by measurement `timestamp` descending, then ingestion `created_at` descending. This is deliberate for telemetry: a late-arriving older measurement should not outrank a newer measurement merely because the backend received it later.

Query parameters:

| Parameter | Rule | Purpose |
|---|---|---|
| `limit` | integer `1–500`, default `100` | bounded page size |
| `offset` | integer `0–1,000,000`, default `0` | page offset |
| `source` | non-empty string up to 120 chars | exact `metadata.source` filter after surrounding whitespace is trimmed |
| `device_id` | non-empty string up to 120 chars | exact `metadata.device_id` filter after surrounding whitespace is trimmed |

List responses include a `page` object:

```json
{
  "limit": 100,
  "offset": 0,
  "returned": 6,
  "total": 6,
  "has_more": false
}
```

When another page exists, `has_more` is `true` and `next_offset` is included. Invalid pagination/filter input returns a consistent `400` JSON error.

## Validation contract

- `number` is required on create and must be a finite JSON number when supplied on update. Numeric strings are rejected rather than silently coerced.
- `timestamp` is optional on create/update, but when supplied it must be an ISO 8601 date-time string with seconds and a timezone. Valid values are normalized to UTC ISO form; impossible calendar dates are rejected rather than JavaScript-normalized.
- `metadata` must be an object when supplied.
- `metadata.battery_level` must be a JSON number and remain in the inclusive `0–100` range on both create and update.
- `PUT` requires at least one mutable field: `number`, `timestamp` or `metadata`.
- Production archive IDs are UUIDs. Explicit demo IDs use `demo-archive-###`.
- JSON request bodies are limited to `100kb`; larger bodies return `413`.
- Malformed JSON returns a consistent `400` JSON error rather than an HTML parser error.

## Errors and request tracing

Errors use one shape:

```json
{
  "success": false,
  "error": "timestamp must be a valid ISO 8601 date-time",
  "timestamp": "2026-12-18T00:00:00.000Z",
  "request_id": "request-id"
}
```

Every response carries `x-request-id`. The server accepts a caller-provided opaque `x-request-id` up to 120 characters or generates a UUID. Internal storage details are logged server-side but not exposed to clients; unavailable archive storage returns `502` with an actionable generic message.

## Transport-degraded read fallback

When production storage is unreachable at the transport layer (DNS, refused/reset connection, timeout or network failure), list reads may serve the deterministic demo ledger with both `demo:true` and `degraded:true`. This keeps a reviewer-facing archive inspectable without hiding the degradation. `ARCHIVE_DEMO_FALLBACK=false` disables that behavior and returns the honest `502` instead. Production list/detail reads use a bounded upstream timeout, so a hung storage transport returns an actionable generic `502` instead of waiting for platform/TCP behavior. Writes are not forced through the same read timeout because a timed-out write can still have reached storage.

The exact `demo-archive-###` records exposed by that fallback remain inspectable by ID with the same `demo`/`degraded` labels only while a fresh production-storage probe is still transport-unreachable; if storage is healthy, synthetic fallback IDs are rejected rather than presented as degraded truth. The API never substitutes a fallback record for any other requested ID. Writes never fall back: `POST`, `PUT` and `DELETE` continue to fail closed rather than accepting telemetry into non-persistent memory and pretending it reached production storage.

## Explicit demo mode

For local review, screen recordings and credential-free deployments:

```bash
ARCHIVE_DEMO=true PORT=3000 node server.js
npm run test:demo
```

`ARCHIVE_DEMO=true` uses in-memory records and intentionally skips Supabase/realtime initialization. Data resets when the process restarts and this mode must not be used for production persistence.

Seed timestamps are deterministic and anchored to `ARCHIVE_DEMO_EPOCH`, defaulting to `2026-12-18T12:00:00.000Z`. Newly created records still receive real creation-time timestamps because those are runtime facts, not fixture data.

The demo smoke/contract test currently exercises health, security headers, the OpenAPI contract, deterministic seeds, measurement-time ordering, pagination, invalid pagination/filter input, source/device filters, create/update/fetch/delete CRUD, timestamp normalization, battery validation, empty patches, missing records, malformed JSON, oversized bodies and mutation rate limiting.

## Production setup

```bash
npm install
cp .env.example .env
```

Set real values in `.env`:

```env
SUPABASE_URL=<your-supabase-project-url>
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
PORT=3000
NODE_ENV=production
ARCHIVE_API_KEY=<long-random-mutation-key>
ALLOWED_ORIGINS=https://myarchives.appwrite.network
```

Never commit `.env` or service-role keys. The service-role key is privileged backend credentials; rotate it immediately if it is ever exposed.

Start production:

```bash
npm start
```

## Mutation protection boundary

`POST`, `PUT` and `DELETE` have a lightweight per-process rate limiter, defaulting to 30 mutations per client IP per minute. `429` responses include `Retry-After`. This is baseline abuse resistance only; it is not distributed rate limiting.

If `ARCHIVE_API_KEY` is configured outside demo mode, mutation routes require the same value in `x-api-key`. If it is not configured, mutations remain publicly callable when the service itself is public. That is an explicit deployment risk, not a hidden implementation detail. A public browser frontend cannot safely hold this secret, so real production isolation requires a proper user/auth architecture or server-side integration rather than pretending the problem is solved.

Demo mode intentionally remains open so reviewers can exercise CRUD without credentials.

## CORS boundary

CORS uses exact origins rather than broad wildcard deployment-regex rules. Set `ALLOWED_ORIGINS` as a comma-separated list when deploying a new frontend origin. Production defaults include the canonical MyArchives Appwrite origin and the historical Vercel/Netlify names; development defaults include local frontend/backend ports.

## Single-process frontend serving

The API can serve a built frontend in small review deployments:

```bash
ARCHIVE_DEMO=true \
PORT=3000 \
FRONTEND_DIST=/absolute/path/to/myarchives/dist \
node server.js
```

API and health routes remain authoritative; non-API paths fall back to `index.html` for the SPA.

## Postman collection

`postman_collection.json` remains as a manual exploration convenience, but `/api/openapi.json` is the canonical machine-readable contract for the current API behavior.

## Security notes

- Helmet sets baseline security headers.
- Production deployment must be HTTPS-only.
- Input validation is applied at the API boundary rather than trusting browser validation.
- Realtime subscriptions initialize only after a successful Supabase connection in non-demo mode.
- Rate limiting is per-process and in-memory.
- The optional mutation API key is a small deployment boundary, not a complete user-identity system.

## License

MIT
