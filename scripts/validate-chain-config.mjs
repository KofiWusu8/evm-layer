#!/usr/bin/env node
/**
 * Validate config/chain.json, config/versions.json, config/ops.json and
 * the local devnet scaffold invariants for the EVM Layer testnet.
 *
 * Zero dependencies. Usage:
 *   node scripts/validate-chain-config.mjs              Validate the repo config.
 *   node scripts/validate-chain-config.mjs --self-test  Also verify that
 *     mutated in-memory copies (wrong L1, wrong L2, bad address, secret-like
 *     field, component version below its security floor, missing component,
 *     malformed version string, the known-bad operator defaults below, and
 *     the devnet scaffold mutations below) are rejected while the real
 *     config passes. Writes no files.
 *
 * Exits non-zero and prints every problem found when validation fails.
 *
 * The L1 is Ethereum Sepolia (11155111) and the L2 chain ID is 233001 in
 * this testnet phase. The SDK constants are cross-checked so config and SDK
 * cannot drift apart. Secrets never belong in the repository, so any
 * secret-like key with a non-empty string value is an error.
 *
 * config/versions.json pins every OP Stack component to an exact released
 * version with a source link, so upgrades are deliberate and reviewable.
 * Some components also have security floors: a pin below the floor is an
 * error even if it is a real release, because the floor is the oldest
 * version known to carry a required protocol or security fix.
 *
 * config/ops.json records deliberate operator choices (batcher channel
 * duration, proposal interval, L1 confirmation depth, sequencer throttling,
 * gas-market posture, alert thresholds) so values that can silently default
 * to dangerous settings are reviewed before deployment. The known-bad
 * defaults are rejected here: a disabled (0) or over-policy channel
 * duration, a proposal interval above the policy cap, deriving from the L1
 * head (0 confirmations), throttling switched off, elasticity that can
 * never raise the base fee, zero L1 fee scalars that hide DA prices, and
 * proposing non-finalized state. Alert thresholds must stay derived from
 * the configured cadences, not drift into copied numbers.
 *
 * The local devnet scaffold (node/devnet/docker-compose.yml driven by
 * scripts/devnet.sh) is checked textually, without Docker: both files must
 * exist, every OP component image tag in compose must exactly match its
 * config/versions.json pin (opNode, opReth, opBatcher, opProposer and
 * opDeployer), no image may use a floating tag (the "latest" tag or no
 * tag at all), the local L1 image must be pinned to an exact version tag,
 * .gitignore must ignore the generated .devnet/ state directory, neither
 * compose nor devnet.sh may contain a hard-coded 64-hex private key
 * assigned to a key-like name, and devnet.sh must still contain its
 * non-local-L1 refusal guard. The secret rule keys on the assigned name,
 * so public constants assigned to non-key names (for example the
 * secp256k1 curve parameters in devnet.sh) are not flagged. These are
 * static text checks: they prove the pins, ignore rule and guard are
 * present as written, not that the devnet runs.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SEPOLIA_CHAIN_ID = 11155111;
const EVM_LAYER_TESTNET_CHAIN_ID = 233001;
const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const SECRET_KEY_PATTERN = /private|mnemonic|seed|secret|api[_-]?key/i;

const VERSION_PATTERN = /^v(\d+)\.(\d+)\.(\d+)$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG_PATH = join(repoRoot, "config", "chain.json");
const VERSIONS_PATH = join(repoRoot, "config", "versions.json");
const OPS_PATH = join(repoRoot, "config", "ops.json");
const SDK_PATH = join(repoRoot, "sdk", "src", "index.ts");
const COMPOSE_PATH = join(repoRoot, "node", "devnet", "docker-compose.yml");
const DEVNET_SCRIPT_PATH = join(repoRoot, "scripts", "devnet.sh");
const GITIGNORE_PATH = join(repoRoot, ".gitignore");

/**
 * Operator-config policy bounds for config/ops.json. The caps are upstream
 * policy targets, not preferences: batch submission at or below 1800 L1
 * blocks (about 6 hours, far inside the 3600-block sequencing window) and
 * output proposals at or below 43200 L2 blocks (24 hours at 2s). The L1
 * confirmation depth is the recorded deliberate choice; changing it means
 * updating config/ops.json and this constant together, with a reason.
 */
const MAX_CHANNEL_DURATION_L1_BLOCKS = 1800;
const MAX_PROPOSAL_INTERVAL_L2_BLOCKS = 43200;
const RECORDED_L1_CONFS = 4;
const ASSUMED_L1_BLOCK_TIME_SECONDS = 12;

/** Every OP Stack component that must be pinned in config/versions.json. */
const REQUIRED_COMPONENTS = [
  "opContracts",
  "opDeployer",
  "opNode",
  "opReth",
  "opBatcher",
  "opProposer",
  "opChallenger",
  "opDisputeMon",
];

/**
 * Minimum acceptable pins. Raising a floor is a deliberate, reviewed change;
 * lowering one would re-admit a version missing a required fix.
 * opReth v2.10.0 is the Lagoon minimum and also keeps the pin above the
 * v2.8.1 security patch, so nothing below v2.10.0 is acceptable.
 */
const VERSION_FLOORS = {
  opNode: { floor: "v1.21.0", reason: "required protocol support" },
  opReth: {
    floor: "v2.10.0",
    reason: "Lagoon minimum; also never below the v2.8.1 security patch",
  },
  opBatcher: { floor: "v1.19.0", reason: "required protocol support" },
  opProposer: { floor: "v1.18.0", reason: "required protocol support" },
};

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isAddressOrNull(value) {
  return value === null || (typeof value === "string" && ADDRESS_PATTERN.test(value));
}

function describe(value) {
  return value === undefined ? "undefined" : JSON.stringify(value);
}

/** Recursively flag secret-like keys holding a non-empty string value. */
function findSecretLikeFields(value, path, errors) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => findSecretLikeFields(item, `${path}[${index}]`, errors));
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const childPath = path ? `${path}.${key}` : key;
    if (
      SECRET_KEY_PATTERN.test(key) &&
      typeof child === "string" &&
      child.trim().length > 0
    ) {
      errors.push(
        `${childPath}: secret-like field must not hold a value in the repository; ` +
          "keep keys and credentials in secure storage outside the repo.",
      );
    }
    findSecretLikeFields(child, childPath, errors);
  }
}

/**
 * Validate a parsed chain config object against the SDK source text.
 * Returns an array of error strings; empty means valid.
 */
function validateChainConfig(config, sdkSource) {
  const errors = [];

  if (!isPlainObject(config)) {
    return ["config/chain.json must contain a JSON object."];
  }

  if (typeof config.name !== "string" || config.name.trim().length === 0) {
    errors.push(`name must be a non-empty string; got ${describe(config.name)}.`);
  }

  if (!isPlainObject(config.l1)) {
    errors.push(`l1 must be an object; got ${describe(config.l1)}.`);
  } else {
    if (config.l1.chainId !== SEPOLIA_CHAIN_ID) {
      errors.push(
        `l1.chainId must be ${SEPOLIA_CHAIN_ID} (Ethereum Sepolia) in the testnet phase; ` +
          `got ${describe(config.l1.chainId)}.`,
      );
    }
    if (typeof config.l1.name !== "string" || !/sepolia/i.test(config.l1.name)) {
      errors.push(`l1.name must mention Sepolia; got ${describe(config.l1.name)}.`);
    }
  }

  if (config.l2ChainId !== EVM_LAYER_TESTNET_CHAIN_ID) {
    errors.push(
      `l2ChainId must be ${EVM_LAYER_TESTNET_CHAIN_ID} for the Sepolia testnet; ` +
        `got ${describe(config.l2ChainId)}.`,
    );
  }

  if (
    typeof config.blockTimeSeconds !== "number" ||
    !Number.isFinite(config.blockTimeSeconds) ||
    config.blockTimeSeconds <= 0
  ) {
    errors.push(
      `blockTimeSeconds must be a positive number; got ${describe(config.blockTimeSeconds)}.`,
    );
  }

  if (config.gasToken !== "ETH") {
    errors.push(`gasToken must be "ETH"; got ${describe(config.gasToken)}.`);
  }

  if (!isPlainObject(config.contracts)) {
    errors.push(`contracts must be an object; got ${describe(config.contracts)}.`);
  } else {
    for (const [key, value] of Object.entries(config.contracts)) {
      if (key === "note") continue;
      if (!isAddressOrNull(value)) {
        errors.push(
          `contracts.${key} must be null (not deployed) or a 0x-prefixed 20-byte ` +
            `hex address; got ${describe(value)}.`,
        );
      }
    }
  }

  if (!isPlainObject(config.roles)) {
    errors.push(`roles must be an object; got ${describe(config.roles)}.`);
  } else {
    for (const [role, value] of Object.entries(config.roles)) {
      const address = isPlainObject(value) ? value.address : undefined;
      if (!isAddressOrNull(address)) {
        errors.push(
          `roles.${role}.address must be null (not assigned) or a 0x-prefixed ` +
            `20-byte hex address; got ${describe(address)}.`,
        );
      }
    }
  }

  findSecretLikeFields(config, "", errors);

  // Cross-check the SDK constants so config and SDK cannot drift.
  if (typeof sdkSource !== "string") {
    errors.push("sdk/src/index.ts could not be read for the chain ID cross-check.");
  } else {
    if (!new RegExp(`EVM_LAYER_TESTNET_CHAIN_ID\\s*=\\s*${EVM_LAYER_TESTNET_CHAIN_ID}\\b`).test(sdkSource)) {
      errors.push(
        `sdk/src/index.ts must define EVM_LAYER_TESTNET_CHAIN_ID = ${EVM_LAYER_TESTNET_CHAIN_ID} ` +
          "to match config/chain.json l2ChainId.",
      );
    }
    if (!new RegExp(`SEPOLIA_CHAIN_ID\\s*=\\s*${SEPOLIA_CHAIN_ID}\\b`).test(sdkSource)) {
      errors.push(
        `sdk/src/index.ts must define SEPOLIA_CHAIN_ID = ${SEPOLIA_CHAIN_ID} ` +
          "to match config/chain.json l1.chainId.",
      );
    }
  }

  return errors;
}

/** Parse a "vX.Y.Z" version into [major, minor, patch], or null. */
function parseVersion(value) {
  if (typeof value !== "string") return null;
  const match = VERSION_PATTERN.exec(value);
  return match ? match.slice(1).map(Number) : null;
}

/** Negative when a < b, zero when equal, positive when a > b. */
function compareVersions(a, b) {
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function isHttpUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function isCalendarDate(value) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

/**
 * Validate a parsed versions object: every component pinned to an exact
 * vX.Y.Z release with an http(s) source, security floors respected, and the
 * Sepolia OPCM address null (not recorded) or a valid address.
 * Returns an array of error strings; empty means valid.
 */
function validateVersions(versions) {
  const errors = [];

  if (!isPlainObject(versions)) {
    return ["config/versions.json must contain a JSON object."];
  }

  if (!isCalendarDate(versions.pinnedAt)) {
    errors.push(
      `versions.pinnedAt must be a YYYY-MM-DD date; got ${describe(versions.pinnedAt)}.`,
    );
  }

  if (versions.notes !== undefined && !Array.isArray(versions.notes)) {
    errors.push(`versions.notes must be an array; got ${describe(versions.notes)}.`);
  }

  if (!isPlainObject(versions.components)) {
    errors.push(
      `versions.components must be an object pinning ${REQUIRED_COMPONENTS.join(", ")}; ` +
        `got ${describe(versions.components)}.`,
    );
  } else {
    for (const name of REQUIRED_COMPONENTS) {
      if (!(name in versions.components)) {
        errors.push(`versions.components.${name} is missing; every component must be pinned.`);
      }
    }
    // Validate required components and any extra pins the same way.
    for (const [name, component] of Object.entries(versions.components)) {
      const path = `versions.components.${name}`;
      if (!isPlainObject(component)) {
        errors.push(`${path} must be an object with version and source; got ${describe(component)}.`);
        continue;
      }
      const parsed = parseVersion(component.version);
      if (!parsed) {
        errors.push(
          `${path}.version must be an exact vX.Y.Z release version; got ${describe(component.version)}.`,
        );
      } else if (VERSION_FLOORS[name]) {
        const { floor, reason } = VERSION_FLOORS[name];
        if (compareVersions(parsed, parseVersion(floor)) < 0) {
          errors.push(
            `${path}.version ${component.version} is below the security floor ${floor} ` +
              `(${reason}); pin ${floor} or newer.`,
          );
        }
      }
      if (!isHttpUrl(component.source)) {
        errors.push(
          `${path}.source must be an http(s) URL for the pinned release; ` +
            `got ${describe(component.source)}.`,
        );
      }
    }
  }

  if (!isPlainObject(versions.sepoliaOpcm)) {
    errors.push(
      `versions.sepoliaOpcm must be an object with address and source; ` +
        `got ${describe(versions.sepoliaOpcm)}.`,
    );
  } else {
    if (!isAddressOrNull(versions.sepoliaOpcm.address)) {
      errors.push(
        `versions.sepoliaOpcm.address must be null (not recorded) or a 0x-prefixed ` +
          `20-byte hex address; got ${describe(versions.sepoliaOpcm.address)}.`,
      );
    }
    if (versions.sepoliaOpcm.source !== null && !isHttpUrl(versions.sepoliaOpcm.source)) {
      errors.push(
        `versions.sepoliaOpcm.source must be null or an http(s) URL; ` +
          `got ${describe(versions.sepoliaOpcm.source)}.`,
      );
    }
  }

  findSecretLikeFields(versions, "versions", errors);

  return errors;
}

function isPositiveInteger(value) {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * Validate a parsed ops object: deliberate operator choices present and
 * inside policy bounds, known-bad defaults rejected, and alert thresholds
 * consistent with the configured cadences. l2BlockTimeSeconds comes from
 * config/chain.json so derived thresholds cannot drift from the chain's
 * block time. Returns an array of error strings; empty means valid.
 */
function validateOps(ops, l2BlockTimeSeconds) {
  const errors = [];

  if (!isPlainObject(ops)) {
    return ["config/ops.json must contain a JSON object."];
  }

  if (ops.status !== "planned, not deployed") {
    errors.push(
      `ops.status must be "planned, not deployed" until deployment is verified ` +
        `on Sepolia; got ${describe(ops.status)}. Update this check deliberately ` +
        "when that changes, never claim a deployment that has not happened.",
    );
  }

  if (!isCalendarDate(ops.recordedAt)) {
    errors.push(`ops.recordedAt must be a YYYY-MM-DD date; got ${describe(ops.recordedAt)}.`);
  }

  if (ops.notes !== undefined && !Array.isArray(ops.notes)) {
    errors.push(`ops.notes must be an array; got ${describe(ops.notes)}.`);
  }

  // Batcher: an explicit channel duration, never the disabled default.
  const batcher = isPlainObject(ops.batcher) ? ops.batcher : {};
  if (!isPlainObject(ops.batcher)) {
    errors.push(`ops.batcher must be an object; got ${describe(ops.batcher)}.`);
  }
  const channelDuration = batcher.maxChannelDurationL1Blocks;
  if (!isPositiveInteger(channelDuration)) {
    errors.push(
      `ops.batcher.maxChannelDurationL1Blocks must be a positive integer; ` +
        `got ${describe(channelDuration)}. 0 is the upstream default and means ` +
        "disabled: channels then fill toward the sequencing window before " +
        "posting, stalling the safe head. Choose a value deliberately.",
    );
  } else if (channelDuration > MAX_CHANNEL_DURATION_L1_BLOCKS) {
    errors.push(
      `ops.batcher.maxChannelDurationL1Blocks ${channelDuration} exceeds the ` +
        `${MAX_CHANNEL_DURATION_L1_BLOCKS} L1 block policy target (about 6 hours); ` +
        "a longer channel duration can stall the safe head for that long.",
    );
  }

  const throttling = isPlainObject(batcher.throttling) ? batcher.throttling : {};
  if (!isPlainObject(batcher.throttling)) {
    errors.push(`ops.batcher.throttling must be an object; got ${describe(batcher.throttling)}.`);
  }
  if (throttling.enabled !== true) {
    errors.push(
      `ops.batcher.throttling.enabled must be true; got ${describe(throttling.enabled)}. ` +
        "With throttling off, a data-availability backlog grows unbounded " +
        "instead of capping per-transaction and per-block DA size.",
    );
  }
  if (!isPositiveInteger(throttling.lowerThresholdBytes)) {
    errors.push(
      `ops.batcher.throttling.lowerThresholdBytes must be a positive integer ` +
        `number of bytes; got ${describe(throttling.lowerThresholdBytes)}.`,
    );
  }
  if (!isPositiveInteger(throttling.upperThresholdBytes)) {
    errors.push(
      `ops.batcher.throttling.upperThresholdBytes must be a positive integer ` +
        `number of bytes; got ${describe(throttling.upperThresholdBytes)}.`,
    );
  }
  if (
    isPositiveInteger(throttling.lowerThresholdBytes) &&
    isPositiveInteger(throttling.upperThresholdBytes) &&
    throttling.lowerThresholdBytes >= throttling.upperThresholdBytes
  ) {
    errors.push(
      `ops.batcher.throttling.lowerThresholdBytes (${throttling.lowerThresholdBytes}) ` +
        `must be below upperThresholdBytes (${throttling.upperThresholdBytes}).`,
    );
  }

  // Proposer: interval inside the policy cap, finalized state only.
  const proposer = isPlainObject(ops.proposer) ? ops.proposer : {};
  if (!isPlainObject(ops.proposer)) {
    errors.push(`ops.proposer must be an object; got ${describe(ops.proposer)}.`);
  }
  const proposalInterval = proposer.proposalIntervalL2Blocks;
  if (!isPositiveInteger(proposalInterval)) {
    errors.push(
      `ops.proposer.proposalIntervalL2Blocks must be a positive integer; ` +
        `got ${describe(proposalInterval)}.`,
    );
  } else if (proposalInterval > MAX_PROPOSAL_INTERVAL_L2_BLOCKS) {
    errors.push(
      `ops.proposer.proposalIntervalL2Blocks ${proposalInterval} exceeds the ` +
        `${MAX_PROPOSAL_INTERVAL_L2_BLOCKS} L2 block policy cap; withdrawals ` +
        "cannot be proven until a new output root lands.",
    );
  }
  if (proposer.allowNonFinalized !== false) {
    errors.push(
      `ops.proposer.allowNonFinalized must be false; got ${describe(proposer.allowNonFinalized)}. ` +
        "Proposing non-finalized state risks an invalid claim with dispute-game " +
        "penalties if that state reorgs away.",
    );
  }

  // op-node: never derive from the L1 head; exactly the recorded depth.
  const opNode = isPlainObject(ops.opNode) ? ops.opNode : {};
  if (!isPlainObject(ops.opNode)) {
    errors.push(`ops.opNode must be an object; got ${describe(ops.opNode)}.`);
  }
  for (const field of ["verifierL1Confs", "sequencerL1Confs"]) {
    if (opNode[field] !== RECORDED_L1_CONFS) {
      errors.push(
        `ops.opNode.${field} must be exactly ${RECORDED_L1_CONFS}, the recorded ` +
          `deliberate choice; got ${describe(opNode[field])}. 0 derives from the ` +
          "L1 head, so a routine L1 reorg rewinds the safe head. To change the " +
          "depth, update config/ops.json and the validator together with a reason.",
      );
    }
  }

  // Gas market: congestion must price itself.
  const gasMarket = isPlainObject(ops.gasMarketPosture) ? ops.gasMarketPosture : {};
  if (!isPlainObject(ops.gasMarketPosture)) {
    errors.push(`ops.gasMarketPosture must be an object; got ${describe(ops.gasMarketPosture)}.`);
  }
  if (!isPositiveInteger(gasMarket.eip1559Elasticity) || gasMarket.eip1559Elasticity <= 1) {
    errors.push(
      `ops.gasMarketPosture.eip1559Elasticity must be an integer above 1; ` +
        `got ${describe(gasMarket.eip1559Elasticity)}. Elasticity of 1 means the ` +
        "EIP-1559 base fee can never rise, so congestion has no price signal.",
    );
  }
  const feeScalars = isPlainObject(gasMarket.l1FeeScalars) ? gasMarket.l1FeeScalars : {};
  if (!isPlainObject(gasMarket.l1FeeScalars)) {
    errors.push(
      `ops.gasMarketPosture.l1FeeScalars must be an object; got ${describe(gasMarket.l1FeeScalars)}.`,
    );
  }
  for (const field of ["baseFeeScalar", "blobBaseFeeScalar"]) {
    const scalar = feeScalars[field];
    if (!isPlainObject(scalar)) {
      errors.push(
        `ops.gasMarketPosture.l1FeeScalars.${field} must be an object with ` +
          `requirement and value; got ${describe(scalar)}.`,
      );
      continue;
    }
    if (scalar.requirement !== "non-zero") {
      errors.push(
        `ops.gasMarketPosture.l1FeeScalars.${field}.requirement must be "non-zero"; ` +
          `got ${describe(scalar.requirement)}. Zero L1 fee scalars hide ` +
          "data-availability prices from users and let the batcher queue back up.",
      );
    }
    // Null means "set at genesis generation"; a recorded value must be
    // positive. Zero is the known-bad default this guardrail exists for.
    if (scalar.value !== null && !isPositiveInteger(scalar.value)) {
      errors.push(
        `ops.gasMarketPosture.l1FeeScalars.${field}.value must be null (set at ` +
          `genesis generation) or a positive integer; got ${describe(scalar.value)}.`,
      );
    }
  }

  // Alerts: thresholds derived from the cadences above, not copied numbers.
  const alerts = isPlainObject(ops.alerts) ? ops.alerts : {};
  if (!isPlainObject(ops.alerts)) {
    errors.push(`ops.alerts must be an object; got ${describe(ops.alerts)}.`);
  }
  if (
    !isPositiveInteger(alerts.unsafeHeadStallSeconds) ||
    alerts.unsafeHeadStallSeconds < 30 ||
    alerts.unsafeHeadStallSeconds > 300
  ) {
    errors.push(
      `ops.alerts.unsafeHeadStallSeconds must be an integer between 30 and 300; ` +
        `got ${describe(alerts.unsafeHeadStallSeconds)}. Shorter pages on jitter; ` +
        "longer lets a stalled sequencer sit unnoticed.",
    );
  }
  if (isPositiveInteger(channelDuration)) {
    const channelSeconds = channelDuration * ASSUMED_L1_BLOCK_TIME_SECONDS;
    if (
      !isPositiveInteger(alerts.safeHeadLagAlertSeconds) ||
      alerts.safeHeadLagAlertSeconds <= channelSeconds ||
      alerts.safeHeadLagAlertSeconds > 2 * channelSeconds
    ) {
      errors.push(
        `ops.alerts.safeHeadLagAlertSeconds must be above the maximum channel ` +
          `duration (${channelSeconds}s at ${ASSUMED_L1_BLOCK_TIME_SECONDS}s L1 blocks) ` +
          `and at most twice it; got ${describe(alerts.safeHeadLagAlertSeconds)}. ` +
          "Derive it from the configured channel duration plus an inclusion margin.",
      );
    }
  }
  if (alerts.proposalGapMultiplier !== 2) {
    errors.push(
      `ops.alerts.proposalGapMultiplier must be 2, the recorded deliberate ` +
        `choice; got ${describe(alerts.proposalGapMultiplier)}.`,
    );
  }
  if (
    isPositiveInteger(proposalInterval) &&
    typeof l2BlockTimeSeconds === "number" &&
    l2BlockTimeSeconds > 0
  ) {
    const expectedGapSeconds = 2 * proposalInterval * l2BlockTimeSeconds;
    if (alerts.proposalGapAlertSeconds !== expectedGapSeconds) {
      errors.push(
        `ops.alerts.proposalGapAlertSeconds must equal 2 x proposal interval x ` +
          `L2 block time (${expectedGapSeconds}s); got ${describe(alerts.proposalGapAlertSeconds)}.`,
      );
    }
  }

  findSecretLikeFields(ops, "ops", errors);

  return errors;
}

/**
 * OP components that run in the local devnet compose file, mapping the
 * config/versions.json pin name to the image/service name in compose.
 * opChallenger and opDisputeMon are pinned in versions.json but do not
 * run in the devnet scaffold, so they have no compose image to check.
 */
const DEVNET_COMPONENT_IMAGES = {
  opNode: "op-node",
  opReth: "op-reth",
  opBatcher: "op-batcher",
  opProposer: "op-proposer",
  opDeployer: "op-deployer",
};

const DEVNET_IMAGE_REGISTRY = "us-docker.pkg.dev/oplabs-tools-artifacts/images";

/** Image references from compose `image:` lines, in file order. */
function composeImages(composeText) {
  const images = [];
  for (const match of composeText.matchAll(/^\s*image:\s*["']?([^\s"']+)["']?\s*$/gm)) {
    images.push(match[1]);
  }
  return images;
}

/**
 * Split an image reference into repository and tag. The tag is the part
 * after the last colon only when that colon comes after the last slash,
 * so a registry port is never mistaken for a tag. Tag is null when the
 * reference is untagged (which Docker treats as the floating default).
 */
function splitImageTag(image) {
  const withoutDigest = image.split("@")[0];
  const lastColon = withoutDigest.lastIndexOf(":");
  const lastSlash = withoutDigest.lastIndexOf("/");
  if (lastColon <= lastSlash) return { repository: withoutDigest, tag: null };
  return {
    repository: withoutDigest.slice(0, lastColon),
    tag: withoutDigest.slice(lastColon + 1),
  };
}

/**
 * True when an assigned name looks like it holds key material: a `key`
 * segment (DEVNET_BATCHER_KEY, --private-key, privateKey), or a mnemonic,
 * seed phrase, secret or API key name. Public constants assigned to
 * ordinary names (the secp256k1 p, n, gx and gy in devnet.sh) are not
 * key-like and must not be flagged.
 */
function isKeyLikeName(name) {
  // Split camelCase first so secretKey and privateKey segment like
  // their snake_case and kebab-case forms.
  const lower = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  if (/privatekey|mnemonic|seedphrase|apikey/.test(lower.replace(/[_-]/g, ""))) {
    return true;
  }
  return lower
    .split(/[_-]/)
    .some((segment) => ["key", "mnemonic", "seed", "secret"].includes(segment));
}

/**
 * Flag hard-coded 64-hex values assigned to key-like names on a single
 * line, covering shell and YAML assignments (NAME=value, NAME: value)
 * and CLI flags (--private-key=value, --private-key value). Comparisons
 * (for example a check against the all-zero value) are not assignments
 * and are not flagged. This is a text guardrail, not a secret scanner:
 * it catches the obvious committed-key shape, nothing more.
 */
function findHardcodedKeyAssignments(text, label, errors) {
  const assignmentPattern =
    /([A-Za-z0-9_.-]+)["']?\s*(?:[:=]|\s)\s*["']?(?:0x)?[0-9a-fA-F]{64}\b/g;
  text.split("\n").forEach((line, index) => {
    for (const match of line.matchAll(assignmentPattern)) {
      if (isKeyLikeName(match[1])) {
        errors.push(
          `${label}:${index + 1}: hard-coded 64-hex value assigned to ` +
            `key-like name "${match[1]}"; generated keys belong only in ` +
            "the gitignored .devnet/ directory or secure storage, never " +
            "in the repository.",
        );
      }
    }
  });
}

/**
 * Validate the local devnet scaffold from in-memory file texts, so the
 * self-test can mutate copies exactly like the config rules above.
 * devnet is { composeText, devnetScriptText, gitignoreText }, each a
 * string or null when the file could not be read. versions is the
 * parsed config/versions.json object (or null). Returns an array of
 * error strings; empty means valid.
 */
function validateDevnetScaffold(devnet, versions) {
  const errors = [];
  const { composeText, devnetScriptText, gitignoreText } = devnet;

  if (typeof composeText !== "string" || composeText.trim().length === 0) {
    errors.push(
      "node/devnet/docker-compose.yml is required but could not be read; " +
        "the local devnet scaffold must be present and pinned.",
    );
  }
  if (typeof devnetScriptText !== "string" || devnetScriptText.trim().length === 0) {
    errors.push(
      "scripts/devnet.sh is required but could not be read; " +
        "the local devnet driver must be present with its local-L1 guard.",
    );
  }
  if (typeof gitignoreText !== "string" || !/^\.devnet\/?\s*$/m.test(gitignoreText)) {
    errors.push(
      ".gitignore must contain a '.devnet/' entry; generated devnet keys, " +
        "the Engine API JWT, genesis and chain state live there and must " +
        "never be committed.",
    );
  }

  if (typeof composeText === "string" && composeText.trim().length > 0) {
    const images = composeImages(composeText);
    if (images.length === 0) {
      errors.push("node/devnet/docker-compose.yml declares no service images.");
    }
    for (const image of images) {
      const { tag } = splitImageTag(image);
      if (tag === null || tag === "latest") {
        errors.push(
          `node/devnet/docker-compose.yml image "${image}" uses a floating ` +
            "tag; pin every image to an exact version so the devnet runs " +
            "the reviewed release, not whatever is current.",
        );
      }
    }

    // Every OP component image tag must exactly match its versions pin.
    const components = isPlainObject(versions?.components) ? versions.components : null;
    if (!components) {
      errors.push(
        "cannot verify devnet image pins because the config/versions.json " +
          "component pins are unavailable.",
      );
    } else {
      for (const [pinName, imageName] of Object.entries(DEVNET_COMPONENT_IMAGES)) {
        const pin = components[pinName]?.version;
        if (!parseVersion(pin)) {
          errors.push(
            `cannot verify the ${imageName} devnet image tag because ` +
              `versions.components.${pinName}.version is not an exact ` +
              `vX.Y.Z pin; got ${describe(pin)}.`,
          );
          continue;
        }
        const expected = `${DEVNET_IMAGE_REGISTRY}/${imageName}:${pin}`;
        if (!images.includes(expected)) {
          errors.push(
            `node/devnet/docker-compose.yml must run ${imageName} as ` +
              `"${expected}" to match the config/versions.json pin; ` +
              "update compose and versions.json together, deliberately.",
          );
        }
        for (const image of images) {
          const { repository, tag } = splitImageTag(image);
          if (repository.endsWith(`/${imageName}`) && tag !== pin) {
            errors.push(
              `node/devnet/docker-compose.yml image "${image}" does not ` +
                `match the ${pinName} pin ${pin} in config/versions.json.`,
            );
          }
        }
      }
    }

    // The local L1 image is not an OP pin, but it must still be exact.
    const l1Images = images.filter((image) =>
      splitImageTag(image).repository.endsWith("foundry-rs/foundry"),
    );
    if (l1Images.length === 0) {
      errors.push(
        "node/devnet/docker-compose.yml has no local L1 (Foundry/Anvil) " +
          "image; the devnet must define its throwaway local L1.",
      );
    }
    for (const image of l1Images) {
      const { tag } = splitImageTag(image);
      if (!tag || !/^v\d+\.\d+\.\d+$/.test(tag)) {
        errors.push(
          `node/devnet/docker-compose.yml local L1 image "${image}" must ` +
            "be pinned to an exact vX.Y.Z version tag.",
        );
      }
    }

    findHardcodedKeyAssignments(composeText, "node/devnet/docker-compose.yml", errors);
  }

  if (typeof devnetScriptText === "string" && devnetScriptText.trim().length > 0) {
    findHardcodedKeyAssignments(devnetScriptText, "scripts/devnet.sh", errors);

    // Presence of the non-local-L1 refusal guard, checked textually:
    // the guard function must be defined, called, and refuse non-local
    // endpoints, and the local L1 chain ID must stay the Anvil default.
    // This proves the guard is present as written, not that it runs.
    const guardCalls = devnetScriptText.match(/\brefuse_external_rpc\b/g) ?? [];
    if (
      !/refuse_external_rpc\s*\(\)\s*\{/.test(devnetScriptText) ||
      guardCalls.length < 2 ||
      !/non-local/.test(devnetScriptText) ||
      !/^L1_CHAIN_ID=31337\s*$/m.test(devnetScriptText)
    ) {
      errors.push(
        "scripts/devnet.sh must keep its non-local-L1 refusal guard " +
          "(refuse_external_rpc defined and called, refusing non-local " +
          "endpoints, local L1 chain ID 31337); the devnet must never " +
          "be pointable at Sepolia or mainnet.",
      );
    }
  }

  return errors;
}

/** Read a repo text file, or null when it cannot be read. */
function readTextOrNull(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function loadDevnetInputs() {
  return {
    composeText: readTextOrNull(COMPOSE_PATH),
    devnetScriptText: readTextOrNull(DEVNET_SCRIPT_PATH),
    gitignoreText: readTextOrNull(GITIGNORE_PATH),
  };
}

function loadInputs() {
  let configText;
  try {
    configText = readFileSync(CONFIG_PATH, "utf8");
  } catch (error) {
    return {
      errors: [`config/chain.json could not be read: ${error.message}`],
      versions: null,
      versionsErrors: [],
      ops: null,
      opsErrors: [],
      devnet: loadDevnetInputs(),
    };
  }

  let config;
  try {
    config = JSON.parse(configText);
  } catch (error) {
    return {
      errors: [`config/chain.json is not valid JSON: ${error.message}`],
      versions: null,
      versionsErrors: [],
      ops: null,
      opsErrors: [],
      devnet: loadDevnetInputs(),
    };
  }

  let sdkSource = null;
  try {
    sdkSource = readFileSync(SDK_PATH, "utf8");
  } catch {
    sdkSource = null; // validateChainConfig reports this.
  }

  // versions.json is required: without it no component pin can be checked
  // against the security floors, so a missing file is a validation error,
  // not a skip. Kept separate from the chain errors so the self-test can
  // still exercise the versions rules against an in-memory fixture.
  let versions = null;
  const versionsErrors = [];
  try {
    const versionsText = readFileSync(VERSIONS_PATH, "utf8");
    try {
      versions = JSON.parse(versionsText);
    } catch (error) {
      versionsErrors.push(`config/versions.json is not valid JSON: ${error.message}`);
    }
  } catch (error) {
    versionsErrors.push(
      `config/versions.json is required but could not be read: ${error.message}. ` +
        "Pin every OP Stack component version there so the security floors can be checked.",
    );
  }

  // ops.json is required for the same reason: without it the operator
  // choices cannot be checked against the known-bad defaults.
  let ops = null;
  const opsErrors = [];
  try {
    const opsText = readFileSync(OPS_PATH, "utf8");
    try {
      ops = JSON.parse(opsText);
    } catch (error) {
      opsErrors.push(`config/ops.json is not valid JSON: ${error.message}`);
    }
  } catch (error) {
    opsErrors.push(
      `config/ops.json is required but could not be read: ${error.message}. ` +
        "Record the deliberate operator choices there so the known-bad defaults can be checked.",
    );
  }

  return {
    config,
    sdkSource,
    versions,
    versionsErrors,
    ops,
    opsErrors,
    devnet: loadDevnetInputs(),
  };
}

function reportErrors(errors) {
  for (const error of errors) {
    console.error(`error: ${error}`);
  }
}

function runValidation() {
  const {
    config,
    sdkSource,
    versions,
    versionsErrors,
    ops,
    opsErrors,
    devnet,
    errors: loadErrors,
  } = loadInputs();
  const errors = [
    ...(loadErrors ?? validateChainConfig(config, sdkSource)),
    ...versionsErrors,
    ...(versions ? validateVersions(versions) : []),
    ...opsErrors,
    ...(ops ? validateOps(ops, config?.blockTimeSeconds) : []),
    ...validateDevnetScaffold(devnet, versions),
  ];
  if (errors.length > 0) {
    console.error(`Chain config validation failed with ${errors.length} error(s):`);
    reportErrors(errors);
    return false;
  }
  console.log(
    `Chain config OK: ${config.name}, L1 ${config.l1.name} (${config.l1.chainId}), ` +
      `L2 chain ID ${config.l2ChainId}, block time ${config.blockTimeSeconds}s, ` +
      `gas token ${config.gasToken}. SDK constants match.`,
  );
  console.log(
    `Versions OK: ${Object.keys(versions.components).length} components pinned ` +
      `as of ${versions.pinnedAt}, all at or above their security floors.`,
  );
  console.log(
    `Ops OK (${ops.status}): channel duration ${ops.batcher.maxChannelDurationL1Blocks} ` +
      `L1 blocks, proposal interval ${ops.proposer.proposalIntervalL2Blocks} L2 blocks, ` +
      `L1 confs verifier ${ops.opNode.verifierL1Confs} / sequencer ${ops.opNode.sequencerL1Confs}, ` +
      "throttling enabled, proposer finalized-only, alert thresholds derived from cadences.",
  );
  console.log(
    "Devnet scaffold OK: compose and devnet.sh present, OP image tags match " +
      "config/versions.json pins, no floating tags, local L1 image pinned, " +
      ".devnet/ gitignored, no hard-coded key assignments, non-local-L1 " +
      "refusal guard present (static checks only; devnet not run).",
  );
  return true;
}

/**
 * A valid versions object used only by the self-test when the real
 * config/versions.json is absent, so the versions rules are still proven.
 * Floor components sit exactly on their floors; nothing here is a real pin.
 */
function versionsFixture() {
  const source = "https://github.com/ethereum-optimism/optimism/releases";
  const component = (version) => ({ version, source });
  return {
    pinnedAt: "2026-12-31",
    status: "self-test-fixture",
    bundle: "self-test-fixture",
    components: {
      opContracts: component("v1.0.0"),
      opDeployer: component("v1.0.0"),
      opNode: component(VERSION_FLOORS.opNode.floor),
      opReth: component(VERSION_FLOORS.opReth.floor),
      opBatcher: component(VERSION_FLOORS.opBatcher.floor),
      opProposer: component(VERSION_FLOORS.opProposer.floor),
      opChallenger: component("v1.0.0"),
      opDisputeMon: component("v1.0.0"),
    },
    sepoliaOpcm: { address: null, source },
    notes: [],
  };
}

function runSelfTest() {
  const {
    config,
    sdkSource,
    versions,
    versionsErrors,
    ops,
    opsErrors,
    devnet,
    errors: loadErrors,
  } = loadInputs();
  if (loadErrors) {
    console.error("Self-test could not load the real config:");
    reportErrors(loadErrors);
    return false;
  }

  let passed = 0;
  let failed = 0;
  const check = (label, condition, detail) => {
    if (condition) {
      passed += 1;
      console.log(`self-test pass: ${label}`);
    } else {
      failed += 1;
      console.error(`self-test FAIL: ${label}${detail ? ` (${detail})` : ""}`);
    }
  };

  const realErrors = validateChainConfig(config, sdkSource);
  check("real config passes validation", realErrors.length === 0, realErrors.join("; "));

  // Each mutation is an in-memory copy; nothing is written to disk.
  const mutations = [
    [
      "wrong L1 chain ID is rejected",
      (copy) => {
        copy.l1 = { ...copy.l1, chainId: 1 };
      },
    ],
    [
      "wrong L2 chain ID is rejected",
      (copy) => {
        copy.l2ChainId = 999999;
      },
    ],
    [
      "malformed contract address is rejected",
      (copy) => {
        copy.contracts = { ...copy.contracts, optimismPortal: "0x1234" };
      },
    ],
    [
      "secret-like field is rejected",
      (copy) => {
        copy.privateKey = "not-a-real-key-self-test-fixture";
      },
    ],
  ];

  for (const [label, mutate] of mutations) {
    const copy = structuredClone(config);
    mutate(copy);
    const errors = validateChainConfig(copy, sdkSource);
    check(label, errors.length > 0, "mutation was accepted");
  }

  // Versions rules, against the real file when present and the in-memory
  // fixture when it is not. A missing versions.json must itself be an
  // error, since the file is required.
  if (versionsErrors.length > 0) {
    check(
      "missing or unreadable versions.json is reported as required",
      versionsErrors.some((error) => error.includes("config/versions.json")),
      versionsErrors.join("; "),
    );
  }
  const versionsBaseline = versions ?? versionsFixture();
  const baselineErrors = validateVersions(versionsBaseline);
  check(
    versions ? "real versions.json passes validation" : "versions fixture passes validation",
    baselineErrors.length === 0,
    baselineErrors.join("; "),
  );

  const versionsMutations = [
    [
      "op-node below its security floor is rejected",
      (copy) => {
        copy.components.opNode = { ...copy.components.opNode, version: "v1.20.9" };
      },
    ],
    [
      "op-reth below the Lagoon minimum is rejected",
      (copy) => {
        copy.components.opReth = { ...copy.components.opReth, version: "v2.9.9" };
      },
    ],
    [
      "op-reth below the v2.8.1 security patch is rejected",
      (copy) => {
        copy.components.opReth = { ...copy.components.opReth, version: "v2.8.0" };
      },
    ],
    [
      "missing component is rejected",
      (copy) => {
        delete copy.components.opChallenger;
      },
    ],
    [
      "malformed version string is rejected",
      (copy) => {
        copy.components.opBatcher = { ...copy.components.opBatcher, version: "latest" };
      },
    ],
    [
      "non-http component source is rejected",
      (copy) => {
        copy.components.opProposer = { ...copy.components.opProposer, source: "ftp://example.invalid" };
      },
    ],
    [
      "malformed pinnedAt date is rejected",
      (copy) => {
        copy.pinnedAt = "31-12-2026";
      },
    ],
    [
      "secret-like field in versions.json is rejected",
      (copy) => {
        copy.apiKey = "not-a-real-key-self-test-fixture";
      },
    ],
  ];

  for (const [label, mutate] of versionsMutations) {
    const copy = structuredClone(versionsBaseline);
    mutate(copy);
    const errors = validateVersions(copy);
    check(label, errors.length > 0, "mutation was accepted");
  }

  // Ops rules, against the real file. A missing ops.json must itself be an
  // error, since the file is required; mutations need the real baseline.
  if (opsErrors.length > 0) {
    check(
      "missing or unreadable ops.json is reported as required",
      opsErrors.some((error) => error.includes("config/ops.json")),
      opsErrors.join("; "),
    );
  }
  if (ops) {
    const opsBaselineErrors = validateOps(ops, config.blockTimeSeconds);
    check(
      "real ops.json passes validation",
      opsBaselineErrors.length === 0,
      opsBaselineErrors.join("; "),
    );

    const opsMutations = [
      [
        "disabled channel duration (0) is rejected",
        (copy) => {
          copy.batcher.maxChannelDurationL1Blocks = 0;
        },
      ],
      [
        "channel duration above the 1800 L1 block policy target is rejected",
        (copy) => {
          copy.batcher.maxChannelDurationL1Blocks = MAX_CHANNEL_DURATION_L1_BLOCKS + 1;
          // Keep the derived alert consistent so only the cap can reject it.
          copy.alerts.safeHeadLagAlertSeconds =
            (MAX_CHANNEL_DURATION_L1_BLOCKS + 1) * ASSUMED_L1_BLOCK_TIME_SECONDS + 900;
        },
      ],
      [
        "proposal interval above the 43200 L2 block policy cap is rejected",
        (copy) => {
          copy.proposer.proposalIntervalL2Blocks = MAX_PROPOSAL_INTERVAL_L2_BLOCKS + 1;
          copy.alerts.proposalGapAlertSeconds =
            2 * (MAX_PROPOSAL_INTERVAL_L2_BLOCKS + 1) * config.blockTimeSeconds;
        },
      ],
      [
        "zero proposal interval is rejected",
        (copy) => {
          copy.proposer.proposalIntervalL2Blocks = 0;
        },
      ],
      [
        "verifier l1-confs of 0 is rejected",
        (copy) => {
          copy.opNode.verifierL1Confs = 0;
        },
      ],
      [
        "sequencer l1-confs of 0 is rejected",
        (copy) => {
          copy.opNode.sequencerL1Confs = 0;
        },
      ],
      [
        "disabled sequencer throttling is rejected",
        (copy) => {
          copy.batcher.throttling.enabled = false;
        },
      ],
      [
        "inverted throttling thresholds are rejected",
        (copy) => {
          copy.batcher.throttling.lowerThresholdBytes =
            copy.batcher.throttling.upperThresholdBytes;
        },
      ],
      [
        "elasticity of 1 is rejected",
        (copy) => {
          copy.gasMarketPosture.eip1559Elasticity = 1;
        },
      ],
      [
        "zero base fee scalar is rejected",
        (copy) => {
          copy.gasMarketPosture.l1FeeScalars.baseFeeScalar.value = 0;
        },
      ],
      [
        "zero blob base fee scalar is rejected",
        (copy) => {
          copy.gasMarketPosture.l1FeeScalars.blobBaseFeeScalar.value = 0;
        },
      ],
      [
        "fee scalar posture that allows zero is rejected",
        (copy) => {
          copy.gasMarketPosture.l1FeeScalars.baseFeeScalar.requirement = "zero-allowed";
        },
      ],
      [
        "non-finalized proposals are rejected",
        (copy) => {
          copy.proposer.allowNonFinalized = true;
        },
      ],
      [
        "proposal gap alert not derived from the interval is rejected",
        (copy) => {
          copy.alerts.proposalGapAlertSeconds += 1;
        },
      ],
      [
        "secret-like field in ops.json is rejected",
        (copy) => {
          copy.apiKey = "not-a-real-key-self-test-fixture";
        },
      ],
    ];

    for (const [label, mutate] of opsMutations) {
      const copy = structuredClone(ops);
      mutate(copy);
      const errors = validateOps(copy, config.blockTimeSeconds);
      check(label, errors.length > 0, "mutation was accepted");
    }
  }

  // Devnet scaffold rules, against the real files. Mutations are
  // in-memory text copies; the hard-coded key fixture is built with
  // repeat() so no 64-hex key-like literal exists in this file either.
  if (versions) {
    const devnetBaselineErrors = validateDevnetScaffold(devnet, versions);
    check(
      "real devnet scaffold passes validation",
      devnetBaselineErrors.length === 0,
      devnetBaselineErrors.join("; "),
    );

    const curveConstantErrors = [];
    findHardcodedKeyAssignments(
      devnet.devnetScriptText ?? "",
      "scripts/devnet.sh",
      curveConstantErrors,
    );
    check(
      "secp256k1 curve constants in devnet.sh are not flagged as secrets",
      curveConstantErrors.length === 0,
      curveConstantErrors.join("; "),
    );

    const opNodePin = versions.components?.opNode?.version;
    const devnetMutations = [
      [
        "devnet image tag that does not match the versions pin is rejected",
        (copy) => {
          copy.composeText = copy.composeText.replace(
            `op-node:${opNodePin}`,
            "op-node:v0.0.0",
          );
        },
      ],
      [
        "floating latest devnet image tag is rejected",
        (copy) => {
          copy.composeText = copy.composeText.replace(
            `op-reth:${versions.components?.opReth?.version}`,
            "op-reth:latest",
          );
        },
      ],
      [
        "untagged devnet image is rejected",
        (copy) => {
          copy.composeText = copy.composeText.replace(
            /image: (ghcr\.io\/foundry-rs\/foundry):v\d+\.\d+\.\d+/,
            "image: $1",
          );
        },
      ],
      [
        "missing .devnet gitignore entry is rejected",
        (copy) => {
          copy.gitignoreText = copy.gitignoreText.replace(/^\.devnet\/?\s*$/m, "");
        },
      ],
      [
        "hard-coded key assignment in devnet.sh is rejected",
        (copy) => {
          copy.devnetScriptText += `\nDEVNET_PRIVATE_KEY="0x${"a".repeat(64)}"\n`;
        },
      ],
      [
        "hard-coded key assignment in compose is rejected",
        (copy) => {
          copy.composeText += `\n# OP_BATCHER_PRIVATE_KEY: "0x${"b".repeat(64)}"\n`;
        },
      ],
      [
        "removed non-local-L1 refusal guard is rejected",
        (copy) => {
          copy.devnetScriptText = copy.devnetScriptText.replaceAll(
            "refuse_external_rpc",
            "allow_external_rpc",
          );
        },
      ],
      [
        "missing devnet compose file is rejected",
        (copy) => {
          copy.composeText = null;
        },
      ],
    ];

    for (const [label, mutate] of devnetMutations) {
      const copy = { ...devnet };
      mutate(copy);
      const errors = validateDevnetScaffold(copy, versions);
      check(label, errors.length > 0, "mutation was accepted");
    }
  }

  console.log(`Self-test summary: ${passed} passed, ${failed} failed.`);
  return failed === 0;
}

const args = process.argv.slice(2);
const unknownArgs = args.filter((arg) => arg !== "--self-test");
if (unknownArgs.length > 0) {
  console.error(`Unknown argument(s): ${unknownArgs.join(", ")}`);
  console.error("Usage: node scripts/validate-chain-config.mjs [--self-test]");
  process.exit(2);
}

const ok = args.includes("--self-test") ? runSelfTest() : runValidation();
process.exit(ok ? 0 : 1);
