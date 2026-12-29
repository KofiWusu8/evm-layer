# evm-layer apps: bridge UI and status dashboard

Specification for Days 18–22 of the 30-day build (started 2026-12-29).
**Nothing here is built yet, and there is no live network to show data
from.** This document defines the screens, states and error handling so
the frontend can be built against the SDK (`../sdk`) once deposits and
withdrawals work end to end on Sepolia.

Ground rules:

- Testnet only. Every screen states plainly that this is Ethereum Sepolia
  testnet and the assets have no monetary value.
- No fake live data, ever. If the L2 is not deployed or an RPC is down,
  the UI says so; it never renders invented block numbers, balances,
  addresses or transaction hashes. Placeholder values in design mockups
  must be visibly marked as placeholders and must not ship.
- Contract addresses come from the recorded deployment config in this
  repo, never from constants typed into components.

## 1. Bridge UI

Purpose: move test ETH between Sepolia (L1) and evm-layer (L2) and make
the state of every transfer legible.

### Screens

1. **Bridge (main)**
   - Direction toggle: Deposit (Sepolia → evm-layer) / Withdraw
     (evm-layer → Sepolia).
   - Amount input with the connected wallet's balance on the source chain,
     read live from RPC; "Max" fills balance minus a gas reserve estimate.
   - Destination address defaults to the connected account, editable, with
     checksum validation.
   - Fee and timing summary before signing: estimated L1 gas for deposits;
     for withdrawals, the prove/finalise steps and the challenge-period
     wait stated up front, in plain language.
   - Review step before the wallet prompt: direction, amount, from/to
     chains and addresses, and what happens next.
2. **Transfer detail**
   - One page per transfer, reachable by transaction hash, showing the
     stage timeline from the SDK: deposits `submitted → l1-confirmed →
     l2-included`; withdrawals `initiated → ready-to-prove → proven →
     ready-to-finalise → finalised`.
   - Each stage links to the relevant explorer (Sepolia explorer for L1,
     the evm-layer explorer once it exists; until then, show the hash as
     copyable text rather than a dead link).
   - Action buttons appear only when the next step is actually available
     (Prove, Finalise), with the remaining wait shown when it is not.
3. **History**
   - Transfers for the connected account, newest first, each row showing
     direction, amount, current stage and age. Sourced from chain data via
     the SDK, not from local storage alone; locally remembered hashes may
     supplement but must be labelled as such if chain lookup fails.

### States

- **No wallet connected:** explain what connecting enables; bridge form
  disabled, status dashboard still readable.
- **Wrong network:** name the required chain (Sepolia for deposits,
  evm-layer L2 for withdrawals) and offer a one-click switch/add-network
  request to the wallet. Never submit on the wrong chain.
- **Insufficient balance / amount invalid:** inline message under the
  amount field; submit disabled. Zero, negative and non-numeric amounts
  are invalid.
- **Awaiting wallet signature:** modal state that can be dismissed back to
  the form without losing input; a rejected signature returns to the form
  with a neutral "signature rejected, nothing was sent" message.
- **Pending stages:** timeline shows completed, current and upcoming
  stages; polling backs off and stops on terminal states. Closing the tab
  loses nothing: the transfer detail URL is shareable and resumable.
- **Challenge period (withdrawals):** countdown to `ready-to-finalise`
  derived from chain timestamps, with copy explaining why the wait exists
  (fraud-proof window) and that funds are not lost during it.

### Error handling

- RPC unreachable or rate-limited: banner naming which chain's RPC failed,
  retry button, and the last successful read time. Balances and stages
  freeze with a "stale" marker instead of silently updating to wrong
  values.
- Transaction reverted: show the revert reason when available, the hash,
  and whether any funds moved (they did not, on a revert).
- Deposit confirmed on L1 but not yet included on L2 beyond the expected
  window: escalate copy from "in progress" to "taking longer than usual",
  link to the status dashboard, and never mark it failed on a timeout
  alone.
- Wallet disconnects mid-transfer: the transfer continues on chain; the UI
  says so and keeps the detail page readable without a wallet.
- Every error message states what happened, what it means for the user's
  funds, and the next action. No raw error codes without a plain-language
  explanation alongside.

## 2. Status dashboard

Purpose: one public page answering "is evm-layer up, and is it keeping up
with Sepolia?"

### Screens

1. **Overview**
   - L2 latest block number and block time trend, sequencer status
     (producing blocks or stalled, judged by block age).
   - Batcher status: last batch posted to Sepolia, its L1 block and age.
   - Proposer status: last output root submitted, its L2 block and age.
   - Bridge summary: portal address (once deployed; "not deployed yet"
     until then), total value locked on L1 read from chain, and counts of
     deposits/withdrawals by stage if derivable from chain data.
   - Chain parameters: L1 Sepolia (11155111), L2 chain ID once finalised,
     public RPC URL once one exists. Absent values render as "not yet",
     never as invented numbers.
2. **Incident / maintenance banner area**
   - Driven by a config file in this repo, so posting a notice is a
     reviewed commit, not a database edit. Empty by default.

### States and error handling

- **Pre-launch (current state):** the dashboard, if deployed before the
  L2 exists, shows the build phase and what is not live yet. It must not
  simulate metrics.
- **Partial outage:** each panel fails independently with its own error
  and last-updated time; one dead RPC does not blank the page.
- **Stale data:** every metric carries its read time; anything older than
  its polling interval is visually marked stale.
- **Sequencer stalled / batcher behind:** status turns amber, then red,
  on thresholds defined alongside the monitoring work (Days 23–26), with
  the threshold shown next to the status so the judgement is auditable.

## Build order (Days 18–22)

1. App shell, wallet connection, network switching, read-only balances.
2. Deposit flow against the SDK on Sepolia, with transfer detail page.
3. Withdrawal flow including prove/finalise and challenge-period states.
4. Status dashboard panels wired to real RPC reads.
5. Error-state pass: RPC failure, wrong network, rejected signature,
   reverted transaction, stalled sequencer, each reproduced deliberately
   before the UI is called done.
