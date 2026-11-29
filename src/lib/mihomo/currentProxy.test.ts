import { describe, expect, it } from "vitest";
import { planRestore } from "../runner/restore";
import {
  attachTrafficLeaf,
  nodeTestBlockReason,
  resolveCurrentProxy,
  resolveSelectorSnapshotFromMap,
  resolveSwitchPlanFromMap,
  switchPlanApplied,
  switchedLeafMatches,
} from "./currentProxy";
import { mergeProviderNodes } from "./providerNodes";
import type { ProxyInfo } from "./types";

const leaf = (name: string, type: string): ProxyInfo => ({ name, type });
const group = (
  name: string,
  now: string,
  all: string[],
  type = "Selector",
): ProxyInfo => ({
  name,
  type,
  now,
  all,
});

function withLeaves(
  proxies: Record<string, ProxyInfo>,
  names: string[],
  type = "Vmess",
): Record<string, ProxyInfo> {
  for (const name of names) proxies[name] = leaf(name, type);
  return proxies;
}

describe("resolveCurrentProxy", () => {
  it("规则模式：GLOBAL 停在 DIRECT 时改取「节点选择」真实叶子", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT", "HK17"]),
      节点选择: group("节点选择", "HK17", ["HK17", "SG2"]),
      NETFLIX: group("NETFLIX", "SG2", ["HK17", "SG2"]),
      HK17: leaf("HK17", "Hysteria2"),
      SG2: leaf("SG2", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
      REJECT: leaf("REJECT", "Reject"),
    };
    expect(resolveCurrentProxy(proxies)).toBe("HK17");
    expect(resolveCurrentProxy(proxies, { mode: "rule" })).toBe("HK17");
    expect(resolveSelectorSnapshotFromMap(proxies, "HK17", { mode: "rule" })?.group).toBe(
      "节点选择",
    );
  });

  it("全局模式：mode=global 时 GLOBAL 指向真实叶子优先取它", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "jp-2", ["jp-2", "hk-1"]),
      节点选择: group("节点选择", "hk-1", ["jp-2", "hk-1"]),
      "jp-2": leaf("jp-2", "Shadowsocks"),
      "hk-1": leaf("hk-1", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies, { mode: "global" })).toBe("jp-2");
    expect(resolveSelectorSnapshotFromMap(proxies, "hk-1", { mode: "global" })?.group).toBe(
      "GLOBAL",
    );
  });

  it("规则模式：GLOBAL 停在真实叶子时仍取主选择组，不取 GLOBAL", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "jp-2", ["jp-2", "hk-1"]),
      节点选择: group("节点选择", "hk-1", ["jp-2", "hk-1"]),
      "jp-2": leaf("jp-2", "Shadowsocks"),
      "hk-1": leaf("hk-1", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies, { mode: "rule" })).toBe("hk-1");
    expect(resolveCurrentProxy(proxies, { mode: "script" })).toBe("hk-1");
    // 没读到 mode 时也不能退回「GLOBAL 优先」——那就是这次的线上 bug。
    expect(resolveCurrentProxy(proxies)).toBe("hk-1");
  });

  it("直连模式：不把任何 Selector 的叶子当成当前节点", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "hk-1", ["hk-1"]),
      节点选择: group("节点选择", "hk-1", ["hk-1"]),
      "hk-1": leaf("hk-1", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies, { mode: "direct" })).toBeNull();
    expect(resolveSelectorSnapshotFromMap(proxies, "hk-1", { mode: "direct" })).toBeNull();
    expect(resolveSwitchPlanFromMap(proxies, "hk-1", "节点选择", { mode: "direct" })).toEqual(
      [],
    );
    expect(nodeTestBlockReason("direct")).toMatch(/直连模式/);
    expect(nodeTestBlockReason("rule")).toBeNull();
  });

  it("无主组名且多子组并列 → null（诚实显示 —，不瞎猜）", () => {
    const proxies: Record<string, ProxyInfo> = {
      人工智能: group("人工智能", "us-1", ["us-1"]),
      NETFLIX: group("NETFLIX", "sg-9", ["sg-9"]),
      "us-1": leaf("us-1", "Vmess"),
      "sg-9": leaf("sg-9", "Trojan"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies)).toBeNull();
  });

  it("纯直连模式（只有 GLOBAL→DIRECT）→ null", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT"]),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies)).toBeNull();
  });

  it("唯一非主组且其 now 为真实叶子 → 采纳该叶子", () => {
    const proxies: Record<string, ProxyInfo> = {
      小鸡: group("小鸡", "hk-9", ["hk-9"]),
      "hk-9": leaf("hk-9", "Hysteria2"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies)).toBe("hk-9");
  });

  it("组 now 指向另一个组（嵌套）时跟到真实叶子", () => {
    const proxies: Record<string, ProxyInfo> = {
      Proxy: group("Proxy", "内层", ["内层"]),
      内层: group("内层", "hk-1", ["hk-1"]),
      "hk-1": leaf("hk-1", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    // Proxy.now=内层 is a Selector; follow the chain to hk-1, never return the group.
    expect(resolveCurrentProxy(proxies)).toBe("hk-1");
  });

  it("Proxy 嵌套两层，旁边策略组指向别处也不抢", () => {
    const proxies: Record<string, ProxyInfo> = {
      Proxy: group("Proxy", "内层", ["内层"]),
      内层: group("内层", "再内层", ["再内层"]),
      再内层: group("再内层", "hk-1", ["hk-1"]),
      NETFLIX: group("NETFLIX", "sg-9", ["sg-9", "hk-1"]),
      AI: group("AI", "us-1", ["us-1"]),
      "hk-1": leaf("hk-1", "Vmess"),
      "sg-9": leaf("sg-9", "Trojan"),
      "us-1": leaf("us-1", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies)).toBe("hk-1");
  });

  it("换订阅后主组是自定义名，取真实叶子最多的选择组", () => {
    const nodes = ["n0", "n1", "n2", "n3", "n4", "n5", "n6", "n7"];
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT", ...nodes]),
      机场: group("机场", "n3", ["DIRECT", ...nodes]),
      NETFLIX: group("NETFLIX", "n1", ["n1", "n2"]),
      AI: group("AI", "n2", ["n2"]),
      Telegram: group("Telegram", "n0", ["n0", "n4"]),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    withLeaves(proxies, nodes);
    expect(resolveCurrentProxy(proxies)).toBe("n3");
  });

  it("「🚀 节点选择」带表情前缀，策略组指向别的节点时仍取主组", () => {
    const main = ["HK-1", "JP-1", "US-1", "SG-1", "TW-1"];
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT", ...main]),
      "🚀 节点选择": group("🚀 节点选择", "HK-1", [
        "♻️ 自动选择",
        ...main,
        "DIRECT",
      ]),
      "♻️ 自动选择": group("♻️ 自动选择", "JP-1", main, "URLTest"),
      NETFLIX: group("NETFLIX", "US-1", ["US-1", "SG-1"]),
      "🤖 AI": group("🤖 AI", "JP-1", ["JP-1"]),
      Telegram: group("Telegram", "SG-1", ["SG-1", "HK-1"]),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    withLeaves(proxies, main, "Hysteria2");
    expect(resolveCurrentProxy(proxies)).toBe("HK-1");
  });

  it("主组只挂地区子组时跟着它的 now 走到叶子，不拿叶子更多的地区组", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT"]),
      "🚀 节点选择": group("🚀 节点选择", "🇯🇵 日本节点", [
        "🇭🇰 香港节点",
        "🇯🇵 日本节点",
        "♻️ 自动选择",
      ]),
      "🇭🇰 香港节点": group("🇭🇰 香港节点", "hk-1", ["hk-1", "hk-2", "hk-3"]),
      "🇯🇵 日本节点": group("🇯🇵 日本节点", "jp-9", ["jp-9", "jp-8"]),
      "♻️ 自动选择": group("♻️ 自动选择", "hk-2", ["hk-1", "hk-2", "jp-9"], "URLTest"),
      NETFLIX: group("NETFLIX", "hk-1", ["hk-1", "jp-9"]),
      "hk-1": leaf("hk-1", "Vmess"),
      "hk-2": leaf("hk-2", "Vmess"),
      "hk-3": leaf("hk-3", "Vmess"),
      "jp-9": leaf("jp-9", "Vmess"),
      "jp-8": leaf("jp-8", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies)).toBe("jp-9");
  });

  it("主组停在 DIRECT 时不拿策略组的节点充数", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT"]),
      "🚀 节点选择": group("🚀 节点选择", "DIRECT", ["DIRECT", "HK-1", "JP-1", "US-1"]),
      NETFLIX: group("NETFLIX", "HK-1", ["HK-1"]),
      AI: group("AI", "JP-1", ["JP-1"]),
      Telegram: group("Telegram", "US-1", ["US-1"]),
      "HK-1": leaf("HK-1", "Vmess"),
      "JP-1": leaf("JP-1", "Vmess"),
      "US-1": leaf("US-1", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies)).toBeNull();
  });

  it("两个一样大的自定义组且 now 不同 → null", () => {
    const proxies: Record<string, ProxyInfo> = {
      甲: group("甲", "a1", ["a1", "a2", "a3"]),
      乙: group("乙", "b1", ["b1", "b2", "b3"]),
      a1: leaf("a1", "Vmess"),
      a2: leaf("a2", "Vmess"),
      a3: leaf("a3", "Vmess"),
      b1: leaf("b1", "Vmess"),
      b2: leaf("b2", "Vmess"),
      b3: leaf("b3", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies)).toBeNull();
  });

  it("不把 REJECT 或组名当成当前节点", () => {
    const proxies: Record<string, ProxyInfo> = {
      Proxy: group("Proxy", "内层", ["内层"]),
      内层: group("内层", "REJECT", ["REJECT"]),
      NETFLIX: group("NETFLIX", "内层", ["内层"]),
      REJECT: leaf("REJECT", "Reject"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies)).toBeNull();
  });
});

describe("resolveSelectorSnapshotFromMap & resolveSwitchPlanFromMap", () => {
  it("规则模式下 GLOBAL=DIRECT 且带 Emoji 主组「🔰 节点选择」时，绝不误选 GLOBAL", () => {
    const nodes = ["香港高速3-HK21", "香港高速3-美国02 美区奈飞解锁", "香港高速3-美国82 奈飞"];
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT", "REJECT", ...nodes]),
      "🔰 节点选择": group("🔰 节点选择", "香港高速3-HK21", [
        "♻️ 自动选择",
        "🎯 全球直连",
        ...nodes,
      ]),
      "♻️ 自动选择": group("♻️ 自动选择", "香港高速3-HK21", nodes, "URLTest"),
      "🎥 NETFLIX": group("🎥 NETFLIX", "🔰 节点选择", ["🔰 节点选择", ...nodes]),
      DIRECT: leaf("DIRECT", "Direct"),
      REJECT: leaf("REJECT", "Reject"),
    };
    withLeaves(proxies, nodes, "Vless");

    const snap = resolveSelectorSnapshotFromMap(proxies, "香港高速3-HK21");
    expect(snap).toEqual({
      group: "🔰 节点选择",
      now: "香港高速3-HK21",
    });

    const targetSnap = resolveSelectorSnapshotFromMap(
      proxies,
      "香港高速3-美国02 美区奈飞解锁",
    );
    expect(targetSnap?.group).toBe("🔰 节点选择");
  });

  it("当主组「🔰 节点选择」当前指向「♻️ 自动选择」(URLTest) 时，快照锁住外层 Selector 以便测完切回「♻️ 自动选择」", () => {
    const nodes = ["HK-1", "US-1"];
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT", ...nodes]),
      "🔰 节点选择": group("🔰 节点选择", "♻️ 自动选择", ["♻️ 自动选择", ...nodes]),
      "♻️ 自动选择": group("♻️ 自动选择", "HK-1", nodes, "URLTest"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    withLeaves(proxies, nodes);

    const snap = resolveSelectorSnapshotFromMap(proxies, "HK-1");
    expect(snap?.group).toBe("🔰 节点选择");
    expect(snap?.now).toBe("♻️ 自动选择");
  });

  it("当主组只挂载地区子组（「🚀 节点选择」->「🇺🇸 美国节点」-> 节点）时，生成两步切换计划并记录完整恢复链", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT"]),
      "🚀 节点选择": group("🚀 节点选择", "🇭🇰 香港节点", [
        "🇭🇰 香港节点",
        "🇺🇸 美国节点",
      ]),
      "🇭🇰 香港节点": group("🇭🇰 香港节点", "HK-1", ["HK-1", "HK-2"]),
      "🇺🇸 美国节点": group("🇺🇸 美国节点", "US-1", ["US-1", "US-2"]),
      "HK-1": leaf("HK-1", "Vmess"),
      "HK-2": leaf("HK-2", "Vmess"),
      "US-1": leaf("US-1", "Vmess"),
      "US-2": leaf("US-2", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };

    const snap = resolveSelectorSnapshotFromMap(proxies, "HK-1");
    expect(snap).toEqual({
      group: "🚀 节点选择",
      now: "🇭🇰 香港节点",
      restoreChain: [
        { group: "🚀 节点选择", now: "🇭🇰 香港节点" },
        { group: "🇭🇰 香港节点", now: "HK-1" },
        { group: "🇺🇸 美国节点", now: "US-1" },
      ],
    });
    const withLeaf = attachTrafficLeaf(snap!, proxies, { mode: "rule" });
    expect(withLeaf.now).toBe("🇭🇰 香港节点");
    expect(withLeaf.leaf).toBe("HK-1");

    const steps = resolveSwitchPlanFromMap(proxies, "US-2", "🚀 节点选择");
    expect(steps).toEqual([
      { group: "🇺🇸 美国节点", name: "US-2" },
      { group: "🚀 节点选择", name: "🇺🇸 美国节点" },
    ]);
  });

  it("自定义主组名（如「🐱 猫猫云」）无关键字时，按最大真实节点数准确命中主组而非 GLOBAL", () => {
    const nodes = ["N1", "N2", "N3", "N4"];
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT", ...nodes]),
      "🐱 猫猫云": group("🐱 猫猫云", "N1", ["DIRECT", ...nodes]),
      AI: group("AI", "N2", ["N2"]),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    withLeaves(proxies, nodes);

    const snap = resolveSelectorSnapshotFromMap(proxies, "N1");
    expect(snap).toEqual({
      group: "🐱 猫猫云",
      now: "N1",
      restoreChain: [
        { group: "🐱 猫猫云", now: "N1" },
        { group: "AI", now: "N2" },
      ],
    });
  });

  it("规则模式：emoji「🚀 节点选择」在 GLOBAL 停在别的叶子时仍是主组", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "US-1", ["DIRECT", "HK-1", "US-1"]),
      "🚀 节点选择": group("🚀 节点选择", "HK-1", ["HK-1", "US-1", "DIRECT"]),
      NETFLIX: group("NETFLIX", "US-1", ["US-1", "HK-1"]),
      "HK-1": leaf("HK-1", "Vmess"),
      "US-1": leaf("US-1", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies, { mode: "rule" })).toBe("HK-1");
    const snap = resolveSelectorSnapshotFromMap(proxies, "HK-1", { mode: "rule" });
    expect(snap?.group).toBe("🚀 节点选择");
    expect(resolveSwitchPlanFromMap(proxies, "US-1", "GLOBAL", { mode: "rule" })).toEqual([
      { group: "🚀 节点选择", name: "US-1" },
    ]);
  });

  it("规则模式：嵌套子组切换仍然走主选择组，不切 GLOBAL", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "HK-1", ["DIRECT", "HK-1", "US-2"]),
      "🚀 节点选择": group("🚀 节点选择", "🇭🇰 香港节点", [
        "🇭🇰 香港节点",
        "🇺🇸 美国节点",
      ]),
      "🇭🇰 香港节点": group("🇭🇰 香港节点", "HK-1", ["HK-1", "HK-2"]),
      "🇺🇸 美国节点": group("🇺🇸 美国节点", "US-1", ["US-1", "US-2"]),
      "HK-1": leaf("HK-1", "Vmess"),
      "HK-2": leaf("HK-2", "Vmess"),
      "US-1": leaf("US-1", "Vmess"),
      "US-2": leaf("US-2", "Vmess"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    expect(resolveCurrentProxy(proxies, { mode: "rule" })).toBe("HK-1");
    const steps = resolveSwitchPlanFromMap(proxies, "US-2", "GLOBAL", { mode: "rule" });
    expect(steps).toEqual([
      { group: "🇺🇸 美国节点", name: "US-2" },
      { group: "🚀 节点选择", name: "🇺🇸 美国节点" },
    ]);
    expect(steps.some((s) => s.group === "GLOBAL")).toBe(false);
  });

  it("策略组 now 是叶子时，也不能抢走主选择组", () => {
    const proxies: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "HK-1", ["HK-1", "US-1", "SG-1"]),
      "😣 节点选择": group("😣 节点选择", "SG-1", ["HK-1", "US-1", "SG-1"]),
      NETFLIX: group("NETFLIX", "US-1", ["US-1", "HK-1"]),
      AI: group("AI", "HK-1", ["HK-1"]),
      Telegram: group("Telegram", "US-1", ["US-1", "SG-1"]),
      "HK-1": leaf("HK-1", "Vmess"),
      "US-1": leaf("US-1", "Vmess"),
      "SG-1": leaf("SG-1", "Vmess"),
    };
    expect(resolveCurrentProxy(proxies, { mode: "rule" })).toBe("SG-1");
    expect(resolveSelectorSnapshotFromMap(proxies, "US-1", { mode: "rule" })?.group).toBe(
      "😣 节点选择",
    );
  });
});

describe("线上 Verge 规则模式：GLOBAL 与 😣 节点选择 停在不同叶子", () => {
  const HK21 = "香港高速3-HK21";
  const HK17 = "香港高速3-HK17";
  const US82 = "香港高速3-美国82 gemini";
  const MAIN = "😣 节点选择";

  function vergeProxies(nowMain = HK17, nowGlobal = HK21): Record<string, ProxyInfo> {
    return {
      GLOBAL: group("GLOBAL", nowGlobal, ["DIRECT", HK21, HK17, US82]),
      [MAIN]: group(MAIN, nowMain, [US82, HK17, HK21]),
      [HK21]: leaf(HK21, "Hysteria2"),
      [HK17]: leaf(HK17, "Hysteria2"),
      [US82]: leaf(US82, "Hysteria2"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
  }

  it("当前叶子是 HK17，要切的组是 😣 节点选择，不是 GLOBAL", () => {
    const proxies = vergeProxies();
    expect(resolveCurrentProxy(proxies, { mode: "rule" })).toBe(HK17);
    expect(resolveCurrentProxy(proxies, { mode: "rule" })).not.toBe(HK21);
    // 漏传 mode 也必须是主选择组，不能再让 GLOBAL 的叶子赢。
    expect(resolveCurrentProxy(proxies)).toBe(HK17);

    const snap = resolveSelectorSnapshotFromMap(proxies, HK17, { mode: "rule" });
    expect(snap?.group).toBe(MAIN);
    expect(snap?.now).toBe(HK17);
    expect(snap?.group).not.toBe("GLOBAL");

    expect(resolveSwitchPlanFromMap(proxies, US82, snap?.group, { mode: "rule" })).toEqual([
      { group: MAIN, name: US82 },
    ]);
    // testAll 若仍把快照组错记成 GLOBAL，计划也不能跟着切 GLOBAL。
    expect(resolveSwitchPlanFromMap(proxies, US82, "GLOBAL", { mode: "rule" })).toEqual([
      { group: MAIN, name: US82 },
    ]);
  });

  it("切到 US82 之后，流量组有效叶子必须是 US82；只切 GLOBAL 不算测过", () => {
    const before = vergeProxies();
    expect(switchedLeafMatches(before, US82, { mode: "rule" })).toBe(false);

    const onlyGlobal = vergeProxies(HK17, US82);
    expect(switchedLeafMatches(onlyGlobal, US82, { mode: "rule" })).toBe(false);
    expect(resolveCurrentProxy(onlyGlobal, { mode: "rule" })).toBe(HK17);

    const switched = vergeProxies(US82, HK21);
    expect(switchedLeafMatches(switched, US82, { mode: "rule" })).toBe(true);
    expect(switchedLeafMatches(switched, HK17, { mode: "rule" })).toBe(false);
  });

  it("恢复链把 节点选择 切回 HK17，不依赖测试结束时还停在 HK17", () => {
    const snap = resolveSelectorSnapshotFromMap(vergeProxies(), HK17, { mode: "rule" });
    const plan = planRestore(true, snap);
    expect(plan).toEqual({ kind: "restore", group: MAIN, now: HK17 });
    if (plan.kind === "restore") {
      expect(plan.group).toContain("节点选择");
      expect(plan.group).not.toBe("GLOBAL");
      expect(plan.now).toBe(HK17);
    }
  });

  it("mode=global 时同一份字典仍以 GLOBAL 为准", () => {
    const proxies = vergeProxies();
    expect(resolveCurrentProxy(proxies, { mode: "global" })).toBe(HK21);
    expect(resolveSwitchPlanFromMap(proxies, US82, MAIN, { mode: "global" })).toEqual([
      { group: "GLOBAL", name: US82 },
    ]);
    const switchedGlobal = vergeProxies(HK17, US82);
    expect(switchedLeafMatches(switchedGlobal, US82, { mode: "global" })).toBe(true);
  });
});

describe("规则模式：名字优先的组不含目标，流量组含目标", () => {
  const SS = "日本 SS";
  const HTTP = "新加坡 HTTP";

  function disjoint(proxyNow = HTTP): Record<string, ProxyInfo> {
    return {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT", SS]),
      节点选择: group("节点选择", SS, [SS, "DIRECT"]),
      PROXY: group("PROXY", proxyNow, [HTTP, "DIRECT"]),
      [SS]: leaf(SS, "Shadowsocks"),
      [HTTP]: leaf(HTTP, "Http"),
      DIRECT: leaf("DIRECT", "Direct"),
    };
  }

  it("节点选择只有 SS、PROXY 只有 Http 时，切 Http 走 PROXY，并记下 PROXY 以便切回", () => {
    const proxies = disjoint();
    expect(resolveSwitchPlanFromMap(proxies, HTTP, "节点选择", { mode: "rule" })).toEqual([
      { group: "PROXY", name: HTTP },
    ]);
    expect(resolveSwitchPlanFromMap(proxies, HTTP, "GLOBAL", { mode: "rule" })).toEqual([
      { group: "PROXY", name: HTTP },
    ]);
    const snap = resolveSelectorSnapshotFromMap(proxies, SS, { mode: "rule" });
    expect(snap?.group).toBe("节点选择");
    expect(snap?.restoreChain).toEqual([
      { group: "节点选择", now: SS },
      { group: "PROXY", now: HTTP },
    ]);
    const plan = resolveSwitchPlanFromMap(proxies, HTTP, snap?.group, { mode: "rule" });
    expect(switchPlanApplied(proxies, plan, HTTP, { mode: "rule" })).toBe(true);
  });

  it("主组自己含目标时仍切主组，不改去切另一个也含目标的 PROXY", () => {
    const proxies = disjoint();
    proxies["节点选择"] = group("节点选择", SS, [SS, HTTP, "DIRECT"]);
    expect(resolveSwitchPlanFromMap(proxies, HTTP, "GLOBAL", { mode: "rule" })).toEqual([
      { group: "节点选择", name: HTTP },
    ]);
  });

  it("没有任何组含该节点时计划为空", () => {
    expect(
      resolveSwitchPlanFromMap(disjoint(), "没有这个节点", "PROXY", { mode: "rule" }),
    ).toEqual([]);
  });

  it("主组不含目标、且有两个 Selector 都含目标时不猜", () => {
    const proxies = disjoint();
    proxies.NETFLIX = group("NETFLIX", HTTP, [HTTP, "DIRECT"]);
    expect(resolveSwitchPlanFromMap(proxies, HTTP, "节点选择", { mode: "rule" })).toEqual([]);
  });

  it("全局模式不因为 PROXY 含目标就改切 PROXY", () => {
    expect(resolveSwitchPlanFromMap(disjoint(), HTTP, "GLOBAL", { mode: "global" })).toEqual([]);
  });
});

describe("订阅叶子不在原始 /proxies 里时，合并后才能通过叶子校验", () => {
  const HTTP = "订阅新加坡 HTTP";

  it("原始表缺少叶子则校验失败，mergeProviderNodes 补上 Http 叶子后通过", () => {
    const raw: Record<string, ProxyInfo> = {
      GLOBAL: group("GLOBAL", "DIRECT", ["DIRECT"]),
      PROXY: group("PROXY", HTTP, [HTTP, "DIRECT"]),
      DIRECT: leaf("DIRECT", "Direct"),
    };
    const plan = resolveSwitchPlanFromMap(raw, HTTP, "PROXY", { mode: "rule" });
    expect(plan).toEqual([{ group: "PROXY", name: HTTP }]);
    expect(switchPlanApplied(raw, plan, HTTP, { mode: "rule" })).toBe(false);
    const merged = mergeProviderNodes(raw, {
      sub: { vehicleType: "File", proxies: [{ name: HTTP, type: "Http" }] },
    });
    expect(merged[HTTP]?.type).toBe("Http");
    expect(switchPlanApplied(merged, plan, HTTP, { mode: "rule" })).toBe(true);
  });
});
