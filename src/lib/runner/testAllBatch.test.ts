import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionState, ProxyNode } from "../mihomo";
import type { NodeScoreResult } from "../score";
import type { RunnerHooks } from "./types";
import { DELAY_PROBE_FAILURE_REASON, PROBE_BATCH_INCOMPLETE } from "./delayBatch";
import { loadCachedResults, saveCachedScores } from "./resultCache";

const h = vi.hoisted(() => ({
  runNodeDiagnostics: vi.fn(),
  resolveSelectorSnapshot: vi.fn(),
  findSelectorGroup: vi.fn(),
  switchProxy: vi.fn(),
  restoreProxy: vi.fn(),
  probeDelayDetail: vi.fn(),
  refreshClashMode: vi.fn(),
}));

vi.mock("../egress", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../egress")>()),
  runNodeDiagnostics: h.runNodeDiagnostics,
}));

vi.mock("../mihomo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../mihomo")>()),
  resolveSelectorSnapshot: h.resolveSelectorSnapshot,
  findSelectorGroup: h.findSelectorGroup,
  switchProxy: h.switchProxy,
  restoreProxy: h.restoreProxy,
  probeDelayDetail: h.probeDelayDetail,
  refreshClashMode: h.refreshClashMode,
}));

const { testAll } = await import("./testAll");

const MAIN = "节点选择";

function connection(): ConnectionState {
  return {
    status: "connected",
    message: "已连上",
    config: {
      host: "127.0.0.1",
      port: 9097,
      secret: "",
      mixedPort: 7897,
      source: "test",
      sockPath: null,
      mode: "rule",
    },
    currentProxy: "HK 01",
    usingMock: false,
  };
}

const node = (name: string): ProxyNode => ({
  name,
  type: "Hysteria2",
  region: "未知",
  raw: { name, type: "Hysteria2" },
});

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    key(i: number) {
      return [...map.keys()][i] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
  };
}

function goodScore(nodeName: string): NodeScoreResult {
  return {
    nodeName,
    stars: 4,
    totalScore: 80,
    blurb: "能用",
    breakdown: [],
    cards: [],
    ranAt: "2026-12-01T02:00:00.000Z",
  };
}

function hooks() {
  const scores: NodeScoreResult[] = [];
  const hints: Array<string | null> = [];
  const api: RunnerHooks = {
    onProgress: () => {},
    onNodeCards: () => {},
    onUpsertScore: (score) => {
      scores.push(score);
      saveCachedScores("verge", [score]);
    },
    onScores: (list) => {
      if (list.length > 0) saveCachedScores("verge", list);
    },
    onHint: (message) => {
      hints.push(message);
    },
    onRestoreError: () => {},
  };
  return { api, scores, hints };
}

describe("测全部：整批延迟探测失败不写入节点评分", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<string, unknown>).__TEST_STORAGE__ = true;
    Object.defineProperty(globalThis, "localStorage", {
      value: makeStorage(),
      configurable: true,
      writable: true,
    });
    h.runNodeDiagnostics.mockResolvedValue({
      ranAt: "2026-12-09T02:00:00.000Z",
      cards: [],
      exitIp: null,
      note: "",
    });
    h.resolveSelectorSnapshot.mockResolvedValue({ group: MAIN, now: "HK 01" });
    h.findSelectorGroup.mockResolvedValue(MAIN);
    h.switchProxy.mockResolvedValue(true);
    h.restoreProxy.mockResolvedValue(true);
    h.refreshClashMode.mockImplementation(async (config: { mode?: string }) => config.mode);
    h.probeDelayDetail.mockResolvedValue({ delay: 80, failure: null });
  });

  const names = ["HK 01", "JP 01", "US 01"];

  async function run(nodes = names.map(node)) {
    const bag = hooks();
    const ok = await testAll(
      {
        connection: connection(),
        nodes,
        forceMock: false,
        mixedPort: 7897,
        ensureGate: async () => ({ ok: true, message: "ok" }),
        shouldAbort: () => false,
      },
      bag.api,
    );
    return { ok, bag };
  }

  it("does not cache or mark nodes unavailable when every controller request fails", async () => {
    saveCachedScores("verge", [goodScore("HK 01")], new Date().toISOString());
    h.probeDelayDetail.mockResolvedValue({ delay: null, failure: "controller" });
    const { ok, bag } = await run();
    expect(ok).toBe(false);
    expect(bag.scores.some((s) => s.blurb === DELAY_PROBE_FAILURE_REASON)).toBe(false);
    expect(bag.hints[bag.hints.length - 1]).toBe(PROBE_BATCH_INCOMPLETE);
    expect(h.runNodeDiagnostics).not.toHaveBeenCalled();
    const loaded = loadCachedResults("verge", names, Date.now() + 1000);
    expect(loaded?.scores.map((s) => s.nodeName)).toEqual(["HK 01"]);
    expect(loaded?.scores[0]?.stars).toBe(4);
  });

  it("does not cache a whole batch of node failures that finish immediately", async () => {
    h.probeDelayDetail.mockResolvedValue({ delay: null, failure: "node" });
    const { ok, bag } = await run();
    expect(ok).toBe(false);
    expect(bag.scores).toEqual([]);
    expect(bag.hints[bag.hints.length - 1]).toBe(PROBE_BATCH_INCOMPLETE);
    expect(loadCachedResults("verge", names, Date.now() + 1000)).toBeNull();
  });

  it("records one node's own probe failure and still tests the nodes that answered", async () => {
    h.probeDelayDetail.mockImplementation(async (_config: unknown, name: string) => {
      if (name === "JP 01") return { delay: null, failure: "node" };
      return { delay: 40, failure: null };
    });
    const { ok, bag } = await run();
    expect(ok).toBe(true);
    const dead = bag.scores.find((s) => s.nodeName === "JP 01");
    expect(dead?.stars).toBe("unavailable");
    expect(dead?.delayProbe).toBe("node");
    expect(dead?.blurb).toBe(DELAY_PROBE_FAILURE_REASON);
    expect(h.runNodeDiagnostics).toHaveBeenCalledTimes(2);
    const loaded = loadCachedResults("verge", names, Date.now() + 1000);
    expect(loaded?.scores.find((s) => s.nodeName === "JP 01")?.delayProbe).toBe("node");
    expect(loaded?.discardedDelayBatchAt ?? null).toBeNull();
  });

  it("leaves a controller failure untested when other nodes respond", async () => {
    h.probeDelayDetail.mockImplementation(async (_config: unknown, name: string) => {
      if (name === "US 01") return { delay: null, failure: "controller" };
      return { delay: 55, failure: null };
    });
    const { ok, bag } = await run();
    expect(ok).toBe(true);
    expect(bag.scores.some((s) => s.nodeName === "US 01")).toBe(false);
    expect(bag.hints[bag.hints.length - 1]).toBeNull();
    expect(h.runNodeDiagnostics).toHaveBeenCalledTimes(2);
    const loaded = loadCachedResults("verge", names, Date.now() + 1000);
    expect(loaded?.scores.map((s) => s.nodeName)).not.toContain("US 01");
  });
});
