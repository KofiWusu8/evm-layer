/**
 * @evm-layer/sdk
 *
 * Configuration types and validation for the evm-layer OP Stack
 * optimistic rollup. Testnet phase: the Layer 1 is Ethereum Sepolia.
 *
 * There are no deployed contract addresses yet. Fields that depend on
 * deployment (L2 chain ID, portal address) are nullable and must stay
 * null until the real values exist and are recorded in the repo.
 */

/** Ethereum Sepolia chain ID. The only accepted L1 in the testnet phase. */
export const SEPOLIA_CHAIN_ID = 11155111;

export interface EvmLayerConfig {
  /** Layer 1 chain ID. Must be Sepolia (11155111) in the testnet phase. */
  l1ChainId: number;
  /** Layer 2 chain ID. Null until the L2 genesis is finalised. */
  l2ChainId: number | null;
  /** JSON-RPC URL for Ethereum Sepolia. */
  l1RpcUrl: string;
  /** JSON-RPC URL for the evm-layer L2. */
  l2RpcUrl: string;
  /**
   * Address of the L1 portal/bridge contract on Sepolia.
   * Null until deployed. Never hard-code an address that is not
   * a real deployment recorded in this repository.
   */
  portalAddress: string | null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Validate an EvmLayerConfig for the testnet phase.
 *
 * Throws an Error describing the first problem found:
 * - l1ChainId is not Sepolia (11155111)
 * - l1RpcUrl or l2RpcUrl is missing, empty, or not an http(s) URL
 * - l2ChainId is set but not a positive integer
 * - portalAddress is set but not a 0x-prefixed 20-byte hex address
 *
 * Returns the config unchanged when valid, so callers can use it inline:
 * `const config = validateConfig({...})`.
 */
export function validateConfig(config: EvmLayerConfig): EvmLayerConfig {
  if (config === null || typeof config !== "object") {
    throw new Error("EvmLayerConfig must be an object.");
  }

  if (config.l1ChainId !== SEPOLIA_CHAIN_ID) {
    throw new Error(
      `l1ChainId must be ${SEPOLIA_CHAIN_ID} (Ethereum Sepolia) in the testnet phase; got ${String(
        config.l1ChainId,
      )}. Mainnet is not supported until a separate, explicit decision.`,
    );
  }

  if (!isNonEmptyString(config.l1RpcUrl)) {
    throw new Error("l1RpcUrl is required: provide a Sepolia JSON-RPC URL.");
  }
  if (!isHttpUrl(config.l1RpcUrl)) {
    throw new Error(`l1RpcUrl must be an http(s) URL; got "${config.l1RpcUrl}".`);
  }

  if (!isNonEmptyString(config.l2RpcUrl)) {
    throw new Error("l2RpcUrl is required: provide the evm-layer L2 JSON-RPC URL.");
  }
  if (!isHttpUrl(config.l2RpcUrl)) {
    throw new Error(`l2RpcUrl must be an http(s) URL; got "${config.l2RpcUrl}".`);
  }

  if (config.l2ChainId !== null) {
    if (!Number.isInteger(config.l2ChainId) || config.l2ChainId <= 0) {
      throw new Error(
        `l2ChainId must be null (not yet finalised) or a positive integer; got ${String(
          config.l2ChainId,
        )}.`,
      );
    }
    if (config.l2ChainId === SEPOLIA_CHAIN_ID) {
      throw new Error("l2ChainId must differ from the L1 chain ID (11155111).");
    }
  }

  if (config.portalAddress !== null) {
    if (
      !isNonEmptyString(config.portalAddress) ||
      !/^0x[0-9a-fA-F]{40}$/.test(config.portalAddress)
    ) {
      throw new Error(
        "portalAddress must be null (not yet deployed) or a 0x-prefixed 20-byte hex address.",
      );
    }
  }

  return config;
}
