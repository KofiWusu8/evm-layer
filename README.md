# EVM Layer

An EVM Layer 2 on Ethereum, built with the OP Stack and settling to Ethereum Sepolia.

Built in public over 30 days, starting 29 December 2026, with a tested working slice pushed every day. Testnet only: no mainnet and no real funds without a security review and an explicit launch decision.

## What this is

- **Execution:** EVM-compatible L2 (op-geth)
- **Rollup:** OP Stack optimistic rollup (op-node, op-batcher, op-proposer)
- **Settlement and data availability:** Ethereum Sepolia (L1 chain ID 11155111)
- **Gas token:** ETH, bridged from L1
- **Bridge:** deposits and withdrawals through the L1 portal and standard bridge

## Status

Day 1: repository, architecture, chain parameters, SDK skeleton, CI and roadmap. Nothing is deployed yet. Contract addresses will be published here only after they are deployed and verified on Sepolia.

## Repository layout

```text
config/     chain parameters
contracts/  L1 deployment configuration and scripts (from Day 4)
node/       sequencer, batcher, proposer and devnet notes
sdk/        TypeScript SDK for deposits, withdrawals and status
apps/       bridge UI and network status dashboard (from Day 18)
docs/       architecture, 30-day roadmap, daily build log
```

## Roadmap

See [docs/roadmap-30-days.md](docs/roadmap-30-days.md). Daily progress is logged in [docs/daily-log.md](docs/daily-log.md).

## How this is built

Work is divided among specialist agents (contracts and node, bridge and SDK, frontend, test/security/DevOps) coordinated into one integrated, tested push per day. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md). This is a testnet. Do not send real funds to any address associated with this project.
