/**
 * Deposit lifecycle types for evm-layer (L1 to L2).
 *
 * Types, descriptive metadata and pure helpers only: this module
 * performs no chain reads and sends no transactions. A deposit's
 * status must be read from chain state: the canonical Layer 1
 * (Ethereum Sepolia in the testnet phase) receipt and its
 * `TransactionDeposited` log, then the derived Layer 2 transaction
 * and its receipt. It must never be derived from a hard-coded
 * countdown from submission, and an L1 receipt alone is never
 * "deposited": the L2 transaction is included later by derivation
 * and can still fail when it executes.
 *
 * Derivation lag exists by design: op-node waits for 4 L1
 * confirmations before deriving (see `config/ops.json`,
 * `opNode.sequencerL1Confs` / `verifierL1Confs`), so a confirmed L1
 * deposit is not expected on L2 immediately. That is a reason to
 * show a deriving stage, not a duration to promise: readiness comes
 * from chain state, so this module states no minutes.
 *
 * Nothing is deployed yet; the chain-reading helpers that produce
 * these statuses are planned for Phase 4.
 */

/**
 * How a deposit reaches L2.
 *
 * - `messenger-bridge` (the default): via the cross-domain messenger
 *   / standard bridge. A failed L2 relay is recorded on L2 and can
 *   be replayed later with more gas, so failure is recoverable.
 * - `portal-direct`: calling the portal's `depositTransaction`
 *   directly. This is a forced-inclusion escape hatch, not the
 *   default: a failed deposited transaction is final, with no
 *   replay safety net, and contract senders are address-aliased on
 *   L2 (the L2 `from` is the L1 address plus an offset), so the L2
 *   target cannot authenticate the sender the way it can via the
 *   messenger's `xDomainMessageSender`.
 */
export type DepositPath = "messenger-bridge" | "portal-direct";

/** The deposit path callers should use unless they opt out knowingly. */
export const DEFAULT_DEPOSIT_PATH: DepositPath = "messenger-bridge";

export interface DepositPathInfo {
  /** The path this entry describes. */
  path: DepositPath;
  /** Short human-readable label for UI copy. */
  label: string;
  /** What this path means for the user, in plain language. */
  explanation: string;
  /** True for the path callers get by default. */
  isDefault: boolean;
  /** True when a failed L2 execution can be replayed with more gas. */
  replayableOnFailure: boolean;
  /**
   * True when a failed L2 execution is final and cannot be replayed.
   * Portal-direct deposits must be labelled final-if-failed wherever
   * they are offered.
   */
  finalIfFailed: boolean;
  /**
   * Address-aliasing note for contract senders, or null where the
   * messenger authenticates the sender instead.
   */
  addressAliasingNote: string | null;
}

/** Descriptive metadata for each deposit path. */
export const DEPOSIT_PATH_INFO: Record<DepositPath, DepositPathInfo> = {
  "messenger-bridge": {
    path: "messenger-bridge",
    label: "Bridge (recommended)",
    explanation:
      "The deposit goes through the cross-domain messenger and standard bridge. If the L2 execution fails, the failure is recorded and the deposit can be replayed later with more gas, so the funds or message are not lost.",
    isDefault: true,
    replayableOnFailure: true,
    finalIfFailed: false,
    addressAliasingNote: null,
  },
  "portal-direct": {
    path: "portal-direct",
    label: "Portal-direct (final if it fails)",
    explanation:
      "The deposit calls the portal directly, bypassing the messenger. There is no replay safety net on this path: if the L2 execution fails, that failure is final. Use conservative gas and idempotent L2 handlers, and only choose this path knowingly.",
    isDefault: false,
    replayableOnFailure: false,
    finalIfFailed: true,
    addressAliasingNote:
      "Contract senders are address-aliased on L2: the L2 sender is the L1 address plus an offset, and there is no messenger sender authentication, so an L2 target must not treat the aliased sender as the original L1 contract.",
  },
};

/**
 * The five deposit states, in lifecycle order. The two failure
 * states are distinct on purpose: whether a failed deposit can be
 * replayed depends on the path it took (see `DepositPath`), and
 * collapsing them into one "failed" state hides the user's only
 * recovery action.
 */
export type DepositStatus =
  | "l1-pending"
  | "l1-confirmed-deriving"
  | "l2-included"
  | "l2-failed-replayable"
  | "l2-failed-final";

/** All deposit statuses in lifecycle order. */
export const DEPOSIT_STATUSES: readonly DepositStatus[] = [
  "l1-pending",
  "l1-confirmed-deriving",
  "l2-included",
  "l2-failed-replayable",
  "l2-failed-final",
];

/** The user action a status is waiting on, if any. */
export type DepositAction = "replay";

/** Which chain the next action is submitted on, if any. */
export type DepositActionChain = "L1" | "L2";

export interface DepositStageInfo {
  /** The status this entry describes. */
  status: DepositStatus;
  /** Short human-readable label for UI timelines. */
  label: string;
  /** What happens next, in plain language, stating no durations. */
  explanation: string;
  /** The action the user can take now, or null while waiting/done. */
  nextAction: DepositAction | null;
  /** Chain the next action is submitted on, or null if none. */
  nextActionChain: DepositActionChain | null;
  /** True when progress needs a transaction from the user now. */
  userActionNeeded: boolean;
  /**
   * True once nothing further can happen to this deposit.
   * `l2-failed-replayable` is not terminal: replaying it can still
   * take it to `l2-included`.
   */
  isTerminal: boolean;
}

/**
 * Descriptive metadata for each deposit stage. Wording is generic on
 * purpose: it states no durations, because L1 confirmation,
 * derivation (which waits for the configured L1 confirmations, see
 * the module note) and L2 inclusion are all read from chain state.
 */
export const DEPOSIT_STAGE_INFO: Record<DepositStatus, DepositStageInfo> = {
  "l1-pending": {
    status: "l1-pending",
    label: "Waiting for L1 confirmation",
    explanation:
      "The deposit transaction is submitted on L1 but not yet confirmed there. Nothing has reached L2 yet, and no L2 transaction can be derived from an unconfirmed L1 transaction.",
    nextAction: null,
    nextActionChain: null,
    userActionNeeded: false,
    isTerminal: false,
  },
  "l1-confirmed-deriving": {
    status: "l1-confirmed-deriving",
    label: "Confirmed on L1, deriving to L2",
    explanation:
      "The deposit is confirmed on L1 and has entered the system, but it is not on L2 yet. The L2 transaction is included by derivation once the configured L1 confirmations have passed; wait for the L2 receipt before treating the deposit as arrived, because L2 execution can still fail.",
    nextAction: null,
    nextActionChain: null,
    userActionNeeded: false,
    isTerminal: false,
  },
  "l2-included": {
    status: "l2-included",
    label: "Included on L2",
    explanation:
      "The deposit transaction executed successfully on L2 and the funds or message have arrived there. Nothing further is required.",
    nextAction: null,
    nextActionChain: null,
    userActionNeeded: false,
    isTerminal: true,
  },
  "l2-failed-replayable": {
    status: "l2-failed-replayable",
    label: "Failed on L2, can be replayed",
    explanation:
      "The deposit reached L2 through the messenger or bridge but its L2 execution failed, for example by running out of gas. The failure is recorded on L2 and the deposit is not lost: replay it with more gas. Replay is safe to retry, because the messenger prevents a second credit if it has already succeeded.",
    nextAction: "replay",
    nextActionChain: "L2",
    userActionNeeded: true,
    isTerminal: false,
  },
  "l2-failed-final": {
    status: "l2-failed-final",
    label: "Failed on L2, final",
    explanation:
      "This portal-direct deposit failed when it executed on L2, and portal-direct deposits have no replay safety net, so the failure is final and cannot be retried as the same deposit. Check the L2 receipt before sending a new deposit.",
    nextAction: null,
    nextActionChain: null,
    userActionNeeded: false,
    isTerminal: true,
  },
};

/** True when the value is one of the five deposit statuses. */
export function isDepositStatus(value: unknown): value is DepositStatus {
  return (
    typeof value === "string" &&
    (DEPOSIT_STATUSES as readonly string[]).includes(value)
  );
}

/** Descriptive metadata for a deposit status. */
export function depositStageInfo(status: DepositStatus): DepositStageInfo {
  return DEPOSIT_STAGE_INFO[status];
}

/** Descriptive metadata for a deposit path. */
export function depositPathInfo(path: DepositPath): DepositPathInfo {
  return DEPOSIT_PATH_INFO[path];
}

/**
 * The failure status a deposit on this path lands in when its L2
 * execution fails: replayable via the messenger/bridge, final via
 * portal-direct.
 */
export function failedDepositStatus(
  path: DepositPath,
): "l2-failed-replayable" | "l2-failed-final" {
  return DEPOSIT_PATH_INFO[path].replayableOnFailure
    ? "l2-failed-replayable"
    : "l2-failed-final";
}

/** True when the user can act now (replay a failed deposit on L2). */
export function isDepositActionable(status: DepositStatus): boolean {
  return DEPOSIT_STAGE_INFO[status].userActionNeeded;
}

/**
 * The action the user should take next, or null while waiting for
 * chain state to advance or once the deposit is terminal.
 */
export function depositNextAction(status: DepositStatus): DepositAction | null {
  return DEPOSIT_STAGE_INFO[status].nextAction;
}

/** True once the deposit can change no further. */
export function isDepositTerminal(status: DepositStatus): boolean {
  return DEPOSIT_STAGE_INFO[status].isTerminal;
}

/**
 * What a fresh read of the L1 transaction shows, relative to the
 * hash originally submitted. Replacement and reorg are observations
 * about the L1 transaction, not deposit statuses of their own: the
 * deposit goes back to being read from whichever L1 transaction is
 * canonical, and any L2 hash derived from the old receipt's logs
 * must be discarded.
 */
export type DepositL1TxObservation =
  | "canonical"
  | "replaced"
  | "reorged-out";

/**
 * How a deposit's status changed between two reads.
 *
 * - `progress`: moved forward, but not yet terminal. Reaching
 *   `l2-failed-replayable` is progress of a sort: the deposit has
 *   arrived on L2 and now needs a replay, which the note flags via
 *   `userActionNeeded`.
 * - `completion`: this transition reached a terminal state,
 *   `l2-included` or `l2-failed-final`. The message says which;
 *   completion is not a synonym for success.
 * - `unchanged`: same status as the previous read (including
 *   staying terminal; `completion` is reserved for the transition
 *   into a terminal state, so a poller can announce it exactly
 *   once).
 * - `regression`: moved backwards, or an observation that cannot
 *   follow the previous one. The usual cause is the L1 transaction
 *   being replaced (speed-up or cancel, same nonce, different hash)
 *   or reorged out, which returns the deposit to `l1-pending` under
 *   the canonical hash. Callers must surface this and re-derive
 *   status from the canonical L1 receipt, never keep showing the
 *   old stage or an L2 hash derived from a non-canonical log.
 */
export type DepositTransitionKind =
  | "progress"
  | "completion"
  | "unchanged"
  | "regression";

export interface DepositTransitionNote {
  /** Branch on this for styling/alerting; do not parse `message`. */
  kind: DepositTransitionKind;
  previous: DepositStatus;
  current: DepositStatus;
  /** User-facing explanation of the change, stating no durations. */
  message: string;
  /**
   * True when the change is, or may be, explained by the L1
   * transaction being replaced or reorged out. The caller must
   * re-read status from the canonical L1 transaction (following a
   * replacement to its new hash) and discard any L2 hash derived
   * from the previous receipt.
   */
  l1ReplacementOrReorg: boolean;
  /** True when the current status needs a transaction from the user. */
  userActionNeeded: boolean;
}

/** Forward order of the non-terminal stages; terminals rank last. */
const STATUS_ORDER: Record<DepositStatus, number> = {
  "l1-pending": 0,
  "l1-confirmed-deriving": 1,
  "l2-failed-replayable": 2,
  "l2-included": 3,
  "l2-failed-final": 3,
};

export interface ClassifyDepositTransitionOptions {
  /**
   * What the latest L1 read shows about the originally submitted
   * transaction, when the caller knows it. Pass `replaced` or
   * `reorged-out` to have the note name that cause explicitly
   * instead of inferring it from the status change alone.
   */
  l1TxObservation?: DepositL1TxObservation;
}

/**
 * Explain the change between two status reads of the same deposit.
 *
 * Pure and descriptive only: it performs no chain reads, and both
 * statuses must come from chain state (see the module note).
 * Skipped stages between polls (for example `l1-pending` straight
 * to `l2-included`) count as ordinary progress or completion.
 */
export function classifyDepositTransition(
  previous: DepositStatus,
  current: DepositStatus,
  options: ClassifyDepositTransitionOptions = {},
): DepositTransitionNote {
  const currentInfo = DEPOSIT_STAGE_INFO[current];
  const previousLabel = DEPOSIT_STAGE_INFO[previous].label;
  const base = {
    previous,
    current,
    l1ReplacementOrReorg: false,
    userActionNeeded: isDepositActionable(current),
  };

  // An explicitly observed replacement or reorg restarts the deposit
  // under the canonical L1 transaction, whatever the statuses say.
  // The one exception is a deposit already read as terminal on L2:
  // that outcome stands, and the observation is about a stale hash.
  if (
    options.l1TxObservation !== undefined &&
    options.l1TxObservation !== "canonical" &&
    !DEPOSIT_STAGE_INFO[previous].isTerminal
  ) {
    const cause =
      options.l1TxObservation === "replaced"
        ? "The L1 transaction was replaced (for example sped up or cancelled under the same nonce), so it has a new hash"
        : "The L1 transaction was reorged out, so its earlier receipt no longer counts";
    return {
      ...base,
      kind: "regression",
      l1ReplacementOrReorg: true,
      message: `${cause}. This deposit must be read again from the canonical L1 transaction, and any L2 transaction derived from the old receipt should be discarded. Current stage: ${currentInfo.label.toLowerCase()}. ${currentInfo.explanation}`,
    };
  }

  if (previous === current) {
    return {
      ...base,
      kind: "unchanged",
      message: `No change: still ${currentInfo.label.toLowerCase()}. ${currentInfo.explanation}`,
    };
  }

  // A terminal deposit cannot move. Observing it elsewhere means a
  // stale or mismatched read (or, for a final failure, the wrong
  // deposit), never a real transition to act on.
  if (DEPOSIT_STAGE_INFO[previous].isTerminal) {
    return {
      ...base,
      kind: "regression",
      message: `This deposit was previously read as ${previousLabel.toLowerCase()}, which is final and cannot change. Refresh the status and check you are viewing the same deposit before taking any action.`,
    };
  }

  if (current === "l2-included") {
    return {
      ...base,
      kind: "completion",
      message:
        "Deposit included on L2. The funds or message have arrived there and nothing further is required.",
    };
  }

  if (current === "l2-failed-final") {
    // From a replayable failure this cannot be the same deposit
    // changing its mind: the path decides which failure state
    // applies, so one of the reads is for a different deposit.
    if (previous === "l2-failed-replayable") {
      return {
        ...base,
        kind: "regression",
        message:
          "This deposit was previously read as failed but replayable, which a portal-direct final failure cannot follow from. Refresh the status and check you are viewing the same deposit and the path it took before taking any action.",
      };
    }
    return {
      ...base,
      kind: "completion",
      message: `Deposit failed on L2 and the failure is final. ${currentInfo.explanation}`,
    };
  }

  if (STATUS_ORDER[current] > STATUS_ORDER[previous]) {
    return {
      ...base,
      kind: "progress",
      message: `Progress: ${previousLabel.toLowerCase()} to ${currentInfo.label.toLowerCase()}. ${currentInfo.explanation}`,
    };
  }

  // Backwards from here: back to L1 pending, or a replayable failure
  // apparently un-happening. Both point at the L1 side: a replaced
  // or reorged-out L1 transaction, or a stale read of one.
  return {
    ...base,
    kind: "regression",
    l1ReplacementOrReorg: true,
    message: `This deposit has moved back from ${previousLabel.toLowerCase()} to ${currentInfo.label.toLowerCase()}. This usually means the L1 transaction was replaced (sped up or cancelled) or reorged out, so read the deposit again from the canonical L1 transaction and discard any L2 transaction derived from the old receipt. ${currentInfo.explanation}`,
  };
}

/** Minimum buffer over an L2 gas estimate, in basis points (20%). */
export const MIN_DEPOSIT_GAS_BUFFER_BPS = 2000;

const BPS_DENOMINATOR = 10000n;

function requireNonNegativeBigInt(name: string, value: bigint): void {
  if (typeof value !== "bigint") {
    throw new Error(`${name} must be a bigint; got ${typeof value}.`);
  }
  if (value < 0n) {
    throw new Error(`${name} must not be negative; got ${value}.`);
  }
}

/**
 * Buffer an estimated L2 gas requirement into a `minGasLimit` for
 * the deposit, by at least 20% over the estimate.
 *
 * The estimate must come from simulating the L2 execution (or an
 * equivalent chain read); this helper only applies the buffer, it
 * does not estimate anything. An undersized `minGasLimit` is the
 * usual cause of a failed L2 execution, which is merely replayable
 * on the messenger/bridge path and final on the portal-direct path,
 * so the buffer has a floor: asking for less than 20% throws
 * rather than silently producing a risky limit. Arithmetic is
 * bigint throughout and rounds up, so the result is never below
 * the requested buffer however large the estimate.
 */
export function bufferedMinGasLimit(
  estimatedL2Gas: bigint,
  bufferBps: number = MIN_DEPOSIT_GAS_BUFFER_BPS,
): bigint {
  requireNonNegativeBigInt("estimatedL2Gas", estimatedL2Gas);
  if (estimatedL2Gas === 0n) {
    throw new Error(
      "estimatedL2Gas must be greater than zero: a deposit with no L2 gas cannot execute on L2.",
    );
  }
  if (!Number.isInteger(bufferBps) || bufferBps < MIN_DEPOSIT_GAS_BUFFER_BPS) {
    throw new Error(
      `bufferBps must be an integer of at least ${MIN_DEPOSIT_GAS_BUFFER_BPS} (a 20% buffer); got ${String(bufferBps)}.`,
    );
  }
  const scaled = estimatedL2Gas * (BPS_DENOMINATOR + BigInt(bufferBps));
  // Ceiling division: round up so the buffer is never shaved off.
  return (scaled + BPS_DENOMINATOR - 1n) / BPS_DENOMINATOR;
}

export interface DepositL1CostQuoteInput {
  /** Wei sent with the deposit; this is the amount arriving on L2. */
  valueWei: bigint;
  /**
   * Gas units the L1 transaction itself consumes, from simulating
   * the L1 call. Excludes the burned gas below.
   */
  l1GasUnits: bigint;
  /**
   * L1 gas units the portal burns to charge for L2 execution, as
   * estimated from chain state or simulation for the chosen
   * `minGasLimit`. The burn is dynamic, so it is an input here,
   * never a constant this module invents.
   */
  burnedGasUnits: bigint;
  /**
   * Worst-case L1 gas price the caller is willing to pay, in wei
   * per gas unit (for example the transaction's max fee per gas),
   * read from current L1 conditions. Never hard-coded here.
   */
  maxFeePerGasWei: bigint;
}

export interface DepositL1CostQuote {
  /** Wei sent with the deposit; the amount arriving on L2. */
  valueWei: bigint;
  /** L1 gas units for the transaction itself. */
  l1GasUnits: bigint;
  /** L1 gas units burned to charge for L2 execution. */
  burnedGasUnits: bigint;
  /** `l1GasUnits + burnedGasUnits`. */
  totalGasUnits: bigint;
  /** The gas price the quote was computed at, echoed for display. */
  maxFeePerGasWei: bigint;
  /** Worst-case cost of the L1 transaction's own gas, in wei. */
  l1GasCostWei: bigint;
  /** Worst-case cost of the burned gas, in wei. */
  burnedGasCostWei: bigint;
  /** `l1GasCostWei + burnedGasCostWei`. */
  totalGasCostWei: bigint;
  /**
   * Worst-case total L1 spend: `valueWei + totalGasCostWei`. This
   * is the balance the sender needs on L1 before signing, and the
   * number to show before asking for a signature, so an
   * insufficient L1 balance surfaces in the UI rather than as an
   * on-chain revert.
   */
  totalL1SpendWei: bigint;
}

/**
 * Quote the worst-case total L1 cost of a deposit from caller-
 * supplied, chain-read inputs: the value sent plus L1 gas,
 * including the gas the portal burns to charge for L2 execution.
 *
 * Pure arithmetic only. It reads no chain state and hard-codes no
 * gas price, gas amount or burn rate: every input must come from
 * simulation or current L1 conditions, and the quote is only as
 * current as those inputs.
 */
export function quoteDepositL1Cost(
  input: DepositL1CostQuoteInput,
): DepositL1CostQuote {
  requireNonNegativeBigInt("valueWei", input.valueWei);
  requireNonNegativeBigInt("l1GasUnits", input.l1GasUnits);
  requireNonNegativeBigInt("burnedGasUnits", input.burnedGasUnits);
  requireNonNegativeBigInt("maxFeePerGasWei", input.maxFeePerGasWei);
  if (input.l1GasUnits === 0n) {
    throw new Error(
      "l1GasUnits must be greater than zero: every L1 transaction consumes gas.",
    );
  }

  const totalGasUnits = input.l1GasUnits + input.burnedGasUnits;
  const l1GasCostWei = input.l1GasUnits * input.maxFeePerGasWei;
  const burnedGasCostWei = input.burnedGasUnits * input.maxFeePerGasWei;
  const totalGasCostWei = l1GasCostWei + burnedGasCostWei;

  return {
    valueWei: input.valueWei,
    l1GasUnits: input.l1GasUnits,
    burnedGasUnits: input.burnedGasUnits,
    totalGasUnits,
    maxFeePerGasWei: input.maxFeePerGasWei,
    l1GasCostWei,
    burnedGasCostWei,
    totalGasCostWei,
    totalL1SpendWei: input.valueWei + totalGasCostWei,
  };
}
