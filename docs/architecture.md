# Architecture

EVM Layer Testnet is a proposed OP Stack optimistic rollup settling to
Ethereum Sepolia. It is a testnet project: no mainnet deployment, no real
funds, and no production security claims. Nothing described here is deployed
yet, so this document contains no contract addresses. Addresses will be added
only after a deployment is made and verified on Sepolia.

## Overview

The chain has two layers:

- **L1: Ethereum Sepolia** (chain ID 11155111). Holds the rollup contracts,
  escrows bridged ETH and tokens, receives transaction batch data, and is
  where output roots are proposed and disputed.
- **L2: EVM Layer Testnet.** An EVM execution environment with 2-second
  blocks, ETH as the gas token, and a single sequencer in the first phase.
  Its chain ID is not chosen yet; it must pass a uniqueness check against
  existing chain IDs before use, and it is not registered anywhere.

Users transact on L2. The sequencer orders transactions and produces L2
blocks. Batch data is published to L1 so that anyone can reconstruct the L2
state from L1 data alone. Periodically, a proposer submits an L2 output root
to L1. Withdrawals back to L1 are only final after the challenge period, so
that an incorrect output root can be disputed before funds are released.

## L1 contracts (Sepolia)

These are the standard OP Stack L1 contracts. None are deployed yet.

- **OptimismPortal**: the entry point for deposits from L1 to L2 and for
  proving and finalising withdrawals from L2 to L1. It escrows the ETH that
  backs L2 balances.
- **DisputeGameFactory**: creates fault-proof dispute games. In current
  OP Stack releases, output roots are proposed as dispute games through this
  factory, and a game that survives its challenge period (or wins a dispute)
  is what the portal trusts for withdrawals. This replaces the older
  **L2OutputOracle**, which stored output roots directly in pre-fault-proof
  releases. Which exact release and contract set we deploy will be pinned in
  the deployment record; this project will use the dispute-game design, not
  the legacy oracle.
- **SystemConfig**: stores L2 system parameters on L1, such as the batcher
  address, gas configuration, and resource limits. The L2 reads these values
  from L1, so changing them is an L1 transaction.
- **L1StandardBridge**: escrows ERC-20 tokens (and routes ETH) for the
  standard bridge between L1 and the L2 standard bridge predeploy.
- **L1CrossDomainMessenger**: passes arbitrary messages between L1 and L2
  and is used by the bridge contracts.
- **SuperchainConfig**: shared configuration, including the guardian role
  that can pause the portal and bridge in an emergency.
- **ProtocolVersions**: records the recommended and required protocol
  versions for node operators.

Supporting roles on L1 (addresses to be assigned at deployment, keys never in
this repository): the deployer, the guardian, the batcher, and the proposer.

## L2 components

- **op-geth**: the execution client. It executes EVM transactions, maintains
  L2 state, and serves the standard Ethereum JSON-RPC API. It does not decide
  block ordering by itself; it builds blocks the rollup node asks for.
- **op-node**: the rollup consensus client. It derives the L2 chain from L1
  data (deposits, batches, and system configuration), drives op-geth through
  the Engine API, and, when running as the sequencer, orders incoming
  transactions into new L2 blocks.
- **op-batcher**: collects L2 blocks from the sequencer, compresses the
  transaction data into batches, and publishes them to L1. Batch data goes
  to a dedicated batch inbox address on L1, either as transaction calldata
  or, where supported, as EIP-4844 blobs. This is the data availability
  mechanism: the full transaction data needed to reconstruct L2 state is on
  L1, not held privately by the operator.
- **op-proposer**: periodically submits L2 output roots to L1 by creating
  dispute games through the DisputeGameFactory. Withdrawals are proven
  against these output roots.

L2 system contracts (predeploys) such as the L2 standard bridge, the L2
cross-domain messenger, and the gas price oracle are part of the OP Stack
genesis state. They are not written from scratch in this project.

## Deposit flow (L1 to L2)

1. A user calls the OptimismPortal (for ETH) or the L1StandardBridge (for
   tokens) on Sepolia.
2. The portal emits a deposit event on L1; the deposited ETH stays escrowed
   in the portal.
3. op-node observes the L1 deposit and includes it as a special deposit
   transaction in an upcoming L2 block.
4. The user's L2 balance increases. Deposits do not wait for a challenge
   period; they are final once the L1 deposit is sufficiently confirmed and
   derived on L2.

## Withdrawal flow (L2 to L1)

1. A user initiates a withdrawal on L2 through the L2 bridge/messenger
   predeploys, which records the withdrawal in L2 state.
2. After the proposer has submitted an output root covering that L2 block,
   the user proves the withdrawal against that output root on the
   OptimismPortal on L1.
3. The withdrawal must then wait out the challenge period (7 days in the
   standard mainnet configuration; the testnet value will be set at
   deployment and documented). During this window, anyone can dispute the
   output root through a fault-proof game.
4. If the output root stands, the user finalises the withdrawal on L1 and
   the portal releases the escrowed ETH (or the bridge releases tokens).

This delay is inherent to optimistic rollups. There is no fast-withdrawal
liquidity provider in this project.

## Data availability

Transaction batch data is published to Ethereum Sepolia by op-batcher. Any
third party can run op-node and op-geth, read the batches and deposits from
L1, and derive the same L2 chain without trusting the sequencer. If the
sequencer goes offline, the L2 stops producing new blocks, but the data
needed to reconstruct state and exit through L1 remains available. No
alternative data availability layer is used.

## Trust assumptions

- **Single sequencer.** In the first phase one operator orders transactions.
  It can delay or censor transactions and can go offline, halting the chain.
  It cannot steal funds or forge state, because batches and output roots are
  checked against L1 data and dispute games.
- **Proposer and challengers.** Safety of withdrawals depends on output
  roots being disputable and on at least one honest challenger watching
  during the challenge period. On a small testnet, that watcher is us; this
  is a real limitation, not a solved problem.
- **Guardian.** The guardian role can pause deposits and withdrawals in an
  emergency. That is a centralised safety lever held by the project.
- **Upgrade keys.** OP Stack contracts are upgradeable through proxy admins.
  Whoever holds those keys can change the rules. On this testnet the keys
  will be held by the project, documented publicly, and never committed to
  this repository.
- **Sepolia itself.** The L1 is a testnet. Sepolia ETH has no value, and
  Sepolia can be reset or deprecated by its operators. Nothing here should
  ever hold real funds.

## What is not built yet

As of the project start (2026-12-29), none of the following exists:

- No L1 contracts deployed to Sepolia, and therefore no addresses to publish.
- No L2 genesis, no chosen L2 chain ID, and no chain ID registration.
- No running sequencer, batcher, proposer, or public RPC endpoint.
- No bridge user interface, block explorer, or faucet.
- No monitoring, alerting, or incident runbook.
- No security audit and no mainnet plan. Mainnet would require a separate
  decision, a security review, and production key management.

The 30-day build order is tracked in the repository README and daily log.
This document will be updated as components are actually deployed, with
verified addresses and versions replacing the descriptions above.
