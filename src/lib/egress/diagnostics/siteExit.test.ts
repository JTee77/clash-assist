import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExitIpInfo } from "../types";
import { compactDotClass, formatCardBrief } from "../cardBrief";
import { scoreNodeFromCards } from "../../score/nodeScore";
import { exitIpCard, exitTypeCard } from "./exitIp";
import { runNodeDiagnostics } from "../nodeRun";
import { checkAppStoreUnlock, checkTikTokUnlock } from "./streamingUnlock";
import {
  annotateExitIpCard,
  canonicalIp,
  exitsInconsistent,
  parseTraceExitIp,
  parseWhoisCountry,
  probeDualStack,
  readTraceExit,
  registrationMismatch,
  type SiteExitSample,
} from "./siteExit";

const { fetchTextViaProxy, timedTransferViaProxy } = vi.hoisted(() => ({
  fetchTextViaProxy: vi.fn(),
  timedTransferViaProxy: vi.fn(),
}));

vi.mock("../fetchVia", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../fetchVia")>();
  return { ...actual, fetchTextViaProxy, timedTransferViaProxy };
});

function sample(
  id: string,
  title: string,
  group: SiteExitSample["group"],
  ip: string | null,
): SiteExitSample {
  const canonical = canonicalIp(ip);
  return { id, title, group, ip: canonical, display: ip };
}

function sites(tiktok: string | null, chatgpt: string | null, store: string | null): SiteExitSample[] {
  return [
    sample("tiktok", "TikTok", "streaming", tiktok),
    sample("chatgpt", "ChatGPT", "ai", chatgpt),
    sample("app-store", "App Store", "store", store),
  ];
}

function baseInfo(over: Partial<ExitIpInfo> = {}): ExitIpInfo {
  return {
    ip: "203.0.113.10",
    country: "Japan",
    countryCode: "JP",
    org: "Comcast Cable Communications",
    isp: "Comcast",
    hosting: null,
    exitKind: "last-mile",
    ipTypeLabel: "较像家宽",
    ...over,
  };
}

function painted(
  info: ExitIpInfo,
  input: Parameters<typeof annotateExitIpCard>[1],
) {
  const exit = annotateExitIpCard(exitIpCard(info), input);
  const typed = exitTypeCard(info);
  const score = scoreNodeFromCards("节点", [exit, typed]).breakdown.find((item) => item.key === "exit");
  return { exit, typed, score };
}

beforeEach(() => {
  fetchTextViaProxy.mockReset();
  timedTransferViaProxy.mockReset();
  timedTransferViaProxy.mockResolvedValue({
    ok: true,
    status: 200,
    bytes: 524288,
    elapsedMs: 200,
    via: "rust",
  });
});

describe("出口地址解析与比较", () => {
  it("只认 trace 的 ip= 行，压缩和展开的 IPv6 算同一个出口", () => {
    expect(parseTraceExitIp("fl=1\nip=203.0.113.10\nloc=JP\n")).toBe("203.0.113.10");
    expect(parseTraceExitIp("<html>ip=203.0.113.10</html>")).toBeNull();
    expect(parseTraceExitIp("gateway=off\nip=not-an-ip\n")).toBeNull();
    const compressed = canonicalIp("2001:DB8::1");
    const expanded = canonicalIp("2001:0db8:0000:0000:0000:0000:0000:0001");
    expect(compressed).toBe(expanded);
    expect(canonicalIp("::ffff:203.0.113.10")).toBe("203.0.113.10");
    expect(readTraceExit("ip=2001:db8::1\n")?.display).toBe("2001:db8::1");
    expect(
      exitsInconsistent("203.0.113.10", [
        { ip: canonicalIp("::ffff:203.0.113.10") },
      ]),
    ).toBe(false);
    expect(exitsInconsistent("203.0.113.10", [{ ip: "198.51.100.9" }])).toBe(true);
    expect(exitsInconsistent("203.0.113.10", [{ ip: null }])).toBe(false);
    expect(exitsInconsistent(null, [{ ip: "203.0.113.10" }])).toBe(false);
  });

  it("注册地和使用地只在两边都有且不同时出现", () => {
    expect(registrationMismatch("us", "JP")).toEqual({ registered: "US", used: "JP" });
    expect(registrationMismatch("JP", "jp")).toBeNull();
    expect(registrationMismatch("US", null)).toBeNull();
    expect(registrationMismatch("", "JP")).toBeNull();
    expect(
      parseWhoisCountry(
        JSON.stringify({
          data: { records: [[{ key: "Country", value: "us" }], [{ key: "country", value: "JP" }]] },
        }),
      ),
    ).toBe("US");
    expect(parseWhoisCountry("not-json")).toBeNull();
    expect(parseWhoisCountry(JSON.stringify({ data: { records: [[{ key: "netname", value: "X" }]] } }))).toBeNull();
  });
});

describe("紧凑格子与详情", () => {
  it("出口一致且只有 IPv4 时，格子仍只写地区", () => {
    const { exit, typed, score } = painted(baseInfo(), {
      samples: sites("203.0.113.10", "203.0.113.10", null),
      ipv4: "203.0.113.10",
      ipv6: null,
      registeredCountry: "JP",
      usageCountry: "JP",
    });
    expect(formatCardBrief(exit)).toBe("JP");
    expect(formatCardBrief(exit)).not.toMatch(/不一|双栈|203\.0\.113\.10/);
    expect(exit.conclusion).toContain("TikTok：203.0.113.10");
    expect(exit.conclusion).toContain("ChatGPT：203.0.113.10");
    expect(exit.conclusion).toContain("App Store：响应里没有出口地址");
    expect(exit.conclusion).toContain("IPv6：无");
    expect(exit.conclusion).not.toMatch(/不一|双栈|注册地/);
    expect(typed.conclusion).toContain("出口类型：较像家宽");
    expect(typed.conclusion).not.toMatch(/注册地|不一|双栈/);
    expect(score?.score).toBe(65);
  });

  it("站点出口不一致时，格子仍只写地区，详情保留说明，类型和分数不变", () => {
    const { exit, typed, score } = painted(baseInfo(), {
      samples: sites("203.0.113.10", "198.51.100.9", null),
      ipv4: "203.0.113.10",
      ipv6: null,
      registeredCountry: "JP",
      usageCountry: "JP",
    });
    expect(formatCardBrief(exit)).toBe("JP");
    expect(formatCardBrief(exit)).not.toMatch(/不一|双栈/);
    expect(formatCardBrief(exit)).not.toContain("198.51.100.9");
    expect(exit.conclusion).toContain("看到的出口地址不一致。");
    expect(exit.conclusion).toContain("ChatGPT：198.51.100.9");
    expect(exit.metrics?.exitInconsistent).toBe(true);
    expect(exit.metrics?.dualStack).toBe(false);
    expect(formatCardBrief(typed)).toBe("较像家宽");
    expect(score?.score).toBe(65);
  });

  it("只有 IPv4 与同时看到 IPv6 都不改紧凑格，双栈说明留在详情", () => {
    const v4 = painted(baseInfo(), {
      samples: sites("203.0.113.10", "203.0.113.10", null),
      ipv4: "203.0.113.10",
      ipv6: null,
      registeredCountry: "JP",
      usageCountry: "JP",
    });
    const both = painted(baseInfo(), {
      samples: sites("203.0.113.10", "203.0.113.10", null),
      ipv4: "203.0.113.10",
      ipv6: "2001:db8::1",
      ipv6Display: "2001:db8::1",
      registeredCountry: "JP",
      usageCountry: "JP",
    });
    expect(formatCardBrief(v4.exit)).toBe("JP");
    expect(v4.exit.conclusion).toContain("IPv4：203.0.113.10");
    expect(v4.exit.conclusion).toContain("IPv6：无");
    expect(v4.exit.conclusion).not.toContain("同时看到 IPv4 和 IPv6。");
    expect(formatCardBrief(both.exit)).toBe("JP");
    expect(formatCardBrief(both.exit)).not.toMatch(/不一|双栈/);
    expect(both.exit.conclusion).toContain("IPv6：2001:db8::1");
    expect(both.exit.conclusion).toContain("同时看到 IPv4 和 IPv6。");
    expect(both.exit.metrics?.dualStack).toBe(true);
    expect(both.score?.score).toBe(65);
  });

  it("不一致且双栈同时出现时，紧凑格仍只写地区", () => {
    const { exit } = painted(baseInfo(), {
      samples: sites("203.0.113.10", "198.51.100.9", null),
      ipv4: "203.0.113.10",
      ipv6: "2001:db8::1",
      registeredCountry: "JP",
      usageCountry: "JP",
    });
    expect(formatCardBrief(exit)).toBe("JP");
    expect(formatCardBrief(exit)).not.toMatch(/不一|双栈/);
    expect(exit.conclusion).toContain("看到的出口地址不一致。");
    expect(exit.conclusion).toContain("同时看到 IPv4 和 IPv6。");
  });

  it("注册地和使用地不同只写在出口详情，不进类型格，也不改 65 / 50 / 50", () => {
    const cases = [
      {
        name: "较像家宽",
        info: baseInfo(),
        score: 65,
        typeBrief: "较像家宽",
        dot: "ok",
      },
      {
        name: "疑似机房",
        info: baseInfo({
          org: "Hetzner Online GmbH",
          isp: "Hetzner",
          hosting: true,
          hostingInferred: true,
          exitKind: "datacenter",
          ipTypeLabel: "疑似机房",
        }),
        score: 50,
        typeBrief: "疑似机房",
        dot: "warn",
      },
      {
        name: "证据不足",
        info: baseInfo({
          org: "IT7 Networks Inc",
          isp: "IT7 Networks Inc",
          hosting: null,
          exitKind: "insufficient",
          ipTypeLabel: "",
        }),
        score: 50,
        typeBrief: "",
        dot: "none",
      },
    ];
    for (const row of cases) {
      const plain = scoreNodeFromCards("plain", [exitIpCard(row.info), exitTypeCard(row.info)]);
      const { exit, typed, score } = painted(row.info, {
        samples: sites("203.0.113.10", "198.51.100.9", null),
        ipv4: "203.0.113.10",
        ipv6: "2001:db8::1",
        registeredCountry: "US",
        usageCountry: "JP",
      });
      expect(exit.conclusion, row.name).toContain(
        "注册地 US 与使用地 JP 不一致。",
      );
      expect(typed.conclusion, row.name).not.toContain("注册地");
      expect(typed.conclusion, row.name).not.toMatch(/不一|双栈/);
      expect(formatCardBrief(typed), row.name).toBe(row.typeBrief);
      expect(compactDotClass(typed.level, formatCardBrief(typed)), row.name).toBe(row.dot);
      expect(score?.score, row.name).toBe(row.score);
      expect(score?.score, row.name).toBe(
        plain.breakdown.find((item) => item.key === "exit")?.score,
      );
      expect(typed.metrics?.exitKind, row.name).toBe(row.info.exitKind);
    }
  });

  it("没有地区时不写问号；主出口失败时格子仍是无出口", () => {
    const noRegion = exitIpCard(
      baseInfo({ country: null, countryCode: null, exitKind: "insufficient", ipTypeLabel: "" }),
    );
    const hinted = annotateExitIpCard(noRegion, {
      samples: sites("203.0.113.10", "198.51.100.9", null),
      ipv4: "203.0.113.10",
      ipv6: null,
      registeredCountry: null,
      usageCountry: null,
    });
    expect(formatCardBrief(hinted)).toBe("");
    expect(formatCardBrief(hinted)).not.toMatch(/\?|不一|双栈|203\.0\.113/);
    expect(hinted.conclusion).toContain("看到的出口地址不一致。");

    const missing = annotateExitIpCard(
      exitIpCard({
        ip: null,
        country: null,
        countryCode: null,
        org: null,
        isp: null,
        hosting: null,
        ipTypeLabel: "--",
      }),
      {
        samples: sites("203.0.113.10", "198.51.100.9", null),
        ipv4: "203.0.113.10",
        ipv6: "2001:db8::1",
        registeredCountry: "US",
        usageCountry: null,
      },
    );
    expect(formatCardBrief(missing)).toBe("无出口");
    expect(missing.conclusion).toContain("TikTok：203.0.113.10");
    expect(missing.conclusion).not.toContain("注册地");
  });
});

describe("现有探针复用与一次双栈探测", () => {
  it("TikTok 首页回退仍保留 trace 里的出口，App Store 普通页面不编造出口", async () => {
    fetchTextViaProxy.mockImplementation(async (url: string) => {
      if (url.includes("cdn-cgi/trace")) {
        return { ok: false, status: 500, text: "fl=1\nip=203.0.113.8\n", via: "rust" as const };
      }
      return {
        ok: true,
        status: 200,
        text: `<html>${"x".repeat(400)}</html>`,
        via: "rust" as const,
      };
    });
    const tiktok = await checkTikTokUnlock(7897);
    expect(tiktok.metrics?.siteExitIp).toBe("203.0.113.8");
    expect(tiktok.conclusion).not.toContain("203.0.113.8");

    const store = await checkAppStoreUnlock(7897);
    expect(store.metrics?.siteExitIp).toBeNull();
    expect(store.conclusion).toBe("可用");
  });

  it("双栈探测：IPv6 回显失败是仅 IPv4，两边都有才是双栈", async () => {
    fetchTextViaProxy.mockImplementation(async (url: string) => {
      if (url.includes("api.ipify.org")) {
        return { ok: true, status: 200, text: "203.0.113.10\n", via: "rust" as const };
      }
      return { ok: false, status: 0, text: "", via: "rust" as const };
    });
    const v4 = await probeDualStack(7897);
    expect(v4).toMatchObject({ ipv4: "203.0.113.10", ipv6: null });

    fetchTextViaProxy.mockImplementation(async (url: string) => {
      if (url.includes("ipv6.icanhazip.com")) {
        return { ok: true, status: 200, text: "2001:db8::5\n", via: "rust" as const };
      }
      if (url.includes("api.ipify.org")) {
        return { ok: true, status: 200, text: "203.0.113.10\n", via: "rust" as const };
      }
      return { ok: false, status: 0, text: "", via: "rust" as const };
    });
    fetchTextViaProxy.mockClear();
    const both = await probeDualStack(7897);
    expect(both.ipv4).toBe("203.0.113.10");
    expect(both.ipv6).toBe(canonicalIp("2001:db8::5"));
    expect(both.ipv6Display).toBe("2001:db8::5");
    const calls = fetchTextViaProxy.mock.calls.map((call) => call[0] as string);
    expect(calls.filter((url) => url.includes("api.ipify.org"))).toHaveLength(1);
    expect(calls.filter((url) => url.includes("ipv6.icanhazip.com"))).toHaveLength(1);
  });
});

describe("节点深测把站点出口和双栈写回出口 IP 格", () => {
  function install(scene: {
    org: string;
    isp: string;
    asn: number;
    cc: string;
    country: string;
    ip: string;
    tiktokIp: string;
    chatgptIp: string;
    v6: string | null;
    whois: string;
  }) {
    fetchTextViaProxy.mockImplementation(async (url: string) => {
      if (url.startsWith("https://ipwho.is/")) {
        return {
          ok: true,
          status: 200,
          via: "rust" as const,
          text: JSON.stringify({
            success: true,
            ip: scene.ip,
            country: scene.country,
            country_code: scene.cc,
            connection: { org: scene.org, isp: scene.isp, asn: scene.asn },
          }),
        };
      }
      if (url.includes("chatgpt.com/cdn-cgi/trace")) {
        return {
          ok: true,
          status: 200,
          via: "rust" as const,
          text: `fl=1\nip=${scene.chatgptIp}\nloc=${scene.cc}\n`,
        };
      }
      if (url.includes("tiktok.com/cdn-cgi/trace")) {
        return {
          ok: true,
          status: 200,
          via: "rust" as const,
          text: `fl=1\nh=www.tiktok.com\nip=${scene.tiktokIp}\nloc=${scene.cc}\n`,
        };
      }
      if (url.includes("apps.apple.com")) {
        return {
          ok: true,
          status: 200,
          via: "rust" as const,
          text: `<html>${"y".repeat(500)}</html>`,
        };
      }
      if (url.includes("api.ipify.org")) {
        return { ok: true, status: 200, via: "rust" as const, text: `${scene.ip}\n` };
      }
      if (url.includes("ipv6.icanhazip.com")) {
        if (!scene.v6) return { ok: false, status: 0, via: "rust" as const, text: "" };
        return { ok: true, status: 200, via: "rust" as const, text: `${scene.v6}\n` };
      }
      if (url.includes("stat.ripe.net/data/whois")) {
        return {
          ok: true,
          status: 200,
          via: "rust" as const,
          text: JSON.stringify({
            data: { records: [[{ key: "country", value: scene.whois }]] },
          }),
        };
      }
      return { ok: true, status: 200, via: "rust" as const, text: "ok" };
    });
  }

  function urls(): string[] {
    return fetchTextViaProxy.mock.calls.map((call) => call[0] as string);
  }

  it("一致且仅 IPv4：格子只有地区，出口分 65，类型仍是较像家宽", async () => {
    install({
      org: "Comcast Cable Communications",
      isp: "Comcast",
      asn: 7922,
      cc: "JP",
      country: "Japan",
      ip: "203.0.113.10",
      tiktokIp: "203.0.113.10",
      chatgptIp: "203.0.113.10",
      v6: null,
      whois: "JP",
    });
    const report = await runNodeDiagnostics(undefined, { mixedPort: 7897 });
    const exit = report.cards.find((card) => card.id === "exit-ip");
    const typed = report.cards.find((card) => card.id === "exit-type");
    expect(formatCardBrief(exit!)).toBe("JP");
    expect(exit?.conclusion).toContain("TikTok：203.0.113.10");
    expect(exit?.conclusion).toContain("ChatGPT：203.0.113.10");
    expect(exit?.conclusion).toContain("App Store：响应里没有出口地址");
    expect(exit?.conclusion).not.toMatch(/注册地|不一|双栈/);
    expect(formatCardBrief(typed!)).toBe("较像家宽");
    expect(typed?.conclusion).not.toContain("注册地");
    const exitScore = scoreNodeFromCards("家宽", report.cards).breakdown.find((item) => item.key === "exit");
    expect(exitScore?.score).toBe(65);
    expect(urls().filter((url) => url.includes("api.ipify.org"))).toHaveLength(1);
    expect(urls().filter((url) => url.includes("ipv6.icanhazip.com"))).toHaveLength(1);
    expect(urls().filter((url) => url.includes("stat.ripe.net"))).toHaveLength(1);
    expect(urls().some((url) => url.startsWith("http://"))).toBe(false);
  });

  it("站点出口不一致且出现 IPv6：格子仍只写地区，证据不足仍是空类型、出口分 50", async () => {
    install({
      org: "IT7 Networks Inc",
      isp: "IT7 Networks Inc",
      asn: 25820,
      cc: "CA",
      country: "Canada",
      ip: "203.0.113.10",
      tiktokIp: "203.0.113.10",
      chatgptIp: "198.51.100.9",
      v6: "2001:db8::9",
      whois: "US",
    });
    const report = await runNodeDiagnostics(undefined, { mixedPort: 7897 });
    const exit = report.cards.find((card) => card.id === "exit-ip");
    const typed = report.cards.find((card) => card.id === "exit-type");
    expect(formatCardBrief(exit!)).toBe("CA");
    expect(formatCardBrief(exit!)).not.toMatch(/不一|双栈/);
    expect(formatCardBrief(exit!)).not.toContain("198.51.100.9");
    expect(exit?.conclusion).toContain("ChatGPT：198.51.100.9");
    expect(exit?.conclusion).toContain("IPv6：2001:db8::9");
    expect(exit?.conclusion).toContain("注册地 US 与使用地 CA 不一致。");
    expect(exit?.conclusion).not.toContain("不代表出口类型");
    expect(formatCardBrief(typed!)).toBe("");
    expect(compactDotClass(typed!.level, formatCardBrief(typed!))).toBe("none");
    expect(typed?.conclusion).toContain("出口类型：现有信息不足以判断");
    expect(typed?.conclusion).not.toMatch(/注册地|不一|双栈|未判定/);
    const exitScore = scoreNodeFromCards("不足", report.cards).breakdown.find((item) => item.key === "exit");
    expect(exitScore?.score).toBe(50);
    expect(urls().filter((url) => url.includes("api.ipify.org"))).toHaveLength(1);
    expect(urls().filter((url) => url.includes("ipv6.icanhazip.com"))).toHaveLength(1);
  });
});
