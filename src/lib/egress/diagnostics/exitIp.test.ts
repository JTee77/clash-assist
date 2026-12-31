import { describe, it, expect, beforeEach, vi } from "vitest";

// 锁住出口 IP 的多源降级 + 「机房判定为关键词推断（非权威）」的语义：
// v0.1.9 只把 geojs.io 追加为第三冗余源（提升 ipwho.is/ip.sb 双双 429 时的容灾），
// hosting 仍只在关键词命中时为 true。最后一公里允许列表命中才标「较像家宽」；
// 都不中则没有类型标签，卡片不写「未判定」。
const { fetchTextViaProxy } = vi.hoisted(() => ({ fetchTextViaProxy: vi.fn() }));
vi.mock("../fetchVia", () => ({ fetchTextViaProxy }));

import { compactDotClass, formatCardBrief } from "../cardBrief";
import { scoreNodeFromCards } from "../../score/nodeScore";
import { classifyExitType, exitIpCard, exitTypeCard, fetchExitIp, inferHosting } from "./exitIp";

const IPWHO = "https://ipwho.is/";
const IPSB = "https://api.ip.sb/geoip";
const GEOJS = "https://get.geojs.io/v1/ip/geo.json";

type Served = Record<string, string | null>;

function serve(map: Served) {
  fetchTextViaProxy.mockImplementation((url: string) => {
    const body = map[url];
    if (body === undefined || body === null) {
      return Promise.resolve({ ok: false, status: 0, text: "", via: "rust" as const });
    }
    return Promise.resolve({ ok: true, status: 200, text: body, via: "rust" as const });
  });
}

function calledUrls(): string[] {
  return fetchTextViaProxy.mock.calls.map((c) => c[0] as string);
}

beforeEach(() => {
  fetchTextViaProxy.mockReset();
});

describe("fetchExitIp 多源降级（v0.1.9 第三冗余源）", () => {
  it("ipwho.is 首选成功即用，不再打后续源", async () => {
    serve({
      [IPWHO]: JSON.stringify({
        success: true,
        ip: "5.6.7.8",
        country: "Germany",
        country_code: "DE",
        connection: { org: "Hetzner Online GmbH", isp: "Hetzner" },
      }),
    });
    const info = await fetchExitIp(null);
    expect(info.ip).toBe("5.6.7.8");
    expect(info.hosting).toBe(true); // Hetzner 命中关键词
    expect(info.hostingInferred).toBe(true); // 明确是推断，不是权威字段
    expect(info.exitKind).toBe("datacenter");
    expect(info.ipTypeLabel).toBe("疑似机房");
    expect(calledUrls()).toEqual([IPWHO]); // 短路，未碰后两源
  });

  it("前两源失败时回落第三源 geojs.io（验证接线与顺序）", async () => {
    serve({
      [GEOJS]: JSON.stringify({
        ip: "5.6.7.9",
        country: "United States",
        country_code: "US",
        organization: "AS7922 Comcast Cable Communications",
      }),
    });
    const info = await fetchExitIp(7897);
    expect(info.ip).toBe("5.6.7.9");
    expect(info.hosting).toBeNull();
    expect(info.exitKind).toBe("last-mile"); // Comcast 在最后一公里允许列表里
    expect(info.ipTypeLabel).toBe("较像家宽");
    // 顺序：ipwho → ip.sb → geojs
    expect(calledUrls()).toEqual([IPWHO, IPSB, GEOJS]);
  });

  it("ipwho success:false 视为该源失败，回落下一源", async () => {
    serve({
      [IPWHO]: JSON.stringify({ success: false, ip: "should-be-ignored" }),
      [IPSB]: JSON.stringify({
        ip: "1.1.1.1",
        country: "China",
        country_code: "CN",
        organization: "China Telecom",
      }),
    });
    const info = await fetchExitIp(null);
    expect(info.ip).toBe("1.1.1.1");
    expect(calledUrls()).toEqual([IPWHO, IPSB]);
  });

  it("IT7 / Cluster Logic 与空组织名不标类型，卡片不写未判定，出口分 50", async () => {
    const cases = [
      {
        name: "IT7",
        connection: { org: "IT7 Networks Inc", isp: "IT7 Networks Inc" },
        ip: "23.106.130.20",
      },
      {
        name: "Cluster Logic",
        connection: { org: "Cluster Logic Inc", isp: "Cluster Logic Inc" },
        ip: "96.45.186.222",
      },
      { name: "空组织名", connection: { org: "", isp: null }, ip: "203.0.113.10" },
      { name: "缺字段", connection: {}, ip: "203.0.113.11" },
    ];
    for (const row of cases) {
      serve({
        [IPWHO]: JSON.stringify({
          success: true,
          ip: row.ip,
          country: "Canada",
          country_code: "CA",
          connection: row.connection,
        }),
      });
      const info = await fetchExitIp(null);
      expect(info.hosting, row.name).toBeNull();
      expect(info.exitKind, row.name).toBe("insufficient");
      expect(info.ipTypeLabel, row.name).toBe("");
      expect(info.ipTypeLabel, row.name).not.toMatch(/未判定|住宅|家宽/);
      const card = exitIpCard(info);
      const typed = exitTypeCard(info);
      expect(card.level, row.name).toBe("pass");
      expect(formatCardBrief(card), row.name).toBe("CA");
      expect(formatCardBrief(card), row.name).not.toMatch(/未判定|\?/);
      expect(typed.level, row.name).toBe("pass");
      expect(typed.title, row.name).toBe("出口类型");
      expect(typed.conclusion, row.name).toBe("证据不足");
      expect(typed.process, row.name).toContain("现有信息不足以判断");
      expect(`${typed.conclusion}\n${typed.process}`, row.name).not.toMatch(/未知|失败|未判定/);
      expect(formatCardBrief(typed), row.name).toBe("");
      expect(compactDotClass(typed.level, formatCardBrief(typed)), row.name).toBe("none");
      expect(card.metrics?.exitKind, row.name).toBe("insufficient");
      const scored = scoreNodeFromCards(row.name, [card, typed]);
      const exit = scored.breakdown.find((b) => b.key === "exit");
      expect(exit?.score, row.name).toBe(50);
      expect(exit?.score, row.name).not.toBe(95);
      expect(exit?.note, row.name).not.toContain("出口更像住宅线路");
    }
  });

  it("Hetzner 仍判疑似机房，卡片降为 warn", async () => {
    serve({
      [IPWHO]: JSON.stringify({
        success: true,
        ip: "5.6.7.8",
        country: "Germany",
        country_code: "DE",
        connection: { org: "Hetzner Online GmbH", isp: "Hetzner" },
      }),
    });
    const info = await fetchExitIp(null);
    const card = exitIpCard(info);
    const typed = exitTypeCard(info);
    expect(card.level).toBe("pass");
    expect(formatCardBrief(card)).toBe("DE");
    expect(typed.level).toBe("warn");
    expect(typed.conclusion).toBe("疑似机房");
    expect(typed.process).toContain("组织名指向机房或云厂商");
    expect(typed.conclusion).not.toContain("不是定论");
    expect(typed.process).toContain("组织名指向机房或云厂商");
    expect(typed.conclusion).not.toMatch(/未知|失败|未判定/);
    expect(formatCardBrief(typed)).toBe("疑似机房");
    const exit = scoreNodeFromCards("hetzner", [card, typed]).breakdown.find((b) => b.key === "exit");
    expect(exit?.score).toBe(50);
    expect(exit?.note).toContain("疑似机房");
  });

  it("HKBN 标较像家宽，详情说明证据且不说线路干净，出口分 65", async () => {
    serve({
      [IPWHO]: JSON.stringify({
        success: true,
        ip: "203.0.113.8",
        country: "Hong Kong",
        country_code: "HK",
        connection: { org: "Hong Kong Broadband Network Ltd.", isp: "HKBN", asn: 9269 },
      }),
    });
    const info = await fetchExitIp(null);
    expect(info.exitKind).toBe("last-mile");
    expect(info.ipTypeLabel).toBe("较像家宽");
    const card = exitIpCard(info);
    const typed = exitTypeCard(info);
    expect(formatCardBrief(card)).toBe("HK");
    expect(card.conclusion).not.toMatch(/\?|未判定/);
    expect(typed.conclusion).toBe("较像家宽");
    expect(typed.process).toContain("匹配到最后一公里运营商");
    expect(typed.conclusion).not.toContain("不表示这条线路独占或更干净");
    expect(typed.conclusion).not.toContain("不是定论");
    expect(typed.process).toContain("匹配到最后一公里运营商");
    expect(formatCardBrief(typed)).toBe("较像家宽");
    expect(typed.level).toBe("pass");
    expect(compactDotClass(typed.level, formatCardBrief(typed))).toBe("ok");
    const exit = scoreNodeFromCards("hkbn", [card, typed]).breakdown.find((b) => b.key === "exit");
    expect(exit?.score).toBe(65);
  });

  it("PCCW Global 是过境，出口类型标疑似机房", async () => {
    serve({
      [IPWHO]: JSON.stringify({
        success: true,
        ip: "203.0.113.9",
        country: "Hong Kong",
        country_code: "HK",
        connection: { org: "PCCW Global Limited", isp: "PCCW Global", asn: 3491 },
      }),
    });
    const info = await fetchExitIp(null);
    expect(info.exitKind).toBe("transit");
    expect(info.ipTypeLabel).toBe("疑似机房");
    const typed = exitTypeCard(info);
    expect(formatCardBrief(exitIpCard(info))).toBe("HK");
    expect(formatCardBrief(typed)).toBe("疑似机房");
    expect(typed.level).toBe("warn");
    expect(typed.conclusion).toBe("疑似机房");
    expect(typed.process).toContain("组织名指向过境或批发网络");
    expect(typed.conclusion).not.toContain("不是定论");
    expect(typed.conclusion).not.toMatch(/未知|失败|未判定/);
    const exit = scoreNodeFromCards("pccw", [exitIpCard(info), typed]).breakdown.find(
      (b) => b.key === "exit",
    );
    expect(exit?.score).toBe(50);
  });

  it("有 IP 但没有国家码时，出口 IP 留空，不写问号", async () => {
    serve({
      [IPWHO]: JSON.stringify({
        success: true,
        ip: "203.0.113.30",
        connection: { org: "Example Corp", isp: "Example Corp" },
      }),
    });
    const info = await fetchExitIp(null);
    expect(info.ip).toBe("203.0.113.30");
    expect(info.countryCode).toBeNull();
    const card = exitIpCard(info);
    expect(card.level).toBe("pass");
    expect(formatCardBrief(card)).toBe("");
    expect(compactDotClass(card.level, formatCardBrief(card))).toBe("none");
    expect(card.conclusion).not.toContain("?");
    expect(formatCardBrief(exitTypeCard(info))).toBe("");
    expect(compactDotClass(exitTypeCard(info).level, formatCardBrief(exitTypeCard(info)))).toBe(
      "none",
    );
  });

  it("响应里的 ASN 单独命中也算最后一公里", async () => {
    serve({
      [IPWHO]: JSON.stringify({
        success: true,
        ip: "203.0.113.20",
        country: "United States",
        country_code: "US",
        connection: { org: "Retail Net", isp: "Retail Net", asn: 7922 },
      }),
    });
    const info = await fetchExitIp(null);
    expect(info.exitKind).toBe("last-mile");
    expect(formatCardBrief(exitIpCard(info))).toBe("US");
    expect(formatCardBrief(exitTypeCard(info))).toBe("较像家宽");
  });

  it("三源全失败 → 诚实返回空结果（不编造 IP）", async () => {
    serve({});
    const info = await fetchExitIp(null);
    expect(info.ip).toBeNull();
    expect(info.hosting).toBeNull();
    expect(info.ipTypeLabel).toBe("--");
    expect(calledUrls()).toEqual([IPWHO, IPSB, GEOJS]);
    const missing = exitIpCard(info);
    const typed = exitTypeCard(info);
    expect(formatCardBrief(missing)).toBe("无出口");
    expect(compactDotClass(missing.level, formatCardBrief(missing))).toBe("fail");
    expect(formatCardBrief(typed)).toBe("");
    expect(compactDotClass(typed.level, formatCardBrief(typed))).toBe("none");
  });
});

describe("classifyExitType", () => {
  it("机房关键词优先于最后一公里允许列表", () => {
    expect(classifyExitType("HKT Datacenter Limited")).toBe("datacenter");
    expect(classifyExitType("Comcast Cable Communications", "Hetzner Online GmbH")).toBe(
      "datacenter",
    );
    expect(classifyExitType("China Telecom Cloud")).toBe("datacenter");
  });

  it("只有零售运营商证据时标 last-mile", () => {
    expect(classifyExitType("SoftBank Corp.")).toBe("last-mile");
    expect(classifyExitType("AS4760 HKT Limited")).toBe("last-mile");
  });

  it("明确的过境网络标 transit，并且压过零售 ASN", () => {
    expect(classifyExitType("PCCW Global Limited")).toBe("transit");
    expect(classifyExitType("AS3491 PCCW Global")).toBe("transit");
    expect(classifyExitType("AS4760 PCCW Global")).toBe("transit");
    expect(classifyExitType("Cogent Communications")).toBe("transit");
    expect(classifyExitType("Lumen Technologies")).toBe("transit");
    expect(classifyExitType("Level 3 Parent, LLC")).toBe("transit");
    expect(classifyExitType("Hurricane Electric LLC")).toBe("transit");
    expect(classifyExitType("NTT America, Inc.")).toBe("transit");
  });

  it("business / enterprise 字样本身不是机房，也不因此标家宽", () => {
    expect(classifyExitType("AT&T Business")).toBe("insufficient");
    expect(classifyExitType("HKBN Enterprise Solutions HK Limited")).toBe("insufficient");
  });

  it("两边都不中是 insufficient，包括旧的「没机房词就是家宽」", () => {
    expect(classifyExitType("IT7 Networks Inc")).toBe("insufficient");
    expect(classifyExitType("Cluster Logic Inc")).toBe("insufficient");
    expect(classifyExitType(null, undefined, "")).toBe("insufficient");
  });
});

describe("inferHosting 关键词推断（证据不足不是住宅）", () => {
  it("命中机房/云厂商关键词判 hosting", () => {
    expect(inferHosting("Hetzner Online GmbH")).toBe(true);
    expect(inferHosting("AS16509 Amazon.com, Inc.")).toBe(true);
    expect(inferHosting(undefined, "OVH SAS")).toBe(true);
  });

  it("IT7 / Cluster Logic 没命中关键词，返回 null 而不是住宅", () => {
    expect(inferHosting("IT7 Networks Inc")).toBeNull();
    expect(inferHosting("IT7 Networks Inc", "IT7 Networks Inc")).toBeNull();
    expect(inferHosting("Cluster Logic Inc")).toBeNull();
    expect(inferHosting(undefined, "Cluster Logic Inc")).toBeNull();
  });

  it("普通运营商名字也不写成住宅", () => {
    expect(inferHosting("Comcast Cable", "Xfinity")).toBeNull();
    expect(inferHosting("China Telecom")).toBeNull();
  });

  it("组织名和 ISP 都空 → null", () => {
    expect(inferHosting(null, undefined, "")).toBeNull();
    expect(inferHosting(null, null)).toBeNull();
    expect(inferHosting("", "  ")).toBeNull();
  });
});
