import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ControllerConfig } from "./types";

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: h.invoke,
}));

import { readInUseLeaf, resolveSelectorSnapshot } from "./client";

const HK = "HK-1";
const US = "US-1";
const MAIN = "🚀 节点选择";
const CHILD = "🇭🇰 香港节点";

const config = (): ControllerConfig => ({
  host: "127.0.0.1",
  port: 9090,
  secret: "s",
  mixedPort: 7897,
  source: "test",
  sockPath: null,
  mode: "rule",
});

function proxiesBody(nowChild = HK): string {
  return JSON.stringify({
    proxies: {
      GLOBAL: {
        name: "GLOBAL",
        type: "Selector",
        now: US,
        all: ["DIRECT", HK, US],
      },
      [MAIN]: {
        name: MAIN,
        type: "Selector",
        now: CHILD,
        all: [CHILD],
      },
      [CHILD]: {
        name: CHILD,
        type: "Selector",
        now: nowChild,
        all: [HK, US],
      },
      [HK]: { name: HK, type: "Vmess" },
      [US]: { name: US, type: "Vmess" },
      DIRECT: { name: "DIRECT", type: "Direct" },
    },
  });
}

describe("readInUseLeaf / 测试开始快照", () => {
  beforeEach(() => {
    h.invoke.mockReset();
    (globalThis as unknown as { window?: Record<string, unknown> }).window = {
      __TAURI_INTERNALS__: {},
    };
  });

  it("规则模式下徽标是主选择组跟到底的叶子，不是 GLOBAL，也不是子组名", async () => {
    h.invoke.mockImplementation(async (cmd: string, args: { req: { host: string; port: number; path?: string } }) => {
      expect(args.req.host).toBe("127.0.0.1");
      expect(args.req.port).toBe(9090);
      if (cmd === "mihomo_http" && args.req.path === "/configs") {
        return { status: 200, body: JSON.stringify({ mode: "rule", "mixed-port": 7897 }) };
      }
      if (cmd === "mihomo_list_nodes") {
        return {
          status: 200,
          error: null,
          unauthorized: false,
          nodes: [
            { name: HK, type: "Vmess" },
            { name: US, type: "Vmess" },
          ],
          groups: [
            { name: "GLOBAL", type: "Selector", now: US, all: ["DIRECT", HK, US] },
            { name: MAIN, type: "Selector", now: CHILD, all: [CHILD] },
            { name: CHILD, type: "Selector", now: HK, all: [HK, US] },
          ],
        };
      }
      throw new Error(`${cmd} ${args.req.path ?? ""}`);
    });

    await expect(readInUseLeaf(config())).resolves.toEqual({ ok: true, leaf: HK });
  });

  it("控制器读失败时不把叶子判成空", async () => {
    h.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "mihomo_http") {
        return { status: 200, body: JSON.stringify({ mode: "rule", "mixed-port": 7897 }) };
      }
      if (cmd === "mihomo_list_nodes") {
        throw new Error("controller down");
      }
      throw new Error(cmd);
    });
    await expect(readInUseLeaf(config())).resolves.toEqual({ ok: false });
  });

  it("主选择组停在 DIRECT 时叶子是 null", async () => {
    h.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "mihomo_http") {
        return { status: 200, body: JSON.stringify({ mode: "rule", "mixed-port": 7897 }) };
      }
      if (cmd === "mihomo_list_nodes") {
        return {
          status: 200,
          error: null,
          unauthorized: false,
          nodes: [{ name: HK, type: "Vmess" }],
          groups: [
            { name: MAIN, type: "Selector", now: "DIRECT", all: ["DIRECT", HK] },
          ],
        };
      }
      throw new Error(cmd);
    });
    await expect(readInUseLeaf(config())).resolves.toEqual({ ok: true, leaf: null });
  });

  it("测试开始的快照把 now 留在子组，leaf 跟到真实节点", async () => {
    h.invoke.mockImplementation(async (cmd: string, args: { req: { path?: string } }) => {
      if (cmd === "mihomo_http" && args.req.path === "/proxies") {
        return { status: 200, body: proxiesBody() };
      }
      throw new Error(`${cmd} ${args.req.path ?? ""}`);
    });
    const snap = await resolveSelectorSnapshot(config(), HK);
    expect(snap?.now).toBe(CHILD);
    expect(snap?.leaf).toBe(HK);
    expect(snap?.group).toBe(MAIN);
  });
});
