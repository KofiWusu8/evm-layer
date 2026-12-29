# Node

Component map and local devnet plan for the EVM Layer Testnet, an OP Stack
optimistic rollup settling to Ethereum Sepolia. Testnet only: no mainnet, no
real funds, and no secrets in this repository.

Nothing here is running yet. Commands marked **planned** have not been
verified against a pinned OP Stack release; exact flags will be confirmed
when the release version is chosen and the devnet is first brought up. Do not
copy a planned command into a production context.

## Components

| Component | Role | Talks to |
| --- | --- | --- |
| `op-geth` | L2 execution client: executes transactions, holds state, serves JSON-RPC | `op-node` via the Engine API |
| `op-node` | Rollup consensus: derives L2 blocks from L1 data; as sequencer, orders new transactions | L1 RPC, `op-geth` |
| `op-batcher` | Compresses L2 transaction data and publishes batches to L1 (calldata or EIP-4844 blobs) | L1 RPC, `op-node`, `op-geth` |
| `op-proposer` | Submits L2 output roots to L1 as dispute games via the DisputeGameFactory | L1 RPC, `op-node` |
| L1 contracts | OptimismPortal, DisputeGameFactory, SystemConfig, L1StandardBridge, L1CrossDomainMessenger on Sepolia | deployed once, then read by all components |

A read-only replica node is just `op-node` plus `op-geth` without the
sequencer role: it derives the chain from L1 batch data and can verify the
sequencer's blocks independently.

## Local devnet plan, Days 1-12

The goal of the first twelve days is a local devnet first, then the same
components pointed at Sepolia. Local comes first so genesis, configuration,
and deposit/withdrawal flows can be exercised without spending testnet ETH
or waiting on L1 block times.

### Days 1-3: repository and parameters

- Pin the OP Stack release version and record it in the deployment notes.
  **Planned:** choose the latest stable release at build time; no version is
  claimed until it is actually checked out and built.
- Choose the L2 chain ID after a uniqueness check against existing chain
  IDs, then record it in `config/chain.json`. Until then it stays `null`.
- Generate role addresses (sequencer, batcher, proposer, guardian, deployer)
  with keys held outside the repository, for example in a local keystore or
  a secrets manager. Only the public addresses go into configuration.
- Stand up CI that builds the components and runs the test suites.

### Days 4-7: local devnet

- **Planned:** bring up a local L1 (a local Ethereum devnet) and deploy the
  OP Stack L1 contracts to it using the upstream deployment tooling for the
  pinned release. Exact commands are TBD until the release is pinned, because
  the deployment flow differs between OP Stack versions.
- **Planned:** generate the L2 genesis from the deployment output and start
  `op-geth` and `op-node` in sequencer mode against the local L1.
- Verify: L2 blocks are produced every 2 seconds, a plain ETH transfer
  confirms on L2, and a deposit from the local L1 portal appears on L2.
- **Planned:** start `op-batcher` and `op-proposer` against the local L1.
  Verify batches land on L1 and an output root dispute game is created.
- Exercise a full withdrawal locally with a shortened challenge period so
  prove and finalise can both be tested end to end. The shortened value is
  for local testing only and will not be the Sepolia value.

### Days 8-12: Sepolia deployment

- Fund the deployer, batcher, and proposer addresses with Sepolia ETH from a
  public faucet. Amounts and faucet choice are TBD; batcher and proposer
  need ongoing balances to pay L1 gas.
- **Planned:** deploy the L1 contracts to Sepolia (chain ID 11155111) and
  record every verified address in `config/chain.json`. No address is
  published before it is read back from Sepolia.
- **Planned:** generate the Sepolia-backed L2 genesis, then start `op-geth`,
  `op-node` (sequencer), `op-batcher`, and `op-proposer` against a Sepolia
  RPC endpoint. The RPC credential, if any, is supplied by environment
  variable at runtime and never committed.
- Verify against Sepolia: deposits credit on L2, batches are published to
  the batch inbox, dispute games are created by the proposer, and a fresh
  replica node can sync the L2 purely from Sepolia data.
- Publish the first deployment record: contract addresses, pinned versions,
  role addresses, and known limitations.

## Configuration rules

- `config/chain.json` is the single source of truth for public parameters:
  chain IDs, role addresses, and, after deployment, contract addresses.
- Private keys, seed phrases, and RPC API keys are never committed. They are
  injected at runtime through environment variables or a secrets manager.
- Any command in this file marked **planned** or TBD is a sketch of intent,
  not a verified runbook. It becomes a runbook only after it has been run
  successfully and the output checked.

## Not yet decided

- The pinned OP Stack release version.
- The L2 chain ID (pending uniqueness check).
- Whether batches use calldata or EIP-4844 blobs on Sepolia.
- The Sepolia withdrawal challenge period.
- Hosting for the sequencer and the public RPC endpoint.
