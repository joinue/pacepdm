/**
 * The lifecycle state names the app gives meaning to.
 *
 * A workspace's lifecycle is configurable, but the freeze on a released file,
 * supplier links and the released version all hang off the state *named*
 * "Released" (and "Obsolete", and "WIP" for a reopen). That matching used to
 * be written out as a string literal wherever it was needed. New code asks
 * here instead, so the day the states are matched by something sturdier than
 * their name (docs/plans/functional-audit.md, "Still open — Vault") there is
 * one place to change.
 *
 * No imports: safe in client components.
 */

export const RELEASED_STATE = "Released";
export const OBSOLETE_STATE = "Obsolete";
/** The state a released file returns to when it is reopened for its next revision. */
export const WORK_IN_PROGRESS_STATE = "WIP";

/** The state whose version is the one to build from. */
export function isReleasedState(name: string | null | undefined): boolean {
  return name === RELEASED_STATE;
}

/** Withdrawn: not to be built from, and no way back in the seeded lifecycle. */
export function isObsoleteState(name: string | null | undefined): boolean {
  return name === OBSOLETE_STATE;
}

/**
 * True for the transition that reopens a released file: out of Released, into
 * work in progress. It starts the next revision.
 */
export function isReopenTransition(fromState: string, toState: string): boolean {
  return isReleasedState(fromState) && toState === WORK_IN_PROGRESS_STATE;
}

/**
 * Every lifecycle of the workspace, with its states. A page whose filter
 * lists the states preloads this, and `useLifecycleStateNames` fetches it.
 */
export const LIFECYCLES_URL = "/api/lifecycle";
