# 30-Day Roadmap: EVM Layer 2 on Ethereum

An OP Stack optimistic rollup settling to Ethereum Sepolia, built in public
over 30 days starting 2026-12-29.

**Testnet only for the whole of month one.** No mainnet deployment and no
real funds without a security review and a separate, explicit decision.

## Daily push rule

Every day ships one tested, working slice: code that runs, tests that pass,
or docs that match the code as it actually is. No empty commits, no
placeholder commits to fill a day, and no claims (deployed, live, audited)
that have not been verified. Each day's work is recorded in
[daily-log.md](daily-log.md).

## Phases

### Days 1–3: Repo, spec, local devnet

- Public repository, README, architecture decision record, chain parameters
  (`config/chain.json`), CI skeleton.
- OP Stack components pinned to specific versions; local devnet brought up
  and torn down from a single documented command.
- Exit check: a fresh clone can start the devnet and produce L2 blocks
  locally, following only the README.

### Days 4–7: Genesis and L1 contracts on Sepolia

- L2 genesis generated from the chain config; predeploys documented.
- L1 contracts (portal, bridge, output oracle / dispute game contracts as
  required by the pinned OP Stack version) deployed to Ethereum Sepolia.
- Contract deployment scripts are reproducible and record addresses in the
  repo; no private keys in the repo, ever.
- Exit check: deployed Sepolia addresses verified on a block explorer and
  linked from the docs.

### Days 8–12: Sequencer, batcher, proposer

- Sequencer producing L2 blocks against the Sepolia deployment.
- Batcher posting transaction batches to Sepolia; proposer submitting
  output roots.
- A second node syncs the L2 chain from L1 data alone, proving the data
  availability path works.
- Exit check: batch and output transactions visible on Sepolia; syncing
  node reaches the sequencer's head.

### Days 13–17: Bridge and SDK

- ETH deposit (Sepolia → L2) and withdrawal (L2 → Sepolia, respecting the
  challenge period) working end to end.
- TypeScript SDK v0.1: deposit, withdraw, transaction status, chain info.
- Integration tests covering the full bridge round trip on testnet.
- Exit check: a scripted deposit and withdrawal complete against the public
  testnet using only the SDK.

### Days 18–22: Bridge UI and status dashboard

- Web bridge UI for deposits and withdrawals.
- Network status dashboard: L2 head, batcher/proposer liveness, latest
  output root, bridge queue.
- Public RPC endpoint for the testnet, developer docs, and a sample
  contract deployment guide.
- Exit check: an outside developer can connect a wallet, get testnet ETH,
  bridge it, and deploy a sample contract using only the docs.

### Days 23–26: Security, testing, monitoring

- Invariant and end-to-end test expansion; CI runs the real suites.
- Monitoring and alerts for sequencer, batcher and proposer; incident and
  upgrade runbooks written and rehearsed on testnet.
- Security pass over contracts config, admin keys and upgrade paths;
  findings tracked as issues, fixes shipped or explicitly accepted.
- Exit check: killing the batcher in a drill produces an alert and the
  runbook restores it.

### Days 27–30: Public testnet hardening and v0.1.0

- Hardening from testnet feedback; docs completed and checked against the
  running system.
- Demo application deployed on the L2.
- `v0.1.0` release tagged with release notes; month-one retrospective
  published, including what failed.
- Mainnet readiness checklist drafted. It is a checklist, not a launch:
  mainnet still requires a security review and a separate explicit
  decision.

## Day by day

| Day | Focus |
| --- | --- |
| 1 | Repo created, stack chosen (OP Stack / Sepolia), agent division, CI and docs skeleton |
| 2 | Architecture decision record and chain parameters |
| 3 | Local devnet up from a fresh clone |
| 4 | Genesis generation from chain config |
| 5 | L1 contract deployment scripts, dry run |
| 6 | L1 contracts deployed to Sepolia |
| 7 | Deployment verified and documented |
| 8 | Sequencer running against Sepolia deployment |
| 9 | Batcher posting batches to Sepolia |
| 10 | Proposer submitting output roots |
| 11 | Independent node syncs from L1 data |
| 12 | Node operations runbook, first reliability fixes |
| 13 | Deposit flow (Sepolia → L2) end to end |
| 14 | Withdrawal flow (L2 → Sepolia) end to end |
| 15 | SDK v0.1: deposit, withdraw, status |
| 16 | Bridge integration tests in CI |
| 17 | SDK docs and examples |
| 18 | Bridge UI: deposits |
| 19 | Bridge UI: withdrawals and status |
| 20 | Status dashboard |
| 21 | Public RPC and developer docs |
| 22 | Sample contract guide, outside-developer walkthrough |
| 23 | Invariant and end-to-end test expansion |
| 24 | Monitoring and alerting |
| 25 | Incident and upgrade runbooks, failure drill |
| 26 | Security pass and fixes |
| 27 | Public testnet hardening |
| 28 | Demo application on the L2 |
| 29 | Release candidate, docs checked against the running system |
| 30 | `v0.1.0` release and month-one retrospective |

Dates may shift if a phase's exit check fails; the daily push rule does
not. A slipped milestone is reported in the daily log, not hidden.
