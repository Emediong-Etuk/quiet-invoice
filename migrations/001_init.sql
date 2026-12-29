CREATE TABLE nonces (nonce text PRIMARY KEY, address text NOT NULL, message text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY, address text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
-- Commercial terms are AES-256-GCM ciphertext. Only what the server must query is in the clear.
CREATE TABLE invoices (
  id text PRIMARY KEY, owner text NOT NULL, status text NOT NULL, terms bytea NOT NULL,
  commitment text NOT NULL, due_at timestamptz NOT NULL, supplier_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status IN ('DRAFT','OPEN','QUOTED','AWAITING_AUTHORIZATION','SOURCE_SUBMITTED','SOURCE_CONFIRMED','PROCESSING','SETTLED','REFUND_PENDING','REFUNDED','FAILED','EXPIRED','CANCELLED'))
);
CREATE INDEX invoices_owner ON invoices (owner, created_at DESC);
CREATE INDEX invoices_status ON invoices (status);
CREATE TABLE documents (
  invoice_id text PRIMARY KEY REFERENCES invoices(id) ON DELETE CASCADE, mime text NOT NULL, name bytea NOT NULL, body bytea NOT NULL
);
CREATE TABLE payments (
  id text PRIMARY KEY, invoice_id text NOT NULL REFERENCES invoices(id), idempotency_key text NOT NULL,
  state text NOT NULL CHECK (state IN ('quoted','authorizing','submitted','settled','refunded','failed','abandoned')),
  deposit_address text NOT NULL UNIQUE, quote bytea NOT NULL, intent_hash text, note text, expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), submitted_at timestamptz, checked_at timestamptz,
  UNIQUE (invoice_id, idempotency_key)
);
-- The database itself refuses a second live payment for one invoice.
CREATE UNIQUE INDEX one_live_payment ON payments (invoice_id) WHERE state IN ('quoted','authorizing','submitted','settled');
CREATE TABLE settlements (
  receipt_id text PRIMARY KEY, invoice_id text NOT NULL UNIQUE REFERENCES invoices(id),
  payment_id text NOT NULL UNIQUE REFERENCES payments(id), receipt bytea NOT NULL, receipt_hash text NOT NULL,
  destination_ref text NOT NULL UNIQUE, verified_at timestamptz NOT NULL, published boolean NOT NULL DEFAULT false
);
CREATE TABLE topups (
  id text PRIMARY KEY, owner text NOT NULL, asset text NOT NULL, amount text NOT NULL, deposit_address text NOT NULL UNIQUE,
  tx_hash text UNIQUE, status text NOT NULL CHECK (status IN ('quoted','submitted','credited','refunded','failed')),
  note text, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX topups_owner ON topups (owner, created_at DESC);
CREATE TABLE supplier_links (
  id text PRIMARY KEY, invoice_id text NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE grants (
  id text PRIMARY KEY, invoice_id text NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, auditor text NOT NULL, label bytea NOT NULL,
  level text NOT NULL CHECK (level IN ('summary','full')), expires_at timestamptz NOT NULL, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX grants_auditor ON grants (auditor);
CREATE TABLE events (
  id bigserial PRIMARY KEY, invoice_id text NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  actor text NOT NULL, kind text NOT NULL, detail text, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_invoice ON events (invoice_id, id);
