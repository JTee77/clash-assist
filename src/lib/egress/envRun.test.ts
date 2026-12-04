import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckCard, ExitIpInfo } from "./types";

const h = vi.hoisted(() => ({
  fetchExitIp: vi.fn(),
  checkBareEgress: vi.fn(),
  checkDnsResolvers: vi.fn(),
  checkDnsLeakApproach: vi.fn(),
  checkIpv6Leak: vi.fn(),
  checkWebRtcLeak: vi.fn(),
  checkSplitRouting: vi.fn(),
  fetchIpCountry: vi.fn(),
  probeDirectV4: vi.fn(),
  probeV4Via: vi.fn(),
}));

vi.mock("./diagnostics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./diagnostics")>()),
  fetchExitIp: h.fetchExitIp,
  checkBareEgress: h.checkBareEgress,
  checkDnsResolvers: h.checkDnsResolvers,
  checkDnsLeakApproach: h.checkDnsLeakApproach,
  checkIpv6Leak: h.checkIpv6Leak,
  checkWebRtcLeak: h.checkWebRtcLeak,
  checkSplitRouting: h.checkSplitRouting,
  fetchIpCountry: h.fetchIpCountry,
  probeDirectV4: h.probeDirectV4,
  probeV4Via: h.probeV4Via,
}));

const { runEnvDiagnostics } = await import("./envRun");

function card(id: string): CheckCard {
  return { id, title: id, level: "pass", conclusion: "ok" };
}

function exit(ip: string | null): ExitIpInfo {
  return {
    ip,
    country: ip ? "Japan" : null,
    countryCode: ip ? "JP" : null,
    org: null,
    isp: null,
    hosting: null,
    ipTypeLabel: ip ? "" : "--",
  };
}

beforeEach(() => {
  h.fetchExitIp.mockReset();
  h.checkBareEgress.mockReset();
  h.checkDnsResolvers.mockReset();
  h.checkDnsLeakApproach.mockReset();
  h.checkIpv6Leak.mockReset();
  h.checkWebRtcLeak.mockReset();
  h.checkSplitRouting.mockReset();
  h.fetchIpCountry.mockReset();
  h.probeDirectV4.mockReset();
  h.probeV4Via.mockReset();

  h.fetchExitIp.mockResolvedValue(exit("42.200.231.20"));
  h.checkBareEgress.mockResolvedValue(card("bare-egress"));
  h.checkDnsResolvers.mockResolvedValue(card("dns-leak"));
  h.checkDnsLeakApproach.mockResolvedValue(card("dns-leak"));
  h.checkIpv6Leak.mockResolvedValue(card("ipv6-leak"));
  h.checkWebRtcLeak.mockResolvedValue(card("webrtc"));
  h.checkSplitRouting.mockResolvedValue(card("split-routing"));
  h.fetchIpCountry.mockResolvedValue(null);
  h.probeDirectV4.mockResolvedValue(null);
  h.probeV4Via.mockResolvedValue(null);
});

describe("runEnvDiagnostics 只复用带地址的先前出口", () => {
  it("先前出口有 IP 时不再拉取", async () => {
    await runEnvDiagnostics(undefined, { mixedPort: 7897, exitIp: exit("1.2.3.4") });
    expect(h.fetchExitIp).not.toHaveBeenCalled();
    expect(h.checkDnsResolvers.mock.calls[0]?.[0]).toMatchObject({ ip: "1.2.3.4" });
  });

  it("ip 为 null 的出口对象不能因为对象本身为真而跳过拉取", async () => {
    // 节点探测失败会留下这种占位。GUI 重新检查环境会把它原样传进来。
    const stub = exit(null);
    expect(stub).toBeTruthy();
    await runEnvDiagnostics(undefined, { mixedPort: 7897, exitIp: stub });
    expect(h.fetchExitIp).toHaveBeenCalledTimes(1);
    expect(h.checkDnsResolvers.mock.calls[0]?.[0]).toMatchObject({ ip: "42.200.231.20" });
  });

  it("ip 为空串或空白的出口对象同样要重新拉取", async () => {
    await runEnvDiagnostics(undefined, { mixedPort: 7897, exitIp: exit("") });
    await runEnvDiagnostics(undefined, { mixedPort: 7897, exitIp: exit("  ") });
    expect(h.fetchExitIp).toHaveBeenCalledTimes(2);
    expect(h.checkDnsResolvers.mock.calls[0]?.[0]).toMatchObject({ ip: "42.200.231.20" });
    expect(h.checkDnsResolvers.mock.calls[1]?.[0]).toMatchObject({ ip: "42.200.231.20" });
  });

  it("没有先前出口时会拉取", async () => {
    await runEnvDiagnostics(undefined, { mixedPort: 7897, exitIp: null });
    await runEnvDiagnostics(undefined, { mixedPort: 7897 });
    expect(h.fetchExitIp).toHaveBeenCalledTimes(2);
  });
});
