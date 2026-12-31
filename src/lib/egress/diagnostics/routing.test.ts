import { describe, expect, it } from "vitest";
import { classifySplitExits } from "./routing";

describe("classifySplitExits", () => {
  it("直连在国内、代理在国外 → 分流正常", () => {
    expect(
      classifySplitExits({
        proxyConfigured: true,
        directIp: "1.1.1.1",
        proxyIp: "2.2.2.2",
        directCountry: "CN",
        proxyCountry: "SG",
      }),
    ).toEqual({ level: "pass", conclusion: "分流正常" });
  });

  it("同一个地址 → 未分流", () => {
    expect(
      classifySplitExits({
        proxyConfigured: true,
        directIp: "1.1.1.1",
        proxyIp: "1.1.1.1",
        directCountry: "SG",
        proxyCountry: "SG",
      }),
    ).toEqual({ level: "warn", conclusion: "未分流" });
  });

  it("代理也在国内 → 代理出口仍在国内", () => {
    expect(
      classifySplitExits({
        proxyConfigured: true,
        directIp: "1.1.1.1",
        proxyIp: "2.2.2.2",
        directCountry: "CN",
        proxyCountry: "CN",
      }),
    ).toEqual({ level: "warn", conclusion: "代理出口仍在国内" });
  });

  it("两个出口都在国外", () => {
    expect(
      classifySplitExits({
        proxyConfigured: true,
        directIp: "1.1.1.1",
        proxyIp: "2.2.2.2",
        directCountry: "JP",
        proxyCountry: "SG",
      }).conclusion,
    ).toBe("两个出口都在国外");
  });

  it("缺一边地址 → 无法判断", () => {
    expect(
      classifySplitExits({
        proxyConfigured: true,
        directIp: "1.1.1.1",
        proxyIp: null,
        directCountry: "CN",
        proxyCountry: null,
      }).conclusion,
    ).toBe("无法判断");
  });
});
