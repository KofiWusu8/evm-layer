# Daily Build Log

One entry per day of the 30-day build. Each entry records what actually
shipped and how it was verified. Nothing is listed as deployed or live
until it has been checked on the network it claims to run on.

## Day 1 — 2026-12-29

**Stack chosen:** OP Stack optimistic rollup, settling to Ethereum Sepolia.
Testnet only for month one; no mainnet and no real funds without a security
review and a separate, explicit decision.

**Repository:** public repo `KofiWusu8/evm-layer` created for the build.
The owner's GitHub profile was set up the same day as a Senior Blockchain
Engineer profile, presenting this 30-day public build.

**Agent division:**

1. Coordinator / architect: roadmap, chain parameters, branch integration,
   daily merge and push, daily report.
2. Contracts agent: L1 portal/bridge contracts, Sepolia deployments,
   contract tests.
3. Node agent: execution client, sequencer, batcher, proposer, genesis
   and devnet.
4. Bridge and SDK agent: deposit/withdraw flows, relayer logic, TypeScript
   SDK.
5. Frontend agent: bridge UI, faucet/status dashboard, explorer links.
6. Test, security and DevOps agent: CI, invariant and end-to-end tests,
   monitoring, runbooks, release checks.

**Shipped today:**

- Repository created with the initial project structure.
- 30-day roadmap with phase exit checks and the daily push rule
  ([roadmap-30-days.md](roadmap-30-days.md)).
- CI skeleton: chain-config JSON validation and an obvious-secret scan,
  with contract/SDK test jobs to be wired in as that code lands
  (`.github/workflows/ci.yml`).
- Security policy: testnet-only, secret handling, disclosure route and
  the mainnet gate ([../SECURITY.md](../SECURITY.md)).

**Not done / not claimed:** nothing is deployed. No L1 contracts on
Sepolia, no sequencer running, no bridge, no public RPC. Those land in
the phases set out in the roadmap.

**Next step:** Day 2 — architecture decision record and chain parameters
(`config/chain.json`), then the local devnet.
