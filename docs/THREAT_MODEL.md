# Threat model

Written 29 December 2026. QuietInvoice has not had an external audit.

**What we protect:** the link between a business and its suppliers, invoice contents, and the
correctness of payments. **What we do not protect:** the public top-up, the public payout, or
anything from the NEAR Intents operator.

| # | Threat | Scenario and impact | Prevention | Detection | Recovery | What remains |
| - | - | - | - | - | - | - |
| 1 | Malicious supplier | Claims non-payment, or sends a wrong or altered address | Supplier confirms the exact terms; a confirmation is void if terms change; suppliers cannot edit | Payout read from the chain; receipt names address and amount | Show the receipt and the transaction | A business that never checks the address outside the app can be deceived |
| 2 | Malicious payer | Shows a fake receipt or marks an invoice paid | No API can set "settled"; the server requires chain evidence | `/verify` and the script check fingerprint, issuance and payout | Reject the receipt | A receipt file alone proves nothing unless issuance is also checked |
| 3 | Compromised wallet | Thief signs in, sees invoices, spends the private balance | Per-payment signatures; 8 hour sessions | History on each invoice | Move funds to a new wallet; sign out | Whoever controls the wallet controls the balance. We cannot freeze it |
| 4 | Replay | An old sign-in, signature or payout is reused | One-time sign-in challenges; one live payment per invoice, enforced by the database; a payout can settle one invoice only; payouts older than the payment are refused | Duplicate submissions return without acting | None needed | The intent's own nonce is enforced by NEAR Intents, which we rely on |
| 5 | Malicious RPC | A node invents a payout, so an invoice is settled falsely | Checks token contract, recipient, amount, status, confirmations and time | `/verify` and the script read again, from the visitor's own connection | Point `RPC_*` at another node and recheck | One RPC per chain. A lying node could mislead the server |
| 6 | Compromised backend | Attacker reads invoices or alters what the wallet signs | Terms encrypted at rest; the browser checks the signing message itself | Fingerprint mismatch; wallet shows the message | Rotate secrets, redeploy | The server holds the decryption key and serves the browser code. A full takeover could read invoices and trick users |
| 7 | API manipulation | A caller changes someone else's invoice, or 1Click returns altered terms | Ownership check on every action; same-origin writes; rate limits; quotes must be signed, confidential and match the request field by field | Rejected quotes return an error; unknown IDs return 404 | Request a new quote | Rate limits are per process |
| 8 | Wrong settlement status | 1Click reports success, or a deposit, without a payout | API status alone never settles an invoice; `depositedAmount` is ignored | Payout must be found on chain | Rechecked every 20 seconds while live | If 1Click never reports the payout transaction, the invoice stays "Settling" |
| 9 | Cross-chain failure | Payment stalls, fails or is returned | Invoice locks after signing; reopens only when refunded, or failed with the signature expired | Status polling | Refund to private balance; retry | A failed payment can lock an invoice for about three days |
| 10 | MEV or observation | A watcher pairs the top-up with the payout | Payments come from a private balance; warnings against matching amounts and times | Not detectable by us | None once public | A small set of users makes guessing easier. The payout amount and address are always public |
| 11 | Validator and bridge trust | Private-network validators collude, halt, or the bridge fails; balance lost or exposed | Not preventable by us; keep only near-term funds there | Balance display | Withdraw through NEAR Intents' own tools | Real and accepted. We found no TEE described in the documentation reviewed, so none is assumed |
| 12 | Receipt leakage | A supplier link or receipt file is forwarded | Link secret stays after `#`, is stored hashed, expires and can be revoked; no search indexing of tokens, no referrer | Auditor views are recorded; supplier views are not | Revoke the link | Anyone who already saved a copy keeps it |
| 13 | Unauthorized auditor | Someone opens an invoice they were not given | Access tied to one wallet, one invoice, one level and a date; no global admin | Every auditor view is recorded | Revoke | Revoking cannot recall downloads |

## Deliberate decisions

- **No administrator role.** Nobody can open every invoice through the app. Whoever runs the
  server holds the encryption key and could read stored data.
- **No public fallback.** If a confidential quote is unavailable, the payment stops.
- **No custom contract.** Nothing here needs one, and one would add public metadata and risk.
