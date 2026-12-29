# Contributing and agent workflow

This repository is built by specialist agents coordinated by a lead agent, with one integrated push per day for 30 days.

## Roles

1. **Coordinator:** architecture decisions, integration, test gate, daily merge and push, daily report.
2. **Contracts and node agent:** L1 contracts, genesis, sequencer, batcher, proposer, devnet.
3. **Bridge and SDK agent:** deposit and withdrawal flows, TypeScript SDK.
4. **Frontend agent:** bridge UI, status dashboard, developer examples.
5. **Test, security and DevOps agent:** CI, invariant and end-to-end tests, monitoring, runbooks, releases.

## Rules

- One task, one branch. Agents do not edit each other's files without coordinator approval.
- Every daily push is a tested working slice. No empty or cosmetic commits to fill a day.
- No secrets in the repository, ever. Keys live in secure storage or CI secrets.
- No invented contract addresses, chain IDs, or deployment claims. Publish only what is deployed and verified.
- Testnet only. Mainnet requires a security review and an explicit launch decision.
- Documentation must match the code as it is, with planned work labelled as planned.
