import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionState, ProxyNode } from "../mihomo";
import type { RunnerHooks } from "./types";

const h = vi.hoisted(() => {
  const probeDelay = vi.fn();
  const probeDelayDetail = vi.fn(async (...args: unknown[]) => {
    const value = await probeDelay(...args);
    if (value && typeof value === "object" && "failure" in value) return value;
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      return { delay: value, failure: null };
    }
    return { delay: null, failure: "node" };
  });
  return {
    runNodeDiagnostics: vi.fn(),
    resolveSelectorSnapshot: vi.fn(),
    findSelectorGroup: vi.fn(),
    switchProxy: vi.fn(),
    restoreProxy: vi.fn(),
    probeDelay,
    probeDelayDetail,
    confirmTrafficLeaf: vi.fn(),
    refreshClashMode: vi.fn(),
  };
});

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
  probeDelay: h.probeDelay,
  probeDelayDetail: h.probeDelayDetail,
  confirmTrafficLeaf: h.confirmTrafficLeaf,
  refreshClashMode: h.refreshClashMode,
}));

const { testAll } = await import("./testAll");
const { testOne } = await import("./testOne");

const STALE = "香港高速3-HK17";
const LIVE = "香港高速3-美国82 gemini";
const OTHER = "香港高速3-HK21";
const MAIN = "😣 节点选择";
const CHILD = "🇭🇰 香港节点";

function connection(): ConnectionState {
  return {
    status: "connected",
    message: "已连上",
    config: {
      host: "127.0.0.1",
      port: 9090,
      secret: "",
      mixedPort: 7897,
      source: "test",
      sockPath: null,
      mode: "rule",
    },
    currentProxy: STALE,
    usingMock: false,
  };
}

const node = (name: string): ProxyNode => ({
  name,
  type: "Hysteria2",
  region: "未知",
  raw: { name, type: "Hysteria2" },
});

function bag() {
  const leaves: Array<string | null> = [];
  const api: RunnerHooks = {
    onProgress: () => {},
    onNodeCards: () => {},
    onHint: () => {},
    onGate: () => {},
    onRestoreError: () => {},
    onInUseLeaf: (leaf) => {
      leaves.push(leaf);
    },
  };
  return { api, leaves };
}

describe("使用中徽标跟测试开始时的流量叶子，不跟探针节点", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete (globalThis as { window?: unknown }).window;
    h.runNodeDiagnostics.mockResolvedValue({
      ranAt: "2026-11-16T00:00:00.000Z",
      cards: [],
      exitIp: { ip: "1.1.1.1" },
      note: "",
    });
    h.resolveSelectorSnapshot.mockResolvedValue({
      group: MAIN,
      now: CHILD,
      leaf: LIVE,
    });
    h.findSelectorGroup.mockResolvedValue(MAIN);
    h.switchProxy.mockResolvedValue(true);
    h.restoreProxy.mockResolvedValue(true);
    h.probeDelay.mockResolvedValue(80);
    h.confirmTrafficLeaf.mockResolvedValue(false);
    h.refreshClashMode.mockImplementation(async (config: { mode?: string }) => config.mode);
  });

  it("测单个：先公布流量叶子，再切换；切回成功后再公布同一次叶子", async () => {
    const events: string[] = [];
    h.switchProxy.mockImplementation(async (_config, _group, name: string) => {
      events.push(`switch:${name}`);
      return true;
    });
    h.restoreProxy.mockImplementation(async () => {
      events.push("restore");
      return true;
    });
    const { api, leaves } = bag();
    api.onInUseLeaf = (leaf) => {
      leaves.push(leaf);
      events.push(`leaf:${String(leaf)}`);
    };

    const ok = await testOne(
      {
        node: node(OTHER),
        connection: connection(),
        forceMock: false,
        mixedPort: 7897,
        ensureGate: async () => ({ ok: true, message: "ok" }),
      },
      api,
    );

    expect(ok).toBe(true);
    expect(events).toEqual([`leaf:${LIVE}`, `switch:${OTHER}`, "restore", `leaf:${LIVE}`]);
    expect(leaves).not.toContain(OTHER);
    expect(leaves).not.toContain(CHILD);
    expect(leaves).not.toContain(STALE);
  });

  it("测全部：深测从实时叶子开始，而不是从过期的 currentProxy 开始", async () => {
    const switched: string[] = [];
    h.switchProxy.mockImplementation(async (_config, _group, name: string) => {
      switched.push(name);
      return true;
    });
    const { api, leaves } = bag();

    const ok = await testAll(
      {
        connection: connection(),
        nodes: [node(STALE), node(OTHER), node(LIVE)],
        forceMock: false,
        mixedPort: 7897,
        ensureGate: async () => ({ ok: true, message: "ok" }),
        shouldAbort: () => false,
      },
      api,
    );

    expect(ok).toBe(true);
    expect(switched).toEqual([LIVE, STALE, OTHER]);
    expect(leaves[0]).toBe(LIVE);
    expect(leaves[leaves.length - 1]).toBe(LIVE);
    expect(leaves).not.toContain(STALE);
    expect(leaves).not.toContain(OTHER);
  });

  it("切回失败时不再把探针节点写成使用中", async () => {
    h.restoreProxy.mockResolvedValue(false);
    const { api, leaves } = bag();
    const ok = await testOne(
      {
        node: node(OTHER),
        connection: connection(),
        forceMock: false,
        mixedPort: 7897,
        ensureGate: async () => ({ ok: true, message: "ok" }),
      },
      api,
    );
    expect(ok).toBe(true);
    expect(leaves).toEqual([LIVE]);
  });

  it("直连模式没有流量叶子", async () => {
    const { api, leaves } = bag();
    const conn = connection();
    conn.config = { ...conn.config!, mode: "direct" };
    const ok = await testOne(
      {
        node: node(OTHER),
        connection: conn,
        forceMock: false,
        mixedPort: 7897,
        ensureGate: async () => ({ ok: true, message: "ok" }),
      },
      api,
    );
    expect(ok).toBe(false);
    expect(h.switchProxy).not.toHaveBeenCalled();
    expect(leaves).toEqual([null]);
  });

  it("快照没有解析出叶子时，测全部仍按原来的 currentProxy 排第一个", async () => {
    h.resolveSelectorSnapshot.mockResolvedValue({ group: MAIN, now: STALE });
    const switched: string[] = [];
    h.switchProxy.mockImplementation(async (_config, _group, name: string) => {
      switched.push(name);
      return true;
    });
    const { api, leaves } = bag();
    await testAll(
      {
        connection: connection(),
        nodes: [node(OTHER), node(STALE), node(LIVE)],
        forceMock: false,
        mixedPort: 7897,
        ensureGate: async () => ({ ok: true, message: "ok" }),
        shouldAbort: () => false,
      },
      api,
    );
    expect(switched[0]).toBe(STALE);
    expect(leaves).toEqual([]);
  });
});
