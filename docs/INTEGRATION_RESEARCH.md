# Integration research: NEAR Confidential Intents

Checked 29 December 2026 against the production API. Rerun the checks with
`scripts/feasibility` (`npm install && npm run probe`). The probe uses dry quotes
and an unfunded random wallet, so it moves no funds.

## Status: all eight offered routes quote; no settlement yet

With a NEAR Intents partner key, production returned signed quotes for every
confidential route we need. A live quote, signing payload and status lookup were
also completed with an unfunded wallet. Without a key the same quotes return `401`.
**No money has moved yet**, so settlement itself is still unproven.

| Question | Answer | Basis |
| - | - | - |
| Is BNB Chain a supported source? | Yes | Live `GET /v0/tokens`; live public quote |
| Is the stablecoin supported? | Yes, USDT and USDC (18 decimals on BNB Chain) | Live `GET /v0/tokens` |
| Is Base USDC a supported destination? | Yes | Live public quote |
| Is confidential execution enabled for the route? | Yes, it quotes; settlement not yet proven | Live dry quotes with a partner key |
| Can an independent developer get access? | Yes, with a partner key; NEAR may restrict access later | Tested; Terms, section 2.9 |
| Can settlement be independently verified? | Public legs only (see below) | Documentation |

## Finding that changes the design

NEAR's documentation warns that a direct confidential swap (BNB Chain to the
supplier's chain) hides **the swap only**. The deposit and payout stay public,
"usually happen close in time and carry similar value", and can often be paired.
It says not to present this mode as making them unlinkable.

A direct swap would therefore not keep QuietInvoice's central promise.

| Flow | Payer's public trace | Supplier's public trace | Fit |
| - | - | - | - |
| Direct confidential swap | Exact deposit per invoice | Matching payout moments later | Rejected: easily paired |
| Private balance to supplier's chain | One earlier top-up | Payout amount and address | Usable, with a warning about timing and amount |
| Private balance to supplier's private balance | One earlier top-up | None from this payment | Strongest |

**Proposed design:** the business tops up its own private balance from BNB Chain,
separately from any invoice, then pays invoices from that balance by signing an
intent in its wallet. QuietInvoice never holds funds. Topping up the exact invoice
amount just before paying recreates the link, so the app must warn against it.

## API

Base URL `https://1click.chaindefuser.com`; OpenAPI at `/docs/v0/openapi.yaml`.

| Endpoint | Purpose | Authentication |
| - | - | - |
| `GET /v0/tokens` | Supported assets | None |
| `POST /v0/quote` | Quote; `dry: true` creates no deposit address | Partner key (public quotes also work without) |
| `POST /v0/generate-intent` | Payload for the wallet to sign | Partner key |
| `POST /v0/submit-intent` | Submit the signed payload | Partner key |
| `POST /v0/deposit/submit` | Report a deposit transaction (optional) | Partner key |
| `GET /v0/status` | Execution status by deposit address | Partner key |
| `POST /v0/auth/authenticate`, `/v0/auth/refresh` | Wallet session | Wallet signature |
| `GET /v0/account/balances` | Private balance | Wallet session |
| `GET /v0/account/history` | History; documented as invite-only | Wallet session |

A partner key identifies the application (`X-API-Key`). A wallet session proves
control of an account; it was accepted for balances and rejected for quotes.
Observed session lifetime: 15 minutes, refreshable for 7 days.

### Request fields that matter

- `confidentiality`: `public` (default), `basic` or `advanced`. The docs reviewed
  do not explain how `basic` and `advanced` differ.
- `depositType`, `recipientType`, `refundType`: `CONFIDENTIAL_INTENTS` selects a
  private balance.
- Because `public` is the default, the app must set the mode explicitly and reject
  any response whose echoed mode is `public`.

### Assets

| Asset | ID |
| - | - |
| USDT, BNB Chain | `nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near` |
| USDC, BNB Chain | `nep141:bnb-0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.omdep.near` |
| USDC, Base | `nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near` |

Older `nep245:v2_1.omni.hot.tg:56_...` IDs for BNB Chain are marked deprecated.

### Observed payment protocol

1. `EXACT_OUTPUT` from a private balance fixes what the supplier receives. A 5 USDC
   payout on Base quoted about 5.06 USDT at most, including a 1% buffer; the unused
   part is refunded to the private balance.
2. `generate-intent` returned one `transfer` for contract `intents.far`, to the
   quote's deposit address, for exactly `amountIn`. The app checks every field
   before the wallet is asked to sign.
3. That signing payload was valid for about three days, longer than the deadline
   requested. After submission a payment must therefore be treated as possibly
   live, and never retried, until it settles or is refunded.
4. An intent signed by an **empty** balance is accepted (`201`), reported as `PROCESSING` with a
   `depositedAmount`, and turns `FAILED` after about 30 seconds. That field is not proof of a deposit.

All eight routes the app offers were quoted: [`app-routes.json`](../evidence/feasibility/app-routes.json).

### Recorded responses

[`evidence/feasibility/probe-with-partner-key.json`](../evidence/feasibility/probe-with-partner-key.json)
holds the successful run. Its `partnerKeySent: false` means only that the script had
no key: the build environment's proxy added it. In that setup the balance lookup
returned `401`, although it succeeded without the partner key.


[`evidence/feasibility/probe-without-partner-key.json`](../evidence/feasibility/probe-without-partner-key.json)
holds the probe output, including a signed public quote used as the control.

## Verification

- Quotes are signed by 1Click; `verifyQuoteSignature` in the official SDK checks them.
- The BNB Chain top-up and any payout to a public chain can be checked by RPC.
- The private leg has no public RPC. Evidence for it comes from the 1Click API and
  the parties' own balances, so it is **not** independently verifiable by a third
  party. Receipts must say so.

## Fees, limits and refunds

- Without a key, public quotes cost an extra 0.25%. Confidential swaps carry a
  separate fee set by NEAR's operator; read it from the live quote.
- No minimum is listed for BNB Chain, Base or Solana. Tron as origin: $100.
- Statuses include `KNOWN_DEPOSIT_TX`, `INCOMPLETE_DEPOSIT` and `REFUNDED`. A
  refund fee may apply. Funds sent after the quote deadline may be lost.
- No numeric rate limit was found in the pages reviewed.

## Trust assumptions

- The private shard is a permissioned NEAR fork run by a small validator set. Users
  trust those validators and the bridge that holds the backing tokens.
- The 1Click operator sees transaction details and may share them with
  authorities and analytics providers (Terms, section 7.1). Payments are
  confidential from the public, **not** from the operator.
- The operator does not warrant anonymity or unlinkability, and may withdraw
  confidential access at any time (sections 7.1 and 2.9).
- The project brief mentions a TEE-based bridge. The core confidential docs
  reviewed do not describe one, so we do not claim it.

## Hackathon fit

- Track: NEAR Intents, Confidential Intents, $10,000. Payments is a named category.
- Submissions close 15 January 2027, 23:59 UTC.
- Required: codebase, app website, an X post and a video pitch.
- Criteria, read on HackQuest on 30 December 2026: originality of the approach, real-world applicability with a clear
  target user, and production readiness ("Show a working flow and explain what is ready to use today").
- The track asks for confidential intents in a core user flow that users can try. It does not state that a settled
  mainnet payment is required.

## Sources

- https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/confidential-swaps
- https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/signed-intent-execution
- https://docs.near-intents.org/integration/distribution-channels/1click-api/authentication
- https://docs.near-intents.org/integration/distribution-channels/1click-api/verify-quote-signature
- https://docs.near-intents.org/integration/market-makers/confidential-intents
- https://docs.near-intents.org/resources/fees
- https://docs.near-intents.org/resources/swap-limits
- https://docs.near-intents.org/security-compliance/terms-of-service
- https://www.bnbchain.org/en/blog/introducing-the-bnb-chain-privacy-hackathon-with-65-000-in-base-prizes
