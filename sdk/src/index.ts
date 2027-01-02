/**
 * @evm-layer/sdk
 *
 * Configuration types and validation for the evm-layer OP Stack
 * optimistic rollup. Testnet phase: the Layer 1 is Ethereum Sepolia
 * and the Layer 2 chain ID is 233001.
 *
 * There are no deployed contract addresses yet, and the L2 chain ID
 * is not registered anywhere yet. Fields that depend on deployment
 * (portal address) are nullable and must stay null until the real
 * values exist and are recorded in the repo.
 */

/** Ethereum Sepolia chain ID. The only accepted L1 in the testnet phase. */
export const SEPOLIA_CHAIN_ID = 11155111;

/**
 * evm-layer testnet L2 chain ID, decided 2026-12-30.
 * Not registered anywhere yet; no contracts are deployed.
 */
export const EVM_LAYER_TESTNET_CHAIN_ID = 233001;

export interface EvmLayerConfig {
  /** Layer 1 chain ID. Must be Sepolia (11155111) in the testnet phase. */
  l1ChainId: number;
  /** Layer 2 chain ID. Must be 233001 in the testnet phase. */
  l2ChainId: number;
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
 * - l2ChainId is not the evm-layer testnet chain ID (233001)
 * - l1RpcUrl or l2RpcUrl is missing, empty, or not an http(s) URL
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

  if (config.l2ChainId !== EVM_LAYER_TESTNET_CHAIN_ID) {
    throw new Error(
      `l2ChainId must be ${EVM_LAYER_TESTNET_CHAIN_ID} (evm-layer testnet) in the testnet phase; got ${String(
        config.l2ChainId,
      )}.`,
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

/** Withdrawal lifecycle status types (see withdrawal-status.ts). */
export * from "./withdrawal-status.ts";
export * from "./deposit-status.ts";
