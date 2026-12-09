import { describe, expect, it } from "vitest";
import { BATCH_PROBE_FAILURE_WINDOW_MS, shouldDiscardProbeBatch } from "./delayBatch";

const t0 = 1_700_000_000_000;

describe("shouldDiscardProbeBatch", () => {
  it("discards a whole batch of controller failures even when they are slow", () => {
    expect(
      shouldDiscardProbeBatch([
        { delay: null, failure: "controller", startedAt: t0, finishedAt: t0 + 20_000 },
        { delay: null, failure: "controller", startedAt: t0, finishedAt: t0 + 21_000 },
      ]),
    ).toBe(true);
    expect(
      shouldDiscardProbeBatch([
        { delay: null, failure: "controller", startedAt: t0, finishedAt: t0 + 20_000 },
      ]),
    ).toBe(true);
  });

  it("discards node failures only when the whole batch finishes inside the short window", () => {
    expect(
      shouldDiscardProbeBatch([
        { delay: null, failure: "node", startedAt: t0, finishedAt: t0 + 200 },
        { delay: null, failure: "node", startedAt: t0 + 10, finishedAt: t0 + 400 },
      ]),
    ).toBe(true);
    expect(
      shouldDiscardProbeBatch([
        { delay: null, failure: "node", startedAt: t0, finishedAt: t0 + BATCH_PROBE_FAILURE_WINDOW_MS },
        { delay: null, failure: "node", startedAt: t0, finishedAt: t0 + 100 },
      ]),
    ).toBe(true);
    expect(
      shouldDiscardProbeBatch([
        { delay: null, failure: "node", startedAt: t0, finishedAt: t0 + BATCH_PROBE_FAILURE_WINDOW_MS + 1 },
        { delay: null, failure: "node", startedAt: t0, finishedAt: t0 + 10_000 },
      ]),
    ).toBe(false);
  });

  it("keeps a single node's own probe failure and any batch that measured a delay", () => {
    expect(
      shouldDiscardProbeBatch([
        { delay: null, failure: "node", startedAt: t0, finishedAt: t0 + 100 },
      ]),
    ).toBe(false);
    expect(
      shouldDiscardProbeBatch([
        { delay: 80, failure: null, startedAt: t0, finishedAt: t0 + 100 },
        { delay: null, failure: "controller", startedAt: t0, finishedAt: t0 + 100 },
      ]),
    ).toBe(false);
    expect(
      shouldDiscardProbeBatch([
        { delay: null, failure: "controller", skipped: true, startedAt: 0, finishedAt: 0 },
      ]),
    ).toBe(false);
  });
});
