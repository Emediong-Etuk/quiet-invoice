# Development log

**29 December 2026**

- Researched NEAR Confidential Intents before writing the app. A direct confidential swap leaves a public
  deposit and payout that are easy to pair, so we chose to pay from a private balance topped up earlier.
- Confidential quotes returned 401 without a partner key. With one, every route needed was quoted.
- Built the payment core first: signed-quote checks, signing-message checks, a state machine that cannot
  settle without chain evidence, then the API and interfaces.
- Live test: NEAR Intents accepted a payment signed by an empty wallet, then failed it. Added a balance
  check, and reopening after the signature expires.
- The verification script accepted a receipt built around a stranger's transfer. It now requires issuance.
- The first hosted test found that private balances could not be read: a hardcoded contract salt had rotated. It is
  now read live.
- A browser test that failed on one run exposed the shared request counter. An earlier commit recorded that failing run; the
  fix and a passing run followed.
- The videos are built by [`video/`](../video): live app footage with an empty test wallet, labelled sample screens and code
  read from this repository. The narration is a synthetic voice, Kokoro (Apache-2.0).
- Left out: paying a supplier's private balance (no public evidence of payment), WalletConnect (needs a
  third-party relay and project ID), and a custom contract (no need).
