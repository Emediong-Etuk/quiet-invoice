# QuietInvoice

**Pay your suppliers. Keep your business private.**

QuietInvoice lets a business pay supplier invoices across chains from a private balance. The supplier
receives the exact amount in stablecoins on their own network. Someone reading the blockchain cannot
see which business paid. Both sides get a receipt they can check, and an auditor can be shown one
invoice without seeing the rest.

| | |
| - | - |
| App | https://quietinvoice-r4i4.onrender.com |
| Demo center | https://quietinvoice-r4i4.onrender.com/demo |
| Pitch video | https://quietinvoice-r4i4.onrender.com/pitch.mp4 |
| Technical video | https://quietinvoice-r4i4.onrender.com/technical.mp4 |
| Verify a payment | https://quietinvoice-r4i4.onrender.com/verify |

The free server sleeps when idle, so the first visit can take up to a minute.

> **Status, 30 December 2026:** live confidential quotes, signing and submission work against
> production. **No real payment has settled yet.**

## Judges, start here

No wallet, key or money needed.

1. Watch the [pitch](https://quietinvoice-r4i4.onrender.com/pitch.mp4) (2:24).
2. Open the [sample app](https://quietinvoice-r4i4.onrender.com/preview) and choose **Take the tour**. You see every
   screen in ten steps, with sample data labelled as such.
3. In the sample app, open **Auditor** and switch between **Summary access** and **Full access**. The supplier
   disappears from the summary.
4. Watch the [technical walkthrough](https://quietinvoice-r4i4.onrender.com/technical.mp4) (5:01), or read the recorded
   [production API responses](evidence/feasibility).

| Track criterion | What to look at |
| - | - |
| Originality | A payment is tied to one invoice, and counts as settled only when the payout is found on the supplier's chain: [`evidence.ts`](src/lib/evidence.ts), [`state.ts`](src/lib/state.ts) |
| Real-world use | Businesses paying suppliers in stablecoins, with [supplier links and auditor access](src/server/access.ts) |
| Production readiness | [Payment flow](src/server/payments.ts), [test report](docs/TEST_REPORT.md), [threat model](docs/THREAT_MODEL.md) |

### What is real and what is not

| Part | Status |
| - | - |
| Confidential quotes, private balance, top-up addresses | Real, from the production API |
| Signing and submitting a payment | Real, tested with an empty wallet. NEAR Intents failed it, as it should |
| A completed top-up or payout | **Not done yet** |
| Everything under `/preview` | Sample data, labelled on every screen |
| NEAR Intents and chain reads in the integration and security tests | Mocked, on a real database |

### Guarantees

| Rule | Enforced in |
| - | - |
| A quote that is not confidential is refused | [`quote.ts`](src/lib/quote.ts) |
| The wallet is only asked to sign one transfer, of the agreed amount, to the quoted address | [`intent.ts`](src/lib/intent.ts), on the server and in the browser |
| An invoice has at most one live payment | Row lock and unique index in [`001_init.sql`](migrations/001_init.sql) |
| Settled needs verified evidence from the supplier's chain | [`state.ts`](src/lib/state.ts) |

## The problem

A normal stablecoin payment is a public record. Say a company pays the same address 12,400, then 15,900, then 21,300
USDC over six weeks. Anyone who knows its wallet can see who that supplier is, that orders are growing, and when the
next one is due. Importers, agencies, marketplaces and any business that pays partners in stablecoins has this problem.

## Why NEAR Confidential Intents?

**Would this problem exist in the same form without it?** Yes. The leak comes from public ledgers. What
would be missing is a practical fix: hiding who paid whom needs a place where the payment itself is not
public, and still has to end in ordinary USDC on the supplier's chain.

Confidential Intents provides both. A business holds a balance on a private network and signs one
message, and the supplier gets a normal transfer. A private database in our app could not do that,
because the payment would still be public.

A finding from [our research](docs/INTEGRATION_RESEARCH.md) shaped the product. A *direct* confidential
swap still shows a deposit and a matching payout moments apart, which are easy to pair. So businesses top
up a private balance in advance and pay invoices from it later.

## Architecture

```mermaid
flowchart LR
  B[Business wallet] -->|public top-up| P[(Private balance<br/>NEAR Confidential Intents)]
  B -->|signs one message| W[QuietInvoice]
  W -->|quotes and submissions| N[1Click API]
  N --> P
  P -->|public payout| S[Supplier wallet<br/>Base, Arbitrum, BNB Chain]
  W --> D[(PostgreSQL<br/>encrypted invoices)]
  W -.reads payout by RPC.-> S
```

QuietInvoice never holds funds or keys. It has no smart contract of its own.

### Payment

```mermaid
sequenceDiagram
  actor B as Business
  participant Q as QuietInvoice
  participant N as NEAR Intents
  participant C as Supplier's chain
  B->>Q: Pay invoice
  Q->>N: Quote (confidential, exact output)
  N-->>Q: Signed quote
  Q->>Q: Refuse if public, unsigned or different
  Q->>N: Request signing message
  Q-->>B: Message, checked by server and browser
  B->>Q: Signature
  Q->>Q: Lock invoice, then submit
  Q->>N: Signed message
  N->>C: Pays supplier
  Q->>C: Read token, recipient, amount, confirmations
  Q-->>B: Settled, with receipt
```

### Verification

```mermaid
flowchart TD
  R[Receipt file] --> H{Fingerprint matches contents?}
  H -- no --> F[Failed]
  H -- yes --> T{Payout on chain: right token, recipient, amount?}
  T -- no --> F
  T -- yes --> I{Issued by QuietInvoice?}
  I -- no --> F
  I -- not checked --> U[Inconclusive]
  I -- yes --> S[Success]
```

### Privacy boundaries

| | Public | Supplier | Auditor (summary) | NEAR Intents operator | QuietInvoice server |
| - | - | - | - | - | - |
| Business topped up, and amount | Yes | Yes | Yes | Yes | Yes |
| Who paid this supplier | No | Yes | Payer only | Yes | Yes |
| Payout amount and supplier address | Yes | Yes | Amount only | Yes | Yes |
| Invoice reference and note | No | Yes | Reference only | No | Yes |

### Trust assumptions

- A small set of validators runs the private network, and a bridge holds the backing tokens.
- The 1Click operator sees payments and may share details with authorities and analytics providers.
- We found no trusted hardware (TEE) described in the documentation reviewed, so we claim none.
- The server's operator holds the key that encrypts invoices.

The [threat model](docs/THREAT_MODEL.md) covers thirteen threats and what remains of each.

## Run it in five minutes

Needs Node 22 and PostgreSQL.

```bash
git clone -b claude/wonderful-cannon-9a13ly https://github.com/Emediong-Etuk/quiet-invoice
```

```bash
cd quiet-invoice && npm ci && cp .env.example .env
```

Set `DATABASE_URL` in `.env`, and set `DATA_KEY` to the output of:

```bash
openssl rand -hex 32
```

```bash
node --env-file=.env scripts/migrate.mjs && npm run dev
```

Open http://localhost:3000/preview for the sample app, which needs no wallet. Real payments also need
`ONE_CLICK_API_KEY`, a [NEAR Intents partner key](https://partners.near-intents.org).

## Verify a payment

Download the receipt file from the app, then:

```bash
npm run verify -- receipt.json --app https://quietinvoice-r4i4.onrender.com
```

It reads the payout directly from the chain. Exit code 0 means verified, 1 failed, 2 could not be
checked. Add `--json` for machine-readable output. **The private step has no public record**, so no one
outside NEAR Intents can prove which balance paid; the script says so rather than guessing.

## Blockchain evidence

No contract addresses, because there is no contract. Token contracts are in
[`src/lib/assets.ts`](src/lib/assets.ts). Mainnet transactions will be listed in
[`evidence/`](evidence) once a real payment settles.

## Tests

| Command | Runs |
| - | - |
| `npm run test:unit` | Amounts, states, quote and signing checks, receipts |
| `npm run test:integration` | Payment lifecycle on PostgreSQL, NEAR Intents mocked |
| `npm run test:security` | Access control, tampering, injection |
| `npm run test:e2e` | Browser journeys against a running production build |
| `BASE_URL=https://… npm run test:e2e` | Checks of a deployed app with an empty wallet; moves no funds |
| `npm run check:routes` | Live confidential quote for every offered route; moves no funds |

Integration and security tests use `TEST_DATABASE_URL`. The end-to-end tests need the same
`DATABASE_URL` and `DATA_KEY` as the server. The [test report](docs/TEST_REPORT.md) says what is mocked
and what is not proven.

## Limitations

- **Assets:** pay with USDT or USDC from BNB Chain. Suppliers receive USDC on Base or Arbitrum, or USDT
  or USDC on BNB Chain.
- **Privacy:** top-ups and payouts are public. Similar amounts close together can be linked.
- **Delays:** usually seconds, not guaranteed. A failed payment can lock its invoice for about three days,
  until the signature expires, so it cannot be paid twice.
- **Refunds:** returned to the private balance, possibly less a fee. Completed payouts cannot be reversed.
- **Dependencies:** NEAR Intents must be available, and may withdraw confidential access. There is no public
  fallback, by design.
- **Wallets:** browser-extension wallets, or a wallet app's own browser. No WalletConnect.
- **Not audited.**

More: [deployment](docs/DEPLOYMENT.md), [security report](docs/SECURITY_REPORT.md),
[development log](docs/DEVELOPMENT_LOG.md), [evidence](evidence/README.md).

Built during the hackathon with AI assistance (Claude Code). The video narration is a synthetic voice.
