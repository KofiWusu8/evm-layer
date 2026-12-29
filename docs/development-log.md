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
