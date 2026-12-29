# EVM Layer

An EVM Layer 2 on Ethereum, built with the OP Stack.

EVM Layer gives developers low-cost, fast EVM execution with Ethereum as the settlement and data availability layer. Solidity contracts deploy unchanged, users pay gas in ETH, and assets move between Ethereum and EVM Layer through the canonical bridge.

## Architecture

- **Execution:** EVM-compatible L2 (op-geth), 2-second blocks
- **Rollup:** OP Stack optimistic rollup (op-node, op-batcher, op-proposer)
- **Settlement and data availability:** Ethereum, with the current development phase settling to Sepolia (L1 chain ID 11155111)
- **Gas token:** ETH, bridged from L1
- **Bridge:** deposits and withdrawals through the L1 portal and standard bridge, with fault proofs securing withdrawals

See [docs/architecture.md](docs/architecture.md) for the full design, trust assumptions and component map.

## Status

In active development. The current phase is the Sepolia testnet: chain parameters, architecture and SDK foundations are in place, with L1 contract deployment, sequencer operation and the bridge following in the roadmap. Nothing is deployed yet; contract addresses will be published here only after they are deployed and verified on Sepolia.

Mainnet follows only after a reliable public testnet, an independent security review, and an explicit launch decision. Do not send real funds to any address associated with this project during the testnet phase.

## Repository layout

```text
config/     chain parameters
contracts/  L1 deployment configuration and scripts
node/       sequencer, batcher, proposer and devnet
sdk/        TypeScript SDK for deposits, withdrawals and status
apps/       bridge interface and network status dashboard
docs/       architecture, roadmap and development log
```

## Roadmap

See [docs/roadmap-30-days.md](docs/roadmap-30-days.md) for the development roadmap and [docs/daily-log.md](docs/daily-log.md) for progress updates.

## Engineering

Work is divided across specialist workstreams (contracts and node, bridge and SDK, frontend, test/security/DevOps) and integrated through CI. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md) for the testnet policy, secret-handling rules and the mainnet readiness gate.
