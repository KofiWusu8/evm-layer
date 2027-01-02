#!/usr/bin/env bash
# EVM Layer local devnet driver.
#
# Brings up a throwaway OP Stack devnet (L2 chain ID 233001) against a
# local Anvil L1 (chain ID 31337) using node/devnet/docker-compose.yml.
# This is development scaffolding for the EVM Layer product. It never
# talks to Sepolia or mainnet, never uses real funds, and every key it
# generates is a throwaway local key stored only under .devnet/ at the
# repository root, which must be gitignored. Devnet keys must never be
# reused for Sepolia roles.
#
# Status: authored 2027-01-02 and NOT yet verified end to end; the
# environment it was authored in has no Docker. Several steps could
# not be verified against primary sources for the exact pinned
# component versions (see UNVERIFIED markers in this file and in
# node/devnet/docker-compose.yml). `up` therefore fails fast, before
# starting anything, unless the operator sets
# EVM_LAYER_DEVNET_ACK_UNVERIFIED=1 to run the first-verification
# attempt. Each unverified step then validates its own output and the
# script stops with a clear message at the first failure instead of
# half-starting silently. A green run must be recorded in
# docs/development-log.md before the devnet is claimed to work.
#
# Usage:
#   ./scripts/devnet.sh check    pins, Docker, gitignore, RPC refusal
#   ./scripts/devnet.sh up       deploy to local L1, start L2, prove
#                                L2 blocks advance
#   ./scripts/devnet.sh status   containers and RPC block heights
#   ./scripts/devnet.sh down     stop everything, delete .devnet/

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT/node/devnet/docker-compose.yml"
VERSIONS_FILE="$ROOT/config/versions.json"
STATE_DIR="$ROOT/.devnet"
L1_CHAIN_ID=31337
L2_CHAIN_ID=233001
L1_RPC_HOST="http://127.0.0.1:18545"
L2_RPC_HOST="http://127.0.0.1:18546"
L1_RPC_INTERNAL="http://l1:8545"

say() { printf '%s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------------
# Guards
# ---------------------------------------------------------------------

# This script only ever uses its own local L1. If the environment
# tries to point it anywhere else, refuse before doing anything.
refuse_external_rpc() {
  local var value
  for var in DEVNET_L1_RPC_URL L1_RPC_URL OP_NODE_L1_ETH_RPC; do
    value="${!var:-}"
    if [ -n "$value" ] && [ "$value" != "$L1_RPC_HOST" ] && [ "$value" != "$L1_RPC_INTERNAL" ]; then
      die "$var is set to a non-local endpoint. This devnet is local-L1 only (chain ID $L1_CHAIN_ID) and refuses Sepolia, mainnet and any other external RPC. Unset $var and retry."
    fi
  done
}

require_python3() {
  command -v python3 >/dev/null 2>&1 || die "python3 is required (pin checks, address derivation, JSON handling) but was not found on PATH."
}

# Prints the Docker problem, or nothing when Docker + Compose v2 work.
docker_problem() {
  if ! command -v docker >/dev/null 2>&1; then
    printf 'docker command not found on PATH'
    return
  fi
  if ! docker compose version >/dev/null 2>&1; then
    printf 'docker is present but the Compose v2 plugin (docker compose) is not available'
    return
  fi
  if ! docker info >/dev/null 2>&1; then
    printf 'docker is present but the daemon is not reachable (is Docker running?)'
    return
  fi
}

require_docker() {
  local problem
  problem="$(docker_problem)"
  if [ -n "$problem" ]; then
    die "Docker is required for the devnet but unavailable: $problem. Install/start Docker with Compose v2 on this machine, or run the devnet on a Docker-capable host. Nothing was started."
  fi
}

compose() {
  docker compose -f "$COMPOSE_FILE" "$@"
}

# ---------------------------------------------------------------------
# Pin validation: compose image tags must match config/versions.json,
# with no floating tags. Runs with or without Docker.
# ---------------------------------------------------------------------

check_pins() {
  require_python3
  python3 - "$VERSIONS_FILE" "$COMPOSE_FILE" <<'PYEOF'
import json, re, sys

versions_path, compose_path = sys.argv[1], sys.argv[2]
with open(versions_path) as f:
    components = json.load(f)["components"]
with open(compose_path) as f:
    compose = f.read()

expected = {
    "op-node": components["opNode"]["version"],
    "op-reth": components["opReth"]["version"],
    "op-batcher": components["opBatcher"]["version"],
    "op-proposer": components["opProposer"]["version"],
    "op-deployer": components["opDeployer"]["version"],
}
floating = ":lat" + "est"
failures = []
for name, version in sorted(expected.items()):
    image = "us-docker.pkg.dev/oplabs-tools-artifacts/images/%s:%s" % (name, version)
    if image in compose:
        print("pin OK: %s" % image)
    else:
        failures.append("%s: compose does not contain pinned image %s" % (name, image))
if floating in compose:
    failures.append("compose contains a floating image tag (%s); pin every image" % floating)
else:
    print("pin OK: no floating image tags in compose")
# The local L1 image is not in versions.json; it must still be pinned
# to an exact version tag.
l1 = re.search(r"image:\s*(ghcr\.io/foundry-rs/foundry:\S+)", compose)
if l1 and re.fullmatch(r"ghcr\.io/foundry-rs/foundry:v\d+\.\d+\.\d+", l1.group(1)):
    print("pin OK: local L1 image %s" % l1.group(1))
else:
    failures.append("local L1 image is missing or not pinned to an exact version tag")
for failure in failures:
    print("pin FAIL: %s" % failure)
sys.exit(1 if failures else 0)
PYEOF
}

check_gitignore() {
  if [ -f "$ROOT/.gitignore" ] && grep -Eq '^\.devnet/?$' "$ROOT/.gitignore"; then
    say "gitignore OK: .devnet/ is ignored"
  else
    warn ".devnet/ is NOT in .gitignore. Throwaway keys, JWT and chain state will be generated there; add '.devnet/' to .gitignore before running 'up' and never commit that directory."
  fi
}

cmd_check() {
  refuse_external_rpc
  say "EVM Layer devnet check (local L1 chain ID $L1_CHAIN_ID, L2 chain ID $L2_CHAIN_ID)"
  local pins_rc=0
  check_pins || pins_rc=$?
  check_gitignore
  local problem
  problem="$(docker_problem)"
  if [ -n "$problem" ]; then
    say "docker FAIL: $problem"
    if [ "$pins_rc" -ne 0 ]; then
      die "pin validation failed (above) and Docker is unavailable. Fix the pins first."
    fi
    die "pin validation passed, but Docker is unavailable: $problem. Install/start Docker with Compose v2 to run the devnet; 'check' itself needs no Docker."
  fi
  say "docker OK: $(docker --version 2>/dev/null)"
  say "compose OK: $(docker compose version 2>/dev/null)"
  if [ "$pins_rc" -ne 0 ]; then
    die "pin validation failed (above). Align node/devnet/docker-compose.yml with config/versions.json."
  fi
  say "check passed. Note: 'up' still contains UNVERIFIED steps (see header) and needs EVM_LAYER_DEVNET_ACK_UNVERIFIED=1 for the first-verification run."
}

# ---------------------------------------------------------------------
# Small helpers (python3: keccak address derivation, JSON-RPC, JSON)
# ---------------------------------------------------------------------

# Derive an Ethereum address from a hex private key without external
# tools. Keccak-256 is implemented directly because hashlib.sha3_256
# is NIST SHA-3, which differs in padding.
derive_address() {
  python3 - "$1" <<'PYEOF'
import sys

RC = [0x0000000000000001,0x0000000000008082,0x800000000000808a,0x8000000080008000,
      0x000000000000808b,0x0000000080000001,0x8000000080008081,0x8000000000008009,
      0x000000000000008a,0x0000000000000088,0x0000000080008009,0x000000008000000a,
      0x000000008000808b,0x800000000000008b,0x8000000000008089,0x8000000000008003,
      0x8000000000008002,0x8000000000000080,0x000000000000800a,0x800000008000000a,
      0x8000000080008081,0x8000000000008080,0x0000000080000001,0x8000000080008008]
RHO = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14]
MASK = (1 << 64) - 1

def rol(v, n):
    return ((v << n) | (v >> (64 - n))) & MASK if n else v

def keccak256(data):
    rate = 136
    padded = bytearray(data)
    padded.append(0x01)
    while len(padded) % rate != rate - 1:
        padded.append(0)
    padded.append(0x80)
    state = [0] * 25
    for off in range(0, len(padded), rate):
        block = padded[off:off + rate]
        for i in range(rate // 8):
            state[i] ^= int.from_bytes(block[i*8:i*8+8], "little")
        for rnd in range(24):
            c = [state[x] ^ state[x+5] ^ state[x+10] ^ state[x+15] ^ state[x+20] for x in range(5)]
            d = [c[(x-1) % 5] ^ rol(c[(x+1) % 5], 1) for x in range(5)]
            for x in range(5):
                for y in range(5):
                    state[x+5*y] ^= d[x]
            b = [0] * 25
            for x in range(5):
                for y in range(5):
                    b[y + 5*((2*x + 3*y) % 5)] = rol(state[x+5*y], RHO[x+5*y])
            for x in range(5):
                for y in range(5):
                    state[x+5*y] = b[x+5*y] ^ ((~b[(x+1) % 5 + 5*y]) & b[(x+2) % 5 + 5*y])
            state[0] ^= RC[rnd]
            state = [s & MASK for s in state]
    out = b"".join(state[i].to_bytes(8, "little") for i in range(4))
    return out[:32]

# secp256k1 public key
p = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f
n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141
gx = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798
gy = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8
priv = int(sys.argv[1], 16)
if not 1 <= priv < n:
    sys.exit("private key out of range")
def add(a, b):
    if a is None: return b
    if b is None: return a
    x1, y1 = a; x2, y2 = b
    if x1 == x2 and (y1 + y2) % p == 0: return None
    if a == b:
        m = (3 * x1 * x1) * pow(2 * y1, p - 2, p) % p
    else:
        m = (y2 - y1) * pow((x2 - x1) % p, p - 2, p) % p
    x3 = (m * m - x1 - x2) % p
    return x3, (m * (x1 - x3) - y1) % p
result, point, k = None, (gx, gy), priv
while k:
    if k & 1: result = add(result, point)
    point = add(point, point)
    k >>= 1
pub = result[0].to_bytes(32, "big") + result[1].to_bytes(32, "big")
print("0x" + keccak256(pub)[-20:].hex())
PYEOF
}

# rpc <url> <method> [json-params] -> prints result JSON, fails on error
rpc() {
  python3 - "$1" "$2" "${3:-[]}" <<'PYEOF'
import json, sys, urllib.request
url, method, params = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
with urllib.request.urlopen(req, timeout=10) as resp:
    payload = json.load(resp)
if "error" in payload:
    sys.exit("RPC %s error: %s" % (method, payload["error"]))
print(json.dumps(payload.get("result")))
PYEOF
}

rpc_hex_int() {
  local result
  result="$(rpc "$1" "$2" "${3:-[]}")" || return 1
  python3 -c 'import json,sys; print(int(json.loads(sys.argv[1]), 16))' "$result"
}

wait_for_rpc() {
  local url="$1" label="$2" tries="${3:-60}" i
  for i in $(seq 1 "$tries"); do
    if rpc "$url" eth_chainId >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  die "$label RPC at $url did not answer after $((tries * 2))s. Check 'docker compose -f node/devnet/docker-compose.yml logs' and run './scripts/devnet.sh down' to clean up."
}

# Recursive JSON key search: json_find <file> <key1,key2,...>
json_find() {
  python3 - "$1" "$2" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as f:
    data = json.load(f)
wanted = [k.lower() for k in sys.argv[2].split(",")]
found = []
def walk(node):
    if isinstance(node, dict):
        for key, value in node.items():
            if key.lower() in wanted and isinstance(value, str) and value.startswith("0x") and len(value) == 42:
                found.append(value)
            walk(value)
    elif isinstance(node, list):
        for item in node:
            walk(item)
walk(data)
if found:
    print(found[0])
PYEOF
}

# ---------------------------------------------------------------------
# up
# ---------------------------------------------------------------------

generate_state() {
  mkdir -p "$STATE_DIR/deployer"
  chmod 700 "$STATE_DIR"
  local role key address
  for role in deployer sequencer batcher proposer challenger admin; do
    if [ ! -f "$STATE_DIR/$role.key" ]; then
      command -v openssl >/dev/null 2>&1 || die "openssl is required to generate throwaway devnet keys but was not found."
      key="$(openssl rand -hex 32)"
      [ -n "$key" ] && [ "$key" != "0000000000000000000000000000000000000000000000000000000000000000" ] \
        || die "failed to generate a throwaway key for role $role"
      (umask 077; printf '%s\n' "$key" > "$STATE_DIR/$role.key")
      address="$(derive_address "$key")" || die "address derivation failed for role $role"
      printf '%s\n' "$address" > "$STATE_DIR/$role.address"
      say "generated throwaway $role key (address $address, key only in .devnet/)"
    fi
  done
  if [ ! -f "$STATE_DIR/jwt.txt" ]; then
    (umask 077; openssl rand -hex 32 > "$STATE_DIR/jwt.txt")
    say "generated Engine API JWT secret in .devnet/jwt.txt"
  fi
}

role_key() { cat "$STATE_DIR/$1.key"; }
role_address() { cat "$STATE_DIR/$1.address"; }

fund_roles() {
  local role address balance
  for role in deployer sequencer batcher proposer challenger admin; do
    address="$(role_address "$role")"
    # anvil_setBalance is Anvil's documented balance-manipulation RPC
    # (getfoundry.sh Anvil custom methods, checked 2027-01-02).
    rpc "$L1_RPC_HOST" anvil_setBalance "[\"$address\", \"0x56bc75e2d63100000\"]" >/dev/null \
      || die "anvil_setBalance failed for $role ($address); cannot fund throwaway roles on the local L1."
    balance="$(rpc_hex_int "$L1_RPC_HOST" eth_getBalance "[\"$address\", \"latest\"]")" \
      || die "could not read back $role balance on the local L1."
    [ "$balance" -gt 0 ] || die "$role balance is still zero after anvil_setBalance; refusing to continue."
  done
  say "funded throwaway role addresses on the local L1 (100 ETH each, local only)"
}

deployer_run() {
  compose --profile tools run --rm op-deployer "$@"
}

deploy_contracts() {
  # UNVERIFIED step: bootstrap flag names for op-deployer v0.10.1.
  # The custom-deployments guide (docs.optimism.io, updated
  # 2026-12-01) requires bootstrapping shared contracts and
  # implementations onto a custom L1 before apply, with
  # --deploy-mock-sp1-verifier on a development L1 (the mock accepts
  # every proof; development only, refused on Sepolia). Exact
  # bootstrap flags below follow the older OP Deployer book and must
  # be confirmed against `op-deployer bootstrap --help` in the pinned
  # image at first run. The guide also says the superchain proxy
  # admin owner must be a smart contract for future upgrades; this
  # devnet passes a throwaway EOA, which may be rejected.
  say "bootstrapping shared contracts onto the local L1 (UNVERIFIED flags, see script comments)..."
  deployer_run bootstrap superchain \
    --l1-rpc-url="$L1_RPC_INTERNAL" \
    --private-key="$(role_key deployer)" \
    --outfile="/devnet/deployer/bootstrap-superchain.json" \
    --superchain-proxy-admin-owner="$(role_address admin)" \
    --protocol-versions-owner="$(role_address admin)" \
    --guardian="$(role_address admin)" \
    || die "UNVERIFIED step failed: op-deployer bootstrap superchain. Confirm flags with 'op-deployer bootstrap superchain --help' in the pinned v0.10.1 image, fix this script, record the finding, then './scripts/devnet.sh down' and retry. The local L1 is still running."

  local superchain_config protocol_versions superchain_admin
  superchain_config="$(json_find "$STATE_DIR/deployer/bootstrap-superchain.json" "superchainConfigProxy,superchainConfigProxyAddress,superchainConfig")"
  protocol_versions="$(json_find "$STATE_DIR/deployer/bootstrap-superchain.json" "protocolVersionsProxy,protocolVersionsProxyAddress,protocolVersions")"
  superchain_admin="$(json_find "$STATE_DIR/deployer/bootstrap-superchain.json" "superchainProxyAdmin,superchainProxyAdminAddress")"
  if [ -z "$superchain_config" ] || [ -z "$protocol_versions" ] || [ -z "$superchain_admin" ]; then
    die "UNVERIFIED step failed: could not find superchain config / protocol versions / proxy admin addresses in .devnet/deployer/bootstrap-superchain.json. Inspect that file, fix the key names in this script, record the finding, then down and retry."
  fi

  say "bootstrapping implementations (with mock SP1 verifier, local only)..."
  deployer_run bootstrap implementations \
    --l1-rpc-url="$L1_RPC_INTERNAL" \
    --private-key="$(role_key deployer)" \
    --outfile="/devnet/deployer/bootstrap-implementations.json" \
    --protocol-versions-proxy="$protocol_versions" \
    --superchain-config-proxy="$superchain_config" \
    --superchain-proxy-admin="$superchain_admin" \
    --challenger="$(role_address challenger)" \
    --upgrade-controller="$(role_address admin)" \
    --deploy-mock-sp1-verifier \
    || die "UNVERIFIED step failed: op-deployer bootstrap implementations. Confirm flags (including --deploy-mock-sp1-verifier) with 'op-deployer bootstrap implementations --help' in the pinned image, fix this script, record the finding, then down and retry."

  local opcm
  opcm="$(json_find "$STATE_DIR/deployer/bootstrap-implementations.json" "opcmAddress,opcm,opContractsManager,opContractsManagerAddress")"
  [ -n "$opcm" ] || die "UNVERIFIED step failed: no OPCM address found in .devnet/deployer/bootstrap-implementations.json. Inspect that file and fix the key names in this script."
  printf '%s\n' "$opcm" > "$STATE_DIR/deployer/opcm.address"
  say "local OPCM deployed at $opcm (throwaway local L1 only, not a Sepolia address)"

  # Intent init: --l1-chain-id/--l2-chain-ids/--intent-type are
  # documented in the op-deployer tutorial; the workdir flag name is
  # UNVERIFIED for v0.10.1 (older docs use --outdir).
  say "initialising deployment intent for L2 chain ID $L2_CHAIN_ID..."
  deployer_run init \
    --l1-chain-id "$L1_CHAIN_ID" \
    --l2-chain-ids "$L2_CHAIN_ID" \
    --workdir /devnet/deployer \
    --intent-type standard-overrides \
    || die "UNVERIFIED step failed: op-deployer init. Confirm flags with 'op-deployer init --help' in the pinned image (workdir vs outdir), fix this script, record the finding, then down and retry."
  [ -f "$STATE_DIR/deployer/intent.toml" ] \
    || die "op-deployer init reported success but .devnet/deployer/intent.toml does not exist; refusing to continue."

  # Patch the intent with throwaway role addresses and the local
  # OPCM. Field names follow the tutorial's intent description
  # (l1ChainID, fundDevAccounts, useInterop, opcmAddress, chain
  # roles, fee vault recipients); exact v0.10.1 field names are
  # UNVERIFIED, so the patcher reports every replacement and fails
  # if the OPCM field is absent.
  python3 - "$STATE_DIR/deployer/intent.toml" "$opcm" \
    "$(role_address admin)" "$(role_address sequencer)" \
    "$(role_address batcher)" "$(role_address proposer)" \
    "$(role_address challenger)" <<'PYEOF' \
    || die "UNVERIFIED step failed: patching intent.toml. Inspect .devnet/deployer/intent.toml against the tutorial field names, fix this script, record the finding, then down and retry."
import re, sys
path, opcm, admin, sequencer, batcher, proposer, challenger = sys.argv[1:8]
text = open(path).read()
roles = {
    "l1ProxyAdminOwner": admin, "l2ProxyAdminOwner": admin,
    "systemConfigOwner": admin, "unsafeBlockSigner": sequencer,
    "batcher": batcher, "proposer": proposer, "challenger": challenger,
    "guardian": admin, "superchainProxyAdminOwner": admin,
    "protocolVersionsOwner": admin, "chainFeesRecipient": admin,
}
def set_value(text, key, value):
    pattern = re.compile(r"^(\s*%s\s*=\s*).*$" % re.escape(key), re.M)
    new, count = pattern.subn(r"\g<1>%s" % value, text)
    print("intent: %s set (%d replacement(s))" % (key, count))
    return new, count
text, opcm_count = set_value(text, "opcmAddress", '"%s"' % opcm)
if opcm_count == 0:
    sys.exit("intent.toml has no opcmAddress field to set")
text, _ = set_value(text, "fundDevAccounts", "true")
text, _ = set_value(text, "useInterop", "false")
text, _ = set_value(text, "useRevenueShare", "false")
for key, address in roles.items():
    text, _ = set_value(text, key, '"%s"' % address)
# Any fee vault recipient still at the zero address fails deployment
# per the tutorial; point them all at the throwaway admin.
text, count = re.subn(r"^(\s*\w*FeeVaultRecipient\s*=\s*).*$",
                      r'\g<1>"%s"' % admin, text, flags=re.M)
print("intent: fee vault recipients set (%d replacement(s))" % count)
open(path, "w").write(text)
PYEOF

  # Apply: --l1-rpc-url, --private-key and --deploy-mock-sp1-verifier
  # are documented for apply (docs.optimism.io apply page, updated
  # 2026-11-10): a live L1 without a release SP1 verifier, such as a
  # local devnet, needs the mock. UNVERIFIED: whether apply also
  # needs the mock address in the intent
  # (globalDeployOverrides.sp1Verifier), whether contract
  # verification must be disabled for a local L1, and the workdir
  # flag name.
  say "applying intent: deploying OP Stack contracts to the local L1..."
  deployer_run apply \
    --workdir /devnet/deployer \
    --l1-rpc-url "$L1_RPC_INTERNAL" \
    --private-key "$(role_key deployer)" \
    --deploy-mock-sp1-verifier \
    || die "UNVERIFIED step failed: op-deployer apply. Check the output above (mock SP1 verifier handling, verification, workdir flag), fix this script, record the finding, then down and retry."
  [ -f "$STATE_DIR/deployer/state.json" ] \
    || die "op-deployer apply reported success but .devnet/deployer/state.json does not exist; refusing to continue."

  # Inspect: genesis and rollup config generation after apply is
  # documented; exact argument order is UNVERIFIED for v0.10.1.
  say "generating L2 genesis and rollup config..."
  deployer_run inspect genesis --workdir /devnet/deployer "$L2_CHAIN_ID" > "$STATE_DIR/genesis.json" \
    || die "UNVERIFIED step failed: op-deployer inspect genesis. Confirm usage with 'op-deployer inspect --help' in the pinned image."
  deployer_run inspect rollup --workdir /devnet/deployer "$L2_CHAIN_ID" > "$STATE_DIR/rollup.json" \
    || die "UNVERIFIED step failed: op-deployer inspect rollup. Confirm usage with 'op-deployer inspect --help' in the pinned image."
  python3 -c 'import json,sys; [json.load(open(p)) for p in sys.argv[1:]]' \
    "$STATE_DIR/genesis.json" "$STATE_DIR/rollup.json" \
    || die "inspect output is not valid JSON (extra log output on stdout?); refusing to start the L2 from it."
  say "genesis and rollup config written to .devnet/"
}

cmd_up() {
  refuse_external_rpc
  require_python3
  check_pins >/dev/null || die "pin validation failed; run './scripts/devnet.sh check' for details. Nothing was started."
  require_docker
  check_gitignore

  if [ "${EVM_LAYER_DEVNET_ACK_UNVERIFIED:-}" != "1" ]; then
    die "refusing to half-start: this scaffold has UNVERIFIED steps that have never run (exact pinned image tags at first pull, op-deployer bootstrap/init/apply/inspect flags for v0.10.1, intent.toml field names, op-node derivation with no Beacon API on a calldata-only local L1, batcher/proposer env names for the pinned versions). Read the UNVERIFIED markers in scripts/devnet.sh and node/devnet/docker-compose.yml, then re-run with EVM_LAYER_DEVNET_ACK_UNVERIFIED=1 for the first-verification attempt. Nothing was started."
  fi

  if [ -f "$STATE_DIR/genesis.json" ] && rpc "$L2_RPC_HOST" eth_chainId >/dev/null 2>&1; then
    say "devnet already running; verifying L2 blocks advance..."
    prove_l2_advances
    return 0
  fi
  if [ -e "$STATE_DIR" ] && [ -n "$(ls -A "$STATE_DIR" 2>/dev/null)" ] && [ ! -f "$STATE_DIR/genesis.json" ]; then
    die "partial devnet state exists in .devnet/ from an earlier attempt and the local L1 is in-memory, so it cannot be resumed safely. Run './scripts/devnet.sh down' to delete it, then retry."
  fi

  generate_state

  say "starting local L1 (Anvil, chain ID $L1_CHAIN_ID)..."
  compose up -d l1 || die "failed to start the local L1 container. If the image pull failed, record the exact error; do not substitute a floating tag."
  wait_for_rpc "$L1_RPC_HOST" "local L1"
  local l1_chain_id
  l1_chain_id="$(rpc_hex_int "$L1_RPC_HOST" eth_chainId)" || die "could not read L1 chain ID."
  if [ "$l1_chain_id" != "$L1_CHAIN_ID" ]; then
    die "L1 chain ID is $l1_chain_id, not $L1_CHAIN_ID. Refusing to deploy: this scaffold only runs against its own local L1, never Sepolia or mainnet. Run './scripts/devnet.sh down'."
  fi
  say "local L1 answering on $L1_RPC_HOST with chain ID $l1_chain_id"

  fund_roles
  deploy_contracts

  export DEVNET_SEQUENCER_KEY="$(role_key sequencer)"
  say "starting op-reth and op-node (sequencer)..."
  compose --profile l2 up -d op-reth op-node \
    || die "failed to start op-reth/op-node. Check logs; beacon handling and flag names for the pinned versions are UNVERIFIED (see compose comments)."
  wait_for_rpc "$L2_RPC_HOST" "L2" 90
  local l2_chain_id
  l2_chain_id="$(rpc_hex_int "$L2_RPC_HOST" eth_chainId)" || die "could not read L2 chain ID."
  [ "$l2_chain_id" = "$L2_CHAIN_ID" ] \
    || die "L2 chain ID is $l2_chain_id, not $L2_CHAIN_ID. Refusing to call this a success; check the generated genesis."
  prove_l2_advances

  # Batcher and proposer need addresses from the generated config and
  # deployment state. If extraction fails, say so plainly instead of
  # starting them with guessed addresses.
  local batch_inbox game_factory
  batch_inbox="$(json_find "$STATE_DIR/rollup.json" "batch_inbox_address,batchInboxAddress,batchInbox")"
  game_factory="$(json_find "$STATE_DIR/deployer/state.json" "disputeGameFactoryProxyAddress,disputeGameFactoryAddress,disputeGameFactoryProxy,disputeGameFactory")"
  if [ -n "$batch_inbox" ] && [ -n "$game_factory" ]; then
    export DEVNET_BATCHER_KEY="$(role_key batcher)"
    export DEVNET_PROPOSER_KEY="$(role_key proposer)"
    export DEVNET_BATCH_INBOX_ADDR="$batch_inbox"
    export DEVNET_GAME_FACTORY_ADDR="$game_factory"
    say "starting op-batcher (calldata, batch inbox $batch_inbox) and op-proposer (game type 5, factory $game_factory)..."
    compose --profile full up -d op-batcher op-proposer \
      || warn "batcher/proposer failed to start; L2 blocks are advancing but the L1 data path is not proven. Check logs (env names UNVERIFIED for pinned versions)."
  else
    warn "could not extract batch inbox (rollup.json) and/or DisputeGameFactory (state.json) addresses, so op-batcher and op-proposer were NOT started. L2 blocks advance, but batches and dispute games are unproven. Inspect .devnet/rollup.json and .devnet/deployer/state.json and fix the key names in this script."
  fi

  say "devnet up: L1 $L1_RPC_HOST (chain ID $L1_CHAIN_ID), L2 $L2_RPC_HOST (chain ID $L2_CHAIN_ID), op-node RPC http://127.0.0.1:18547"
  say "throwaway keys and state are only in .devnet/; './scripts/devnet.sh down' stops everything and deletes them."
  say "record this run (what worked, what failed) in docs/development-log.md before claiming the devnet verified."
}

prove_l2_advances() {
  local first current i
  first="$(rpc_hex_int "$L2_RPC_HOST" eth_blockNumber)" \
    || die "could not read L2 block number from $L2_RPC_HOST."
  say "L2 block number: $first; waiting for it to advance..."
  for i in $(seq 1 45); do
    sleep 2
    current="$(rpc_hex_int "$L2_RPC_HOST" eth_blockNumber 2>/dev/null || printf '%s' "$first")"
    if [ "$current" -ge $((first + 2)) ]; then
      say "L2 blocks advancing: $first -> $current"
      return 0
    fi
  done
  die "L2 block number did not advance past $first within 90s (last seen: ${current:-unknown}). Check op-node/op-reth logs; do not claim the devnet works."
}

cmd_status() {
  refuse_external_rpc
  require_docker
  compose --profile l2 --profile full ps || true
  local label url
  for label in "L1 $L1_RPC_HOST" "L2 $L2_RPC_HOST"; do
    url="${label#* }"
    if rpc "$url" eth_chainId >/dev/null 2>&1; then
      say "$label chain ID $(rpc_hex_int "$url" eth_chainId), block $(rpc_hex_int "$url" eth_blockNumber)"
    else
      say "$label not answering"
    fi
  done
  if [ -d "$STATE_DIR" ]; then
    say "state: .devnet/ present (throwaway keys inside; never commit)"
  else
    say "state: .devnet/ absent"
  fi
}

cmd_down() {
  require_docker
  compose --profile l2 --profile full --profile tools down -v --remove-orphans \
    || die "docker compose down failed; containers may still be running. State in .devnet/ was left untouched."
  case "$STATE_DIR" in
    "$ROOT"/.devnet) rm -rf "$STATE_DIR" ;;
    *) die "refusing to delete unexpected state path: $STATE_DIR" ;;
  esac
  say "devnet stopped and .devnet/ deleted (throwaway keys gone with it)."
}

main() {
  case "${1:-}" in
    check) cmd_check ;;
    up) cmd_up ;;
    status) cmd_status ;;
    down) cmd_down ;;
    *) say "usage: $0 {check|up|status|down}" >&2; exit 2 ;;
  esac
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
