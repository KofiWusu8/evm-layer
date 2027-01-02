/**
 * Withdrawal lifecycle types for evm-layer (L2 to L1).
 *
 * Types and descriptive metadata only: this module performs no chain
 * reads and sends no transactions. A withdrawal's status must be read
 * from chain state (for example via viem's `getWithdrawalStatus` in
 * `viem/op-stack`, whose return values these strings mirror exactly),
 * never derived from a hard-coded countdown from initiation. Disputed
 * proposals can extend the wait beyond the configured challenge
 * period, so only chain state knows when proving or finalizing is
 * actually possible.
 *
 * The prove and finalize steps are transactions on Layer 1
 * (Ethereum Sepolia in the testnet phase) and need L1 ETH for gas.
 * A user holding only L2 funds cannot complete them, so callers
 * should surface that requirement before a withdrawal is initiated.
 *
 * Nothing is deployed yet; the chain-reading helpers that produce
 * these statuses are planned for Phase 4.
 */

/**
 * The five withdrawal states, mirroring viem's `getWithdrawalStatus`
 * return values so SDK, bridge UI and docs share one vocabulary.
 * Note the `finalize` spelling matches viem exactly.
 */
export type WithdrawalStatus =
  | "waiting-to-prove"
  | "ready-to-prove"
  | "waiting-to-finalize"
  | "ready-to-finalize"
  | "finalized";

/** All withdrawal statuses in lifecycle order. */
export const WITHDRAWAL_STATUSES: readonly WithdrawalStatus[] = [
  "waiting-to-prove",
  "ready-to-prove",
  "waiting-to-finalize",
  "ready-to-finalize",
  "finalized",
];

/** The user action a status is waiting on, if any. */
export type WithdrawalAction = "prove" | "finalize";

/** Which chain the next action is submitted on, if any. */
export type WithdrawalActionChain = "L1" | "L2";

export interface WithdrawalStageInfo {
  /** The status this entry describes. */
  status: WithdrawalStatus;
  /** Short human-readable label for UI timelines. */
  label: string;
  /** What happens next, in plain language. */
  description: string;
  /** The action the user can take now, or null while waiting/done. */
  nextAction: WithdrawalAction | null;
  /** Chain the next action is submitted on, or null if none. */
  nextActionChain: WithdrawalActionChain | null;
  /** True when progress needs a transaction from the user now. */
  userActionNeeded: boolean;
  /** True once the withdrawal is complete and nothing remains. */
  isTerminal: boolean;
}

/**
 * Descriptive metadata for each withdrawal stage. Wording is generic
 * on purpose: it states no durations, because prove-readiness depends
 * on the proposer and the finalization wait on the configured
 * challenge period and any dispute, all read from chain state.
 */
export const WITHDRAWAL_STAGE_INFO: Record<WithdrawalStatus, WithdrawalStageInfo> = {
  "waiting-to-prove": {
    status: "waiting-to-prove",
    label: "Waiting to prove",
    description:
      "The withdrawal is initiated on L2. Wait for a state proposal covering it to be posted to L1 before it can be proven.",
    nextAction: null,
    nextActionChain: null,
    userActionNeeded: false,
    isTerminal: false,
  },
  "ready-to-prove": {
    status: "ready-to-prove",
    label: "Ready to prove",
    description:
      "A state proposal covering the withdrawal is available. Prove the withdrawal on L1; the challenge period runs from proving, so prove as soon as this stage is reached. Proving needs L1 ETH for gas.",
    nextAction: "prove",
    nextActionChain: "L1",
    userActionNeeded: true,
    isTerminal: false,
  },
  "waiting-to-finalize": {
    status: "waiting-to-finalize",
    label: "Waiting to finalize",
    description:
      "The withdrawal is proven on L1. Wait for the challenge period to elapse; a disputed proposal can extend this wait, so readiness must be read from chain state.",
    nextAction: null,
    nextActionChain: null,
    userActionNeeded: false,
    isTerminal: false,
  },
  "ready-to-finalize": {
    status: "ready-to-finalize",
    label: "Ready to finalize",
    description:
      "The challenge period has elapsed. Finalize the withdrawal on L1 to release the funds there. Finalizing needs L1 ETH for gas.",
    nextAction: "finalize",
    nextActionChain: "L1",
    userActionNeeded: true,
    isTerminal: false,
  },
  finalized: {
    status: "finalized",
    label: "Finalized",
    description:
      "The withdrawal is finalized on L1 and the funds are available there. Nothing further is required.",
    nextAction: null,
    nextActionChain: null,
    userActionNeeded: false,
    isTerminal: true,
  },
};

/** True when the value is one of the five withdrawal statuses. */
export function isWithdrawalStatus(value: unknown): value is WithdrawalStatus {
  return (
    typeof value === "string" &&
    (WITHDRAWAL_STATUSES as readonly string[]).includes(value)
  );
}

/** Descriptive metadata for a withdrawal status. */
export function withdrawalStageInfo(status: WithdrawalStatus): WithdrawalStageInfo {
  return WITHDRAWAL_STAGE_INFO[status];
}

/** True when the user can act now (prove or finalize on L1). */
export function isActionable(status: WithdrawalStatus): boolean {
  return WITHDRAWAL_STAGE_INFO[status].userActionNeeded;
}

/**
 * The action the user should take next, or null while waiting for
 * chain state to advance or once finalized.
 */
export function nextAction(status: WithdrawalStatus): WithdrawalAction | null {
  return WITHDRAWAL_STAGE_INFO[status].nextAction;
}

/** True once the withdrawal is finalized and complete. */
export function isFinalized(status: WithdrawalStatus): boolean {
  return WITHDRAWAL_STAGE_INFO[status].isTerminal;
}

/**
 * How a withdrawal's status changed between two reads.
 *
 * - `progress`: moved forward, but not yet finalized.
 * - `completed`: this transition reached `finalized`.
 * - `unchanged`: same status as the previous read (including staying
 *   `finalized`; `completed` is reserved for the transition into it,
 *   so a poller can announce completion exactly once).
 * - `regression`: moved backwards. Withdrawal status is not monotonic:
 *   a proof can stop counting, for example when the dispute game it
 *   was proven against is invalidated or an upgrade changes which
 *   games the portal accepts, returning the withdrawal to
 *   `ready-to-prove`. Callers must surface this, never hide it or
 *   present it as an error.
 */
export type WithdrawalTransitionKind =
  | "progress"
  | "completed"
  | "unchanged"
  | "regression";

export interface WithdrawalTransitionNote {
  /** Branch on this for styling/alerting; do not parse `message`. */
  kind: WithdrawalTransitionKind;
  previous: WithdrawalStatus;
  current: WithdrawalStatus;
  /** User-facing explanation of the change, stating no durations. */
  message: string;
  /**
   * True when the earlier proof no longer counts and the withdrawal
   * must be proven again on L1 (the challenge period then restarts
   * from the new proof). Lets a UI keep the invalidated proof visible
   * in the step history instead of silently rewinding the timeline.
   */
  proofInvalidated: boolean;
  /** True when the current status needs a transaction from the user. */
  userActionNeeded: boolean;
}

const STATUS_ORDER: Record<WithdrawalStatus, number> = Object.fromEntries(
  WITHDRAWAL_STATUSES.map((status, index) => [status, index]),
) as Record<WithdrawalStatus, number>;

/**
 * Explain the change between two status reads of the same withdrawal.
 *
 * Pure and descriptive only: it performs no chain reads, and both
 * statuses must come from chain state (see the module note). It
 * states no durations, because proof maturity and dispute game
 * finality delays are read onchain and can change mid-withdrawal.
 * Skipped stages between polls (for example `waiting-to-prove`
 * straight to `waiting-to-finalize`) count as ordinary progress.
 */
export function statusTransitionNote(
  previous: WithdrawalStatus,
  current: WithdrawalStatus,
): WithdrawalTransitionNote {
  const base = {
    previous,
    current,
    proofInvalidated: false,
    userActionNeeded: isActionable(current),
  };
  const previousLabel = WITHDRAWAL_STAGE_INFO[previous].label;
  const currentInfo = WITHDRAWAL_STAGE_INFO[current];

  if (previous === current) {
    return {
      ...base,
      kind: "unchanged",
      message: `No change: still ${currentInfo.label.toLowerCase()}. ${currentInfo.description}`,
    };
  }

  if (current === "finalized") {
    return {
      ...base,
      kind: "completed",
      message:
        "Withdrawal finalized on L1. The funds are available there and nothing further is required.",
    };
  }

  if (STATUS_ORDER[current] > STATUS_ORDER[previous]) {
    return {
      ...base,
      kind: "progress",
      message: `Progress: ${previousLabel.toLowerCase()} to ${currentInfo.label.toLowerCase()}. ${currentInfo.description}`,
    };
  }

  // Backwards from here. A finalized withdrawal cannot regress on
  // chain, so that observation means a stale or mismatched read.
  if (previous === "finalized") {
    return {
      ...base,
      kind: "regression",
      message:
        "This withdrawal was previously read as finalized, which cannot be undone on L1. Refresh the status and check you are viewing the same withdrawal before taking any action.",
    };
  }

  const wasProven =
    previous === "waiting-to-finalize" || previous === "ready-to-finalize";

  if (wasProven && current === "ready-to-prove") {
    return {
      ...base,
      kind: "regression",
      proofInvalidated: true,
      message:
        "The earlier proof no longer counts, so this withdrawal must be proven again on L1. This can happen if the dispute game it was proven against is invalidated or an upgrade changes which games are accepted. Your funds are safe and the withdrawal has not been lost, but the challenge period restarts from the new proof, and proving again needs L1 ETH for gas. Prove as soon as you can.",
    };
  }

  if (wasProven && current === "waiting-to-prove") {
    return {
      ...base,
      kind: "regression",
      proofInvalidated: true,
      message:
        "The earlier proof no longer counts, and no state proposal covering this withdrawal is currently available to prove against. Your funds are safe and the withdrawal has not been lost. Wait for a covering proposal, then prove again on L1; the challenge period restarts from the new proof, and proving again needs L1 ETH for gas.",
    };
  }

  return {
    ...base,
    kind: "regression",
    message: `This withdrawal has moved back from ${previousLabel.toLowerCase()} to ${currentInfo.label.toLowerCase()}. The withdrawal itself has not been lost; follow the current stage. ${currentInfo.description}`,
  };
}
