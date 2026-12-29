# Roadmap

EVM Layer is developed in phases, each with an exit check that must pass
before the next phase is considered complete. The current phase settles to
Ethereum Sepolia.

**Testnet first.** No mainnet deployment and no real funds without a
security review and a separate, explicit launch decision.

## Development principles

Every change ships as a tested, working slice: code that runs, tests that
pass, or docs that match the code as it actually is. No claims (deployed,
live, audited) that have not been verified. Progress is recorded in the
[development log](development-log.md).

## Phases

### Phase 1: Repo, spec, local devnet

- Public repository, README, architecture decision record, chain parameters
  (`config/chain.json`), CI skeleton.
- OP Stack components pinned to specific versions; local devnet brought up
  and torn down from a single documented command.
- Exit check: a fresh clone can start the devnet and produce L2 blocks
  locally, following only the README.

### Phase 2: Genesis and L1 contracts on Sepolia

- L2 genesis generated from the chain config; predeploys documented.
- L1 contracts (portal, bridge, output oracle / dispute game contracts as
  required by the pinned OP Stack version) deployed to Ethereum Sepolia.
- Contract deployment scripts are reproducible and record addresses in the
  repo; no private keys in the repo, ever.
- Exit check: deployed Sepolia addresses verified on a block explorer and
  linked from the docs.

### Phase 3: Sequencer, batcher, proposer

- Sequencer producing L2 blocks against the Sepolia deployment.
- Batcher posting transaction batches to Sepolia; proposer submitting
  output roots.
- A second node syncs the L2 chain from L1 data alone, proving the data
  availability path works.
- Exit check: batch and output transactions visible on Sepolia; syncing
  node reaches the sequencer's head.

### Phase 4: Bridge and SDK

- ETH deposit (Sepolia → L2) and withdrawal (L2 → Sepolia, respecting the
  challenge period) working end to end.
- TypeScript SDK v0.1: deposit, withdraw, transaction status, chain info.
- Integration tests covering the full bridge round trip on testnet.
- Exit check: a scripted deposit and withdrawal complete against the public
  testnet using only the SDK.

### Phase 5: Bridge UI and status dashboard

- Web bridge UI for deposits and withdrawals.
- Network status dashboard: L2 head, batcher/proposer liveness, latest
  output root, bridge queue.
- Public RPC endpoint for the testnet, developer docs, and a sample
  contract deployment guide.
- Exit check: an outside developer can connect a wallet, get testnet ETH,
  bridge it, and deploy a sample contract using only the docs.

### Phase 6: Security, testing, monitoring

- Invariant and end-to-end test expansion; CI runs the real suites.
- Monitoring and alerts for sequencer, batcher and proposer; incident and
  upgrade runbooks written and rehearsed on testnet.
- Security pass over contracts config, admin keys and upgrade paths;
  findings tracked as issues, fixes shipped or explicitly accepted.
- Exit check: killing the batcher in a drill produces an alert and the
  runbook restores it.

### Phase 7: Public testnet hardening and v0.1.0

- Hardening from testnet feedback; docs completed and checked against the
  running system.
- Demo application deployed on the L2.
- `v0.1.0` release tagged with release notes; retrospective published,
  including what failed.
- Mainnet readiness checklist drafted. It is a checklist, not a launch:
  mainnet still requires a security review and a separate explicit
  decision.

## Beyond the testnet

Mainnet readiness, ecosystem partnerships and developer adoption follow the
public testnet and security review phases. Timelines are set by exit checks,
not by announcement dates.
