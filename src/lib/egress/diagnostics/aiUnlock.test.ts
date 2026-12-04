import { describe, it, expect, vi, beforeEach } from "vitest";
import * as fetchVia from "../fetchVia";
import { formatMemberUnlockLine } from "../serviceSummary";
import {
  extractGeminiRegion,
  probeGeminiUnlock,
  probeChatgptUnlock,
  unlockCard,
} from "./aiUnlock";

describe("extractGeminiRegion", () => {
  it("parses escaped and unescaped vXmutd country code", () => {
    expect(extractGeminiRegion('foo "vXmutd":"\\"US\\"" bar')).toBe("US");
    expect(extractGeminiRegion('foo "vXmutd":"JP" bar')).toBe("JP");
    expect(extractGeminiRegion('foo "vXmutd":"\\"ZZ\\"" bar')).toBeNull();
  });

  it("normalizes ISO3 codes from WIZ tuple", () => {
    expect(extractGeminiRegion('prefix ,2,1,200,"USA" suffix')).toBe("US");
    expect(extractGeminiRegion('prefix ,2,1,200,"HKG" suffix')).toBe("HK");
    expect(extractGeminiRegion('prefix ,2,1,200,"SGP" suffix')).toBe("SG");
  });
});

describe("probeGeminiUnlock", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("recognizes region block text and FAQ redirect", async () => {
    const spy = vi.spyOn(fetchVia, "fetchTextViaProxy");
    spy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: '<link rel="canonical" href="https://gemini.google.com/faq">' + "x".repeat(60000),
      via: "rust",
    });
    const r1 = await probeGeminiUnlock(7897);
    expect(r1.supported).toBe(false);
    expect(r1.status).toBe("不可用（地区限制）");

    spy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: 'window.WIZ_global_data = {"vXmutd":"\\"HK\\""};' + "x".repeat(30000),
      via: "rust",
    });
    const r2 = await probeGeminiUnlock(7897);
    expect(r2.supported).toBe(false);
    expect(r2.status).toBe("不可用（地区限制）");
    expect(r2.region).toBe("BLOCKED");
    const blocked = unlockCard("gemini", "Gemini", r2);
    expect(blocked.conclusion).not.toMatch(/HK/);
    expect(formatMemberUnlockLine(blocked)).toBe("Gemini：不通");
  });

  it("accepts medium-sized WIZ_global_data app shell without requiring >50KB", async () => {
    vi.spyOn(fetchVia, "fetchTextViaProxy").mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: '<title>Gemini</title><script>window.WIZ_global_data={"vXmutd":"\\"US\\""};</script>' + "a".repeat(15000),
      via: "rust",
    });
    const r = await probeGeminiUnlock(7897);
    expect(r.supported).toBe(true);
    expect(r.region).toBe("US");
    expect(r.status).toBe("可用（US）");
    const c = unlockCard("gemini", "Gemini", r);
    expect(c.level).toBe("pass");
    expect(formatMemberUnlockLine(c)).toBe("Gemini：通 · US");
  });

  it("returns unknown on timeout / empty failure", async () => {
    vi.spyOn(fetchVia, "fetchTextViaProxy").mockResolvedValueOnce({
      ok: false,
      status: 0,
      text: "",
      via: "rust",
    });
    const r = await probeGeminiUnlock(7897);
    expect(r.supported).toBe(false);
    expect(r.level).toBe("unknown");
    expect(r.status).toBe("超时未响应");
  });
});

describe("probeChatgptUnlock", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("parses cdn-cgi/trace loc and compliance response", async () => {
    const spy = vi.spyOn(fetchVia, "fetchTextViaProxy");
    spy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: "fl=1\nip=203.0.113.10\nloc=SG\n",
      via: "rust",
    });
    spy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: '{"cookie_requirements":false}',
      via: "rust",
    });
    const r = await probeChatgptUnlock(7897);
    expect(r.supported).toBe(true);
    expect(r.region).toBe("SG");
    expect(r.status).toBe("可用（SG）");
    const c = unlockCard("chatgpt", "ChatGPT", r);
    expect(c.metrics?.unlockRegion).toBe("SG");
    expect(c.metrics?.siteExitIp).toBe("203.0.113.10");
    expect(r.echoedExitIp).toBe("203.0.113.10");
    expect(c.process).toContain("出口提示地区：SG");
    expect(formatMemberUnlockLine(c)).toBe("ChatGPT：通 · SG");
  });

  it("drops the Cloudflare loc when ChatGPT is unreachable", async () => {
    const spy = vi.spyOn(fetchVia, "fetchTextViaProxy");
    spy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: "fl=1\nip=198.51.100.9\nloc=JP\n",
      via: "rust",
    });
    spy.mockResolvedValueOnce({
      ok: false,
      status: 403,
      text: '{"error":{"code":"unsupported_country"}}',
      via: "rust",
    });
    const r = await probeChatgptUnlock(7897);
    expect(r.supported).toBe(false);
    expect(r.level).toBe("blocked");
    expect(r.region).toBeNull();
    expect(r.status).toBe("不可用");
    expect(r.status).not.toContain("JP");

    const c = unlockCard("chatgpt", "ChatGPT", r);
    expect(c.level).toBe("fail");
    expect(c.conclusion).toBe("不可用");
    expect(c.metrics?.unlockRegion ?? null).toBeNull();
    expect(c.metrics?.siteExitIp).toBe("198.51.100.9");
    expect(c.conclusion).not.toContain("198.51.100.9");
    expect(c.process ?? "").not.toContain("JP");
    expect(c.process ?? "").not.toContain("出口提示地区");
    expect(formatMemberUnlockLine(c)).toBe("ChatGPT：不通");
  });

  it("still drops loc when the homepage fallback reports unsupported_country", async () => {
    const spy = vi.spyOn(fetchVia, "fetchTextViaProxy");
    spy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: "loc=JP",
      via: "rust",
    });
    spy.mockResolvedValueOnce({
      ok: false,
      status: 0,
      text: "",
      via: "rust",
    });
    spy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: "<html>unsupported_country</html>" + "x".repeat(1000),
      via: "rust",
    });
    const r = await probeChatgptUnlock(7897);
    expect(r.supported).toBe(false);
    expect(r.region).toBeNull();
    expect(r.status).toBe("不可用");
    expect(formatMemberUnlockLine(unlockCard("chatgpt", "ChatGPT", r))).toBe(
      "ChatGPT：不通",
    );
  });
});
