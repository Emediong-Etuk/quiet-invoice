# Deployment

`render.yaml` describes one Node web service on Render, in Frankfurt on the free plan. The database is a
separate Neon project, also in Frankfurt and free.

## Deploy

1. In Neon, create a project in Frankfurt and copy its **direct** connection string (connection pooling
   off). Migrations take a session lock, which pooled connections do not support.
2. In Render, create a Blueprint from this repository.
3. Enter `DATABASE_URL` and `ONE_CLICK_API_KEY` (a [NEAR Intents partner key](https://partners.near-intents.org)),
   then approve the plan.
4. Copy the generated `DATA_KEY` somewhere safe. Without it, stored invoices cannot be read.
5. Open `/api/health`. It answers `{"ok":true}` when the database is reachable.

Migrations run on every start, under a lock. The public address is read from Render's
`RENDER_EXTERNAL_URL`; set `APP_ORIGIN` when using a custom domain.

## Configuration

| Variable | Required | Purpose |
| - | - | - |
| `DATABASE_URL` | Yes | PostgreSQL connection |
| `DATA_KEY` | Yes | 32 bytes, hex or base64; encrypts invoices |
| `APP_ORIGIN` | Outside Render | Public address, used for sign-in and same-origin checks |
| `ONE_CLICK_API_KEY` | For payments | Confidential quotes; server only |
| `RPC_BSC`, `RPC_BASE`, `RPC_ARBITRUM`, `RPC_NEAR` | No | Other chain nodes. Public defaults are rate limited |

## Operations

- **Health:** Render checks `/api/live`, which avoids the database so Neon can sleep. `/api/health` also
  tests the database. A release that cannot migrate never goes live.
- **Logs and errors:** JSON lines on standard error with an error type and code, never messages or
  invoice data. There is no external error-monitoring service.
- **Payments in progress:** checked every 20 seconds while one is live, otherwise every 15 minutes. Free
  Render services sleep when idle, so checks pause until the next visit. No payment is lost: state is in
  the database.
- **Neon free plan:** 100 compute hours a month; when used up, the database pauses until the next month.
- **Backups:** take regular dumps, and keep them apart from `DATA_KEY`:

  ```bash
  pg_dump "$DATABASE_URL" --format=custom --file=quietinvoice.dump
  ```

  Restore into a new database with `pg_restore`. Use a paid plan for real business use.
- **Rollback:** redeploy an earlier release in Render. Migrations only add to the schema so far.
