# @evm-layer/sdk

TypeScript SDK for **evm-layer**, an OP Stack optimistic rollup settling to
Ethereum Sepolia. Testnet phase only: no mainnet, no real funds.

Status: **scaffold (Day 1 of the 30-day build, started 2026-12-29).**
What exists today is configuration types and validation in `src/index.ts`.
Deposit, withdrawal and status helpers are planned for Days 13–17 and do
not exist yet. Nothing in this package contains a deployed contract
address, because nothing is deployed yet.

## Scope for Days 13–17

1. **Deposits (L1 → L2)**
   - Build and send a deposit transaction to the L1 portal contract on Sepolia.
   - Wait for the L1 transaction to confirm, then track the corresponding
     L2 transaction until it is included.
   - Surface each stage distinctly: `submitted`, `l1-confirmed`,
     `l2-included`, `failed`.
2. **Withdrawals (L2 → L1)**
   - Initiate a withdrawal on L2.
   - Prove the withdrawal on L1 once the output root is available.
   - Finalise on L1 after the challenge period, with the remaining wait
     exposed to callers instead of hidden behind a spinner.
   - Surface each stage distinctly: `initiated`, `ready-to-prove`,
     `proven`, `ready-to-finalise`, `finalised`, `failed`.
3. **Status**
   - L1 and L2 chain IDs, latest block numbers, and whether the L2 is
     advancing, read from the configured RPC endpoints.
   - Deposit/withdrawal lookup by transaction hash, returning the stage
     above plus the evidence for it (block numbers, timestamps).
4. **Configuration**
   - `EvmLayerConfig` and `validateConfig` (already implemented).
   - L2 chain ID and portal address stay `null` in examples and defaults
     until the genesis is finalised and the portal is deployed to Sepolia;
     the real values will be recorded in this repo at that point.

Design rules:

- Dependency-free core where practical; any dependency added later must be
  justified in the commit that adds it.
- No hard-coded addresses that are not real, recorded deployments.
- Errors are typed and descriptive; a wrong network is an error, never a
  silent fallback. In the testnet phase the only accepted L1 is Sepolia
  (chain ID 11155111), enforced by `validateConfig`.

## Usage

Implemented today — configuration validation:

```ts
import { SEPOLIA_CHAIN_ID, validateConfig } from "@evm-layer/sdk";

const config = validateConfig({
  l1ChainId: SEPOLIA_CHAIN_ID, // 11155111
  l2ChainId: null, // not finalised yet
  l1RpcUrl: "https://your-sepolia-rpc.example",
  l2RpcUrl: "https://your-evm-layer-rpc.example",
  portalAddress: null, // not deployed yet
});
```

Planned API (Days 13–17, **not implemented yet** — shown so the shape can
be reviewed before it is built):

```ts
// PLANNED, does not exist yet.
import { createClient } from "@evm-layer/sdk";

const client = createClient(config);

const deposit = await client.deposit({ amountWei, signer });
await deposit.waitForL2Inclusion();

const withdrawal = await client.withdraw({ amountWei, signer });
await withdrawal.prove();
await withdrawal.finalise(); // after the challenge period

const status = await client.getStatus();
const lookup = await client.getTransferStatus(txHash);
```

## Development

No external dependencies. `package.json` exposes a single `check` script
(`node --check src/index.ts`); there is no build step or test suite yet.
Tests land with the Days 13–17 implementation, against a local devnet
first and Sepolia second.
