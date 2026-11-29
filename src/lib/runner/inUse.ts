/**
 * Which leaf the 「使用中」 badge may show.
 *
 * Idle and focus reads talk to the controller the app is already connected to.
 * A test's own switch must not become that badge: an in-flight idle read is
 * dropped once the test bumps the epoch, and a read taken while the test owns
 * the selector is dropped even if it finishes after the epoch matches.
 */
import type { SelectorSnapshot } from "../mihomo";
import type { RunnerHooks } from "./types";

/** Local controller only. Often enough to catch a switch in Verge or FlClash. */
export const IN_USE_POLL_MS = 5000;

/**
 * Apply an idle/focus read only when no test owns the selector and the read
 * started in the current epoch. Starting a test bumps the epoch, so a read
 * already in flight cannot write the probe node — including after the test ends.
 */
export function acceptIdleInUseRead(
  running: boolean,
  readEpoch: number,
  epoch: number,
): boolean {
  return !running && readEpoch === epoch;
}

/**
 * Traffic leaf carried on a test-start snapshot.
 * `undefined` means this snapshot has no resolved leaf (read failed, or a
 * hand-built snapshot that only stored the group `now`).
 */
export function snapshotTrafficLeaf(
  snap: SelectorSnapshot | null | undefined,
): string | null | undefined {
  if (!snap || !Object.prototype.hasOwnProperty.call(snap, "leaf")) return undefined;
  return snap.leaf ?? null;
}

/** Tell the UI the user's traffic leaf. No-op when the snapshot has no leaf. */
export function publishTrafficLeaf(
  hooks: Pick<RunnerHooks, "onInUseLeaf">,
  snap: SelectorSnapshot | null | undefined,
): string | null | undefined {
  const leaf = snapshotTrafficLeaf(snap);
  if (leaf !== undefined) hooks.onInUseLeaf?.(leaf);
  return leaf;
}
