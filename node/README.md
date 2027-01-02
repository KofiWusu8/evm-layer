# Node

Component map and local devnet plan for the EVM Layer Testnet, an OP Stack
optimistic rollup settling to Ethereum Sepolia. Testnet only: no mainnet, no
real funds, and no secrets in this repository.

Nothing here is running yet. The OP Stack component versions are pinned in
[`config/versions.json`](../config/versions.json) (the matched Upgrade 22
bundle, pinned 2026-12-31, not deployed). Commands marked **planned** have
not been verified against that pinned bundle; exact flags will be confirmed
when the devnet is first brought up. Do not copy a planned command into a
production context.

The L2 chain ID is **233001**, recorded in `config/chain.json`. It was
checked absent from the public chain registry before being chosen; it is not
registered anywhere yet, and uniqueness must be rechecked before genesis.

## Components

| Component | Role | Talks to |
| --- | --- | --- |
| `op-reth` | L2 execution client: executes transactions, holds state, serves JSON-RPC | `op-node` via the Engine API |
| `op-node` | Rollup consensus: derives L2 blocks from L1 data; as sequencer, orders new transactions | L1 RPC, `op-reth` |
| `op-batcher` | Compresses L2 transaction data and publishes batches to L1 (calldata or EIP-4844 blobs) | L1 RPC, `op-node`, `op-reth` |
| `op-proposer` | Submits L2 output roots to L1 as dispute games via the DisputeGameFactory | L1 RPC, `op-node` |
| L1 contracts | OptimismPortal, DisputeGameFactory, SystemConfig, L1StandardBridge, L1CrossDomainMessenger on Sepolia | deployed once, then read by all components |

A read-only replica node is just `op-node` plus `op-reth` without the
sequencer role: it derives the chain from L1 batch data and can verify the
sequencer's blocks independently.

## Local devnet plan, Phases 1-3

The plan is a local devnet first, then the same components pointed at
Sepolia. Local comes first so genesis, configuration, and deposit/withdrawal
flows can be exercised without spending testnet ETH or waiting on L1 block
times.

### Phase 1: repository and parameters

- OP Stack versions are pinned as one matched bundle in
  `config/versions.json`, each with its upstream source link. Re-check the
  pins against those sources before deployment; a pin is a decision, not a
  claim that anything has been built or run yet.
- The L2 chain ID is 233001, recorded in `config/chain.json` after a
  uniqueness check. Recheck uniqueness before genesis and register the chain
  once a public RPC endpoint exists.
- Generate role addresses (sequencer, batcher, proposer, guardian, deployer)
  with keys held outside the repository, for example in a local keystore or
  a secrets manager. Only the public addresses go into configuration.
- Stand up CI that builds the components and runs the test suites.

### Phase 2: local devnet

The devnet scaffold is in the repository: `node/devnet/docker-compose.yml`
(local Anvil L1, chain ID 31337, plus the pinned OP Stack images) and
`scripts/devnet.sh` as the single entry point.

```bash
./scripts/devnet.sh check   # validate image pins against config/versions.json
./scripts/devnet.sh up      # local L1, deploy, sequencer, batcher, proposer
./scripts/devnet.sh status
./scripts/devnet.sh down    # stop and delete all devnet state
```

Honest status: the scaffold has **not yet been run end to end**. `check`
passes its static pin validation, but the first `up` must happen on a
Docker-capable host, and several pinned-version details are marked
UNVERIFIED in the compose file and script (exact image tags resolving at
first pull, op-deployer bootstrap flag names, and op-node derivation with
no L1 beacon endpoint on a calldata-only local L1). `up` refuses to start
until those are acknowledged with `EVM_LAYER_DEVNET_ACK_UNVERIFIED=1`, and
then validates each step's output and stops at the first failure. The
Phase 1 exit check is not claimed until a green run is recorded in the
development log.

Devnet rules, enforced by the script: local L1 only (any non-local RPC is
refused, and the L1 chain ID must be 31337 before anything deploys);
throwaway keys, JWT, genesis and chain state live only in the gitignored
`.devnet/` directory and are deleted by `down`; devnet keys are never
reused for Sepolia. Success is checked by polling the L2 block number
until it advances, not by containers merely starting. Remaining local
verification after first bring-up: a plain ETH transfer confirms on L2, a
deposit from the local L1 portal appears on L2, batches land on L1, a
dispute game is created, and a full withdrawal is exercised locally with a
shortened challenge period (local testing only, never the Sepolia value).

### Phase 3: Sepolia deployment

- Fund the deployer, batcher, and proposer addresses with Sepolia ETH from a
  public faucet. Amounts and faucet choice are TBD; batcher and proposer
  need ongoing balances to pay L1 gas.
- **Planned:** deploy the L1 contracts to Sepolia (chain ID 11155111) and
  record every verified address in `config/chain.json`. No address is
  published before it is read back from Sepolia.
- **Planned:** generate the Sepolia-backed L2 genesis, then start `op-reth`,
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
- `config/versions.json` is the single source of truth for pinned OP Stack
  component versions. Components are upgraded as a matched bundle, not one
  at a time, and the file records the upstream source for every pin.
- Launch is permissioned (SUPER_PERMISSIONED dispute games, game type 5)
  with interop not enabled at genesis, and batcher data availability starts
  as auto, with calldata acceptable first at low volume. See the notes in
  `config/versions.json`.
- Private keys, seed phrases, and RPC API keys are never committed. They are
  injected at runtime through environment variables or a secrets manager.
- Any command in this file marked **planned** or TBD is a sketch of intent,
  not a verified runbook. It becomes a runbook only after it has been run
  successfully and the output checked.

## Not yet decided

- The Sepolia withdrawal challenge period.
- Hosting for the sequencer and the public RPC endpoint.
- When to move from permissioned dispute games (game type 5) to
  permissionless SUPER_CANNON_KONA games (game type 9). Note that
  op-challenger and op-dispute-mon are required from launch even on the
  permissioned setup (anchor updates and invalid-claim detection), so they
  are launch services, not type 9 prerequisites.
- Lagoon activation timing for this chain, and whether interop is ever
  enabled; neither is on at genesis.
- When batch volume justifies switching batcher data availability from
  auto/calldata-first to blobs by default.
