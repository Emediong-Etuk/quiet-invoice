# Deployment

`render.yaml` describes one Node web service and one PostgreSQL database on Render, both in
Frankfurt and on free plans.

## Deploy

1. In Render, create a Blueprint from this repository and approve the plan.
2. Enter `ONE_CLICK_API_KEY` (a [NEAR Intents partner key](https://partners.near-intents.org)) when asked.
3. Copy the generated `DATA_KEY` somewhere safe. Without it, stored invoices cannot be read.
4. Open `/api/health`. It answers `{"ok":true}` when the database is reachable.

Migrations run on every start, under a lock. The public address is read from Render's
`RENDER_EXTERNAL_URL`; set `APP_ORIGIN` when using a custom domain.

## Configuration

| Variable | Required | Purpose |
| - | - | - |
| `DATABASE_URL` | Yes | PostgreSQL connection |
| `DATA_KEY` | Yes | 32 bytes, hex or base64; encrypts invoices |
| `APP_ORIGIN` | Outside Render | Public address, used for sign-in and same-origin checks |
| `ONE_CLICK_API_KEY` | For payments | Confidential quotes; server only |
| `RPC_BSC`, `RPC_BASE`, `RPC_ARBITRUM` | No | Other chain nodes. Public defaults are rate limited |

## Operations

- **Health:** Render checks `/api/health` and does not route traffic to a failed release.
- **Logs and errors:** JSON lines on standard error with an error type and code, never messages or
  invoice data. There is no external error-monitoring service.
- **Payments in progress:** checked every 20 seconds while the server runs. Free Render services
  sleep when idle, so checks pause until the next visit. No payment is lost: state is in the database.
- **Backups:** free Render databases have no managed backups and are deleted 30 days after creation.
  Take a dump before that date and keep it apart from `DATA_KEY`:

  ```bash
  pg_dump "$DATABASE_URL" --format=custom --file=quietinvoice.dump
  ```

  Restore into a new database with `pg_restore`. Use a paid plan for real business use.
- **Rollback:** redeploy an earlier release in Render. Migrations only add to the schema so far.
