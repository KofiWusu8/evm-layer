# Development Log

Progress updates for EVM Layer. Each entry records what actually shipped
and how it was verified. Nothing is listed as deployed or live until it
has been checked on the network it claims to run on.

## 2026-12-29: Project foundation

**Stack chosen:** OP Stack optimistic rollup, settling to Ethereum Sepolia.
Testnet first; no mainnet and no real funds without a security
review and a separate, explicit decision.

**Repository:** public repo `KofiWusu8/evm-layer` created.

**Agent division:**

1. Coordinator / architect: roadmap, chain parameters, branch integration,
   integration and releases.
2. Contracts agent: L1 portal/bridge contracts, Sepolia deployments,
   contract tests.
3. Node agent: execution client, sequencer, batcher, proposer, genesis
   and devnet.
4. Bridge and SDK agent: deposit/withdraw flows, relayer logic, TypeScript
   SDK.
5. Frontend agent: bridge UI, faucet/status dashboard, explorer links.
6. Test, security and DevOps agent: CI, invariant and end-to-end tests,
   monitoring, runbooks, release checks.

**Shipped:**

- Repository created with the initial project structure.
- Development roadmap with phase exit checks
  ([roadmap.md](roadmap.md)).
- CI skeleton: chain-config JSON validation and an obvious-secret scan,
  with contract/SDK test jobs to be wired in as that code lands
  (`.github/workflows/ci.yml`).
- Security policy: testnet-only, secret handling, disclosure route and
  the mainnet gate ([../SECURITY.md](../SECURITY.md)).

**Not done / not claimed:** nothing is deployed. No L1 contracts on
Sepolia, no sequencer running, no bridge, no public RPC. Those land in
the phases set out in the roadmap.

**Next step:** architecture decision record and chain parameters
(`config/chain.json`), then the local devnet.

## 2026-12-30: Architecture decision and chain parameters

**Shipped:**

- Architecture decision record
  ([decisions/0001-op-stack-on-sepolia.md](decisions/0001-op-stack-on-sepolia.md)):
  OP Stack optimistic rollup with the dispute-game design, settling to
  Ethereum Sepolia, with the from-scratch rollup and appchain alternatives
  recorded as rejected and the trust assumptions and mainnet gate stated.
- Chain parameters finalised in `config/chain.json`: L2 chain ID **233001**
  for the Sepolia testnet phase, 2-second blocks, ETH gas token. The ID was
  checked absent from the ethereum-lists/chains registry on 2026-12-29 and
  is not registered anywhere yet; it will be rechecked before genesis and
  registered once a public RPC endpoint exists.
- SDK updated to match: `EVM_LAYER_TESTNET_CHAIN_ID = 233001` exported from
  `sdk/src/index.ts`, and `validateConfig` now requires exactly that L2
  chain ID alongside the Sepolia-only L1 check. The portal address stays
  null until a real deployment exists.
- `scripts/validate-chain-config.mjs`: zero-dependency validator for the
  chain config invariants (Sepolia L1, L2 chain ID, block time, gas token,
  null-or-valid contract and role addresses, no secret-like fields) plus a
  cross-check that the SDK constants match the config, so the two cannot
  drift. `--self-test` proves mutated configs are rejected.
- `docs/architecture.md` updated with the chosen chain ID.

**Verified:** validator and its self-test pass (5/5), SDK syntax check
passes, and config validation rejects a wrong L1 or L2 chain ID. Nothing
is deployed: no L1 contracts on Sepolia, no genesis, no sequencer, no
public RPC, and the chain ID is not registered yet.

**Not done:** the validator is not wired into CI yet (the workflow still
checks JSON validity and scans for obvious secrets), and OP Stack component
versions are not pinned.

**Next step:** pin OP Stack component versions, wire the config validator
into CI, then bring up the local devnet from a single documented command.

## 2026-12-31: OP Stack versions pinned, withdrawal status types

**Shipped:**

- `config/versions.json`: the matched OP Stack Upgrade 22 (Lagoon) bundle
  pinned to exact versions, each with its upstream source: op-contracts
  v10.0.0, op-deployer v0.10.1, op-node v1.22.0, op-reth v2.12.0,
  op-batcher v1.19.1, op-proposer v1.18.0, op-challenger v1.13.0 and
  op-dispute-mon v1.7.0. The canonical Sepolia OPContractsManager for
  op-contracts v10.0.0 is recorded as upstream infrastructure, not as an
  EVM Layer deployment. Recorded launch decisions: permissioned
  SUPER_PERMISSIONED dispute games (game type 5) first, interop not
  enabled at genesis, and batcher data availability starting as auto
  (calldata acceptable first at low volume).
- `scripts/validate-chain-config.mjs` now also requires and validates
  `config/versions.json`: every component pinned with a source, and
  security floors enforced (op-node at least v1.21.0, op-reth at least
  v2.10.0, op-batcher at least v1.19.0, op-proposer at least v1.18.0), so
  a pin cannot silently drop below a safe release.
- `sdk/src/withdrawal-status.ts`: withdrawal lifecycle types mirroring the
  five standard OP Stack withdrawal statuses (`waiting-to-prove` through
  `finalized`), with stage metadata and pure helpers, exported from the
  SDK entry point. Types only: reading a withdrawal's actual status from
  chain state remains Phase 4 work, and status must come from chain
  state, never a hard-coded countdown.
- `node/README.md` and `sdk/README.md` brought up to date with the decided
  chain ID and the pinned versions.

**Verified:** config validator passes for both files, its self-test
passes 14/14 (including below-floor version pins being rejected), and the
SDK entry point loads with the new exports. Nothing is deployed: no L1
contracts on Sepolia, no genesis, no sequencer, no public RPC.

**Not done:** the validator is still not wired into CI (the workflow
checks JSON validity and scans for obvious secrets), and the local
devnet has not been brought up yet.

**Next step:** wire the config validator into CI, then bring up the local
devnet from a single documented command using the pinned bundle.

## 2027-01-01: Operator guardrails, withdrawal regression handling

**Shipped:**

- `config/ops.json`: deliberate operator choices recorded before any
  deployment, status "planned, not deployed". Batcher maximum channel
  duration 300 L1 blocks (about one hour, chosen for demonstrable
  testnet finality over posting cost, far inside the sequencing
  window), proposer interval 1,800 L2 blocks (about one hour at
  2-second blocks) with finalized-only proposals, op-node verifier and
  sequencer L1 confirmation depth 4 each, batcher sequencer throttling
  enabled at the upstream default thresholds, and a gas-market posture
  requiring elasticity above 1 and non-zero L1 fee scalars (exact
  scalar values are set and confirmed at genesis generation, not
  invented here). Alert thresholds are derived from those cadences:
  unsafe-head stall 60 seconds, safe-head lag 4,500 seconds, proposal
  gap 7,200 seconds.
- `scripts/validate-chain-config.mjs` now requires and validates
  `config/ops.json`, rejecting the known-bad defaults: disabled or
  over-long channel duration, proposal interval above the policy cap,
  zero L1 confirmation depth, disabled throttling, elasticity of 1,
  zero fee scalars, non-finalized proposals, and alert thresholds not
  derived from the chosen cadences.
- `sdk/src/withdrawal-status.ts`: `statusTransitionNote(previous,
  current)` pure helper. Withdrawal status is not monotonic: a proven
  withdrawal can return to `ready-to-prove` if its dispute game is
  invalidated or an upgrade changes which games are accepted. The
  helper classifies progress, completion, unchanged and regression,
  flags proof invalidation so the earlier proof stays visible in
  history, and gives the user-facing explanation (prove again on L1,
  challenge period restarts from the new proof, funds safe, L1 ETH
  needed for gas). No durations are stated; readiness and delays must
  be read from chain state.

**Verified:** config validator passes for chain, versions and ops
files; its self-test passes 30/30, including 15 new operator-config
mutations. SDK check passes, and all 25 withdrawal status pairs were
exercised against the transition helper. Nothing is deployed: no L1
contracts on Sepolia, no genesis, no sequencer, no public RPC.

**Not done:** the local devnet has not been brought up. The build
environment has no container runtime, so the devnet scaffold ships
next and its first green run must happen on a Docker-capable host
before the Phase 1 exit check is claimed. Sepolia deployment still
needs funded deployer, batcher and proposer keys and RPC credentials
set up securely outside the repository.

**Next step:** devnet scaffold (pinned images, single documented
command, throwaway local keys only), verified on a Docker-capable
host, then genesis generation.

## 2027-01-02: Local devnet scaffold, deposit status types

**Shipped:**

- Local devnet scaffold: `node/devnet/docker-compose.yml` (local Anvil L1,
  chain ID 31337, pinned Foundry image, plus op-deployer, op-reth, op-node,
  op-batcher and op-proposer at the exact tags in `config/versions.json`,
  localhost-only ports) and `scripts/devnet.sh` (`check|up|status|down`).
  The script refuses any non-local L1, asserts L1 chain ID 31337 before
  deploying and L2 chain ID 233001 before declaring success, generates
  throwaway keys and the Engine API JWT only inside the gitignored
  `.devnet/` directory, and polls the L2 block number until it advances.
  Devnet keys are never reused for Sepolia. `.gitignore` now covers
  `.devnet/`.
- `scripts/validate-chain-config.mjs` now also validates the devnet
  scaffold statically: compose and script present, every OP image tag
  exactly matching the pinned versions, no floating tags, local L1 image
  pinned, `.devnet/` gitignored, no hard-coded key assignments, and the
  non-local-L1 refusal guard present.
- `sdk/src/deposit-status.ts`: deposit lifecycle types and pure helpers
  (L1 pending, deriving, L2 included, failed-replayable via the
  messenger/bridge path, failed-final via portal-direct with the
  address-aliasing warning), transition classification including L1
  replacement/reorg regression, a minimum-gas-limit buffer helper with a
  20 percent floor, and a total L1 cost quote helper. Types and pure
  helpers only; reading a deposit's actual status from chain state is
  Phase 4 work.
- Correction in `config/versions.json` and `node/README.md`: op-dispute-mon
  and op-challenger are required from launch even on the permissioned
  type 5 setup (invalid-claim detection and AnchorStateRegistry updates),
  not deferred until permissionless games.

**Verified:** config validator passes for chain, versions, ops and the
devnet scaffold; its self-test passes 40/40. `devnet.sh check` passes pin
validation and fails only on the missing Docker runtime in the build
environment. SDK syntax checks pass and all 25 deposit state pairs were
exercised against the transition helper. Nothing is deployed: no L1
contracts on Sepolia, no sequencer, no public RPC.

**Not done:** the devnet has not been run end to end. The build
environment has no container runtime, so the first `devnet.sh up` must
happen on a Docker-capable host; pinned-version details marked UNVERIFIED
in the scaffold (image tags resolving at first pull, op-deployer bootstrap
flags, op-node derivation without an L1 beacon endpoint on a calldata-only
local L1) are gated behind an explicit acknowledgement and per-step output
checks. The Phase 1 exit check is not claimed until that green run is
recorded here. Sepolia deployment still needs funded deployer, batcher and
proposer keys and RPC credentials set up securely outside the repository.

**Next step:** first devnet bring-up on a Docker-capable host (or a
manually triggered CI smoke job), then a fault-proofs section in
`config/ops.json` recording type 5 parameters and the dispute-mon and
challenger launch services with validator rules.
