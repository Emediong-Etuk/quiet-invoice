# Security report

Self-review, 29 December 2026. Not an independent audit. Threats are in
[THREAT_MODEL.md](THREAT_MODEL.md).

## Found and fixed during development

| Severity | Finding | Fix |
| - | - | - |
| High | Signing with an empty private balance was accepted by NEAR Intents, then failed. The invoice stayed locked with no way to pay it | Signing needs a visible, sufficient balance, or a clear warning if it cannot be read. The invoice reopens only after the signature has expired and nothing was paid |
| High | The verification script reported SUCCESS for a home-made receipt built around a stranger's real transfer | SUCCESS now also needs the app to confirm it issued the receipt; otherwise the result is INCONCLUSIVE |
| Medium | The ownership proof for private balances used a contract salt copied from documentation. The salt had rotated, so no balance could be read. No funds were at risk | The salt is read from the contract |
| Medium | Rate limits used the last forwarded address, which on Render is an internal proxy, so all visitors shared one limit | Uses the visitor address set by Cloudflare, which rejects forged values |
| Medium | Every write to invoices shared one request counter, so about ten quick actions of any kind blocked document uploads | Each kind of request has its own counter, with a test |
| Medium | A dropped database connection could crash the server and print connection details to the log | Connection errors are handled and logged by type only |

## Checks in the test suite

Cross-wallet access to every business action, expired and revoked links and grants, reused sign-in
challenges, forged and foreign signatures, substituted recipient, reduced output, public-mode quotes,
unsigned quotes, tampered signing messages, duplicate submissions, reused payouts, SQL and script
injection text, disguised and oversized files, cross-site writes, encryption at rest, and error
messages that could leak data.

`npm audit --omit=dev` reported 0 vulnerabilities on 29 December 2026.

## Known gaps

- The content security policy allows inline scripts, which Next.js needs without a nonce setup.
- Rate limits are held in memory, so they apply to one server instance.
- One RPC endpoint per chain.
- Invoices are encrypted with a server-held key, not end to end.
- Supplier link views are not recorded.
