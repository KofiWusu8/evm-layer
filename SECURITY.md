# Security Policy

## Testnet only

This project is an OP Stack optimistic rollup settling to Ethereum
**Sepolia testnet**. During the 30-day build (starting 2026-12-29) and
until further notice:

- Nothing in this repository is deployed to Ethereum mainnet.
- No real funds should ever be sent to any address associated with this
  project. Testnet ETH has no monetary value; treat every contract,
  bridge and RPC here as experimental.
- Admin keys, sequencer keys and deployer keys used on testnet must never
  be reused on mainnet or any network holding real value.

## Mainnet gate

A mainnet deployment is out of scope for month one. It may only be
considered after all of the following, in order:

1. The public testnet has run reliably with monitoring, alerting and
   rehearsed incident/upgrade runbooks.
2. An independent security review of the contracts, configuration, admin
   key setup and upgrade paths is complete, with findings fixed or
   explicitly accepted in writing.
3. A separate, explicit decision by the project owner to proceed,
   recorded in this repository.

No commit, release tag or roadmap entry overrides this gate.

## Secret handling

- Private keys, mnemonics and seed phrases never go in this repository:
  not in code, config, docs, issues, commit messages or CI logs.
- Secrets live in GitHub Actions secrets or secure local storage, and are
  injected at runtime. `.env` files are never committed.
- CI includes a simple grep-based scan for obvious private-key material.
  It is a guardrail, not a guarantee: if a secret is ever committed, treat
  it as compromised, rotate it immediately, and only then clean the
  history.
- RPC API keys and similar credentials follow the same rule, even on
  testnet, so the habit is in place before anything valuable exists.

## Responsible disclosure

If you find a security issue in this project:

- Preferred: use GitHub's private vulnerability reporting for this
  repository (Security tab → "Report a vulnerability"), if it is enabled.
- If that is not available, open a GitHub issue that says you have a
  security report and how the maintainer can reach you, **without**
  including exploit details, keys or other sensitive material in the
  public issue. The maintainer will arrange a private channel.
- Please do not test against any mainnet system, and do not put real funds
  at risk to demonstrate an issue; Sepolia testnet reproduction is enough.

There is no bug bounty at this stage, and no response-time guarantee
during the 30-day build, but reports are welcome and will be acknowledged
in the daily build log once fixed or assessed.

## Supported versions

Only the current `main` branch and the latest tagged testnet release are
supported. Older tags are historical snapshots of a testnet experiment,
not maintained software.
