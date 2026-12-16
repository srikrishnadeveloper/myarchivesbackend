# MyArchives backend

Express REST API for storing timestamped numerical telemetry with flexible JSON metadata. It is designed for sensor readings, IoT device logs and small time-series archive workflows.

## Stack

- Node.js + Express
- Supabase PostgreSQL in production
- Optional realtime subscriptions through Supabase
- Helmet, CORS, compression and request logging

## API surface

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health` | service health and demo-mode status |
| `GET` | `/api/archives` | newest archive records first |
| `GET` | `/api/archives/:id` | fetch one record |
| `POST` | `/api/archives` | create a validated record |
| `PUT` | `/api/archives/:id` | update number/timestamp/metadata |
| `DELETE` | `/api/archives/:id` | delete a record |

`number` must be finite. `metadata` must be an object when supplied, and `metadata.battery_level` must remain in the inclusive `0–100` range.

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
```

Never commit `.env` or service-role keys. The service-role key is privileged backend credentials; rotate it immediately if it is ever exposed.

Start production:

```bash
npm start
```

## Explicit demo mode

For local review, screen recordings and credential-free deployments:

```bash
ARCHIVE_DEMO=true PORT=3000 node server.js
npm run test:demo
```

`ARCHIVE_DEMO=true` uses deterministic in-memory records and intentionally skips Supabase/realtime initialization. Data resets when the process restarts and this mode must not be used for production persistence.

The demo smoke test exercises health, seeded reads, validation failures, create, update, fetch, delete and post-delete 404 behavior.

## Single-process frontend serving

The API can serve a built frontend in small review deployments:

```bash
ARCHIVE_DEMO=true \
PORT=3000 \
FRONTEND_DIST=/absolute/path/to/myarchives/dist \
node server.js
```

API and health routes remain authoritative; non-API paths fall back to `index.html` for the SPA.

## Security notes

- Helmet sets baseline security headers.
- CORS is enabled for cross-origin frontend development.
- Realtime subscriptions initialize only after a successful Supabase connection in non-demo mode.
- Input validation is applied at the API boundary rather than trusting browser validation.

## License

MIT
