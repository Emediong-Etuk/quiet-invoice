# Test report

29 December 2026, Node 22, PostgreSQL 16, Chromium. Raw output is in [`evidence/tests`](../evidence/tests).

| Suite | Result | What is real |
| - | - | - |
| Unit | 69 of 69 passed | Pure functions, no mocks |
| Integration | 27 of 27 passed | Real PostgreSQL. **NEAR Intents and chain reads are mocked** |
| Security | 23 of 23 passed | Real PostgreSQL and request handling. **NEAR Intents and chain reads are mocked** |
| End to end, desktop and mobile | 9 of 9 passed | Real browser, server and signatures. Journey A uses **live** NEAR Intents quotes; B and C start from **mocked** settlements |
| Hosted app | 8 of 8 passed | The deployed site: live quote, live private balance (empty), and the exact top-up transaction, which the test wallet declines. The wallet's public balance is **mocked** in the top-up test |
| Offered routes | 8 of 8 quoted | **Live** signed confidential quotes, dry run |

Coverage was not measured. An earlier end-to-end run failed 1 of 9: a performance script had used up the
request limit, and the supplier page wrongly said the link was invalid. The page now tells a temporary
error from an invalid link, and a test covers it.

## Not proven

- **No real payment has settled through QuietInvoice yet.** Quotes, signing and submission are live
  tested, but only with an unfunded wallet.
- Whether NEAR Intents always reports the payout transaction for a confidential payment is unknown
  until one settles. The app waits rather than assuming.
- No screen reader test and no testing with real wallet extensions.

## Live test of an unfunded payment

An unfunded wallet signed a 5 USDC payment. NEAR Intents accepted it, reported `PROCESSING` with a
`depositedAmount` that did not exist, then `FAILED` after about 30 seconds. QuietInvoice never showed it
as paid. The test led to two fixes, listed in the [security report](SECURITY_REPORT.md).

## Live test of the verifier

Run against an unrelated, real Base USDC transfer. A wrong amount, a wrong recipient and an invented
transaction each failed with exit code 1.

## Performance

Local production build, median of five loads on an emulated phone (4x slower CPU, 1.6 Mbit/s). See
[`performance.json`](../evidence/tests/performance.json). Not the hosted app.

| Page | Largest paint | Transfer |
| - | - | - |
| Home | 0.64 s | 310 KB |
| Sample app | 0.62 s | 285 KB |
| Verify | 0.61 s | 383 KB |
| Demo | 0.63 s | 301 KB |
