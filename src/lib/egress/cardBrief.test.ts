import { describe, it, expect } from "vitest";
import type { CheckCard, CheckLevel } from "./types";
import { compactDotClass, formatCardBrief } from "./cardBrief";

function card(
  id: string,
  level: CheckLevel,
  conclusion: string,
  metrics?: CheckCard["metrics"],
  extra?: Partial<CheckCard>,
): CheckCard {
  return { id, title: id, level, conclusion, metrics, ...extra };
}

describe("formatCardBrief", () => {
  it("出口 IP 只写地区；出口类型只写倾向；没有地区或倾向时留空", () => {
    expect(
      formatCardBrief(
        card("exit-ip", "pass", "1.2.3.4 · United States", {
          exitIp: "1.2.3.4",
          countryCode: "us",
        }),
      ),
    ).toBe("US");
    expect(
      formatCardBrief(
        card("exit-ip", "pass", "1.2.3.4", {
          exitIp: "1.2.3.4",
          countryCode: null,
        }),
      ),
    ).toBe("");
    expect(
      formatCardBrief(
        card("exit-ip", "fail", "无法获取出口 IP", {
          exitIp: null,
          countryCode: null,
        }),
      ),
    ).toBe("无出口");
    const region = formatCardBrief(
      card("exit-ip", "pass", "1.2.3.4 · US", {
        exitIp: "1.2.3.4",
        countryCode: "US",
      }),
    );
    expect(region).toBe("US");
    expect(region).not.toContain("1.2.3.4");
    expect(region).not.toMatch(/较像家宽|疑似机房|未判定|\?/);
    expect(
      formatCardBrief(
        card("exit-ip", "pass", "详情里才写不一致和双栈", {
          exitIp: "203.0.113.10",
          countryCode: "JP",
          exitInconsistent: true,
          dualStack: true,
        }),
      ),
    ).toBe("JP");
    expect(
      formatCardBrief(
        card("exit-ip", "pass", "没有地区", {
          exitIp: "203.0.113.10",
          countryCode: null,
          exitInconsistent: true,
          dualStack: true,
        }),
      ),
    ).toBe("");

    expect(
      formatCardBrief(
        card("exit-type", "pass", "出口类型：较像家宽", { exitKind: "last-mile" }),
      ),
    ).toBe("较像家宽");
    expect(
      formatCardBrief(
        card("exit-type", "warn", "出口类型：疑似机房", { exitKind: "datacenter" }),
      ),
    ).toBe("疑似机房");
    expect(
      formatCardBrief(
        card("exit-type", "warn", "出口类型：疑似机房", { exitKind: "transit" }),
      ),
    ).toBe("疑似机房");
    const silent = formatCardBrief(
      card("exit-type", "pass", "出口类型：现有信息不足以判断", { exitKind: "insufficient" }),
    );
    expect(silent).toBe("");
    expect(silent).not.toMatch(/未判定|未知|失败/);
    expect(
      formatCardBrief(
        card("exit-type", "pass", "没有出口", { exitKind: "insufficient", exitIp: null }),
      ),
    ).toBe("");
  });

  it("空值格子不画通过点；有值或检测中仍按状态上色", () => {
    const blankType = formatCardBrief(
      card("exit-type", "pass", "出口类型：现有信息不足以判断", { exitKind: "insufficient" }),
    );
    const blankRegion = formatCardBrief(
      card("exit-ip", "pass", "203.0.113.30", { exitIp: "203.0.113.30", countryCode: null }),
    );
    expect(blankType).toBe("");
    expect(blankRegion).toBe("");
    expect(compactDotClass("pass", blankType)).toBe("none");
    expect(compactDotClass("pass", blankRegion)).toBe("none");
    expect(compactDotClass("pass", blankType)).not.toBe("ok");
    expect(compactDotClass("pass", "较像家宽")).toBe("ok");
    expect(compactDotClass("warn", "疑似机房")).toBe("warn");
    expect(compactDotClass("fail", "无出口")).toBe("fail");
    expect(compactDotClass("running", "检测中")).toBe("run");
    expect(compactDotClass("running", "")).toBe("run");
  });

  it("latency：N ms 或失败", () => {
    expect(
      formatCardBrief(
        card("latency", "pass", "大约 123 ms（3/3 次中位）", { latencyMs: 123.4 }),
      ),
    ).toBe("123 ms");
    expect(
      formatCardBrief(
        card("latency", "fail", "采样失败", { latencyMs: null }),
      ),
    ).toBe("失败");
  });

  it("bandwidth：↓x / ↑y 两行（有 metrics）", () => {
    expect(
      formatCardBrief(
        card("bandwidth", "pass", "文案可很长 ↓ 60 Mbps · ↑ 20 Mbps", {
          downMbps: 60,
          upMbps: 20,
        }),
      ),
    ).toBe("↓60\n↑20");
    expect(
      formatCardBrief(
        card("bandwidth", "warn", "偏慢", { downMbps: 2.5, upMbps: 1.25 }),
      ),
    ).toBe("↓2.5\n↑1.25");
    expect(
      formatCardBrief(
        card("bandwidth", "fail", "抽样失败", { downMbps: null, upMbps: null }),
      ),
    ).toBe("失败");
  });

  it("reachability：通/不通/部分通", () => {
    expect(formatCardBrief(card("reachability", "pass", "4/4 境外探测点能通（约 30 ms）"))).toBe(
      "通",
    );
    expect(formatCardBrief(card("reachability", "fail", "无法经代理访问"))).toBe("不通");
    expect(formatCardBrief(card("reachability", "warn", "2/4 能通"))).toBe("部分通");
    expect(
      formatCardBrief(
        card("reachability", "unknown", "未验证", undefined, { unverified: true }),
      ),
    ).toBe("未验证");
  });

  it("服务类：区码 / 开 / 锁；无 metrics 截短 conclusion", () => {
    expect(
      formatCardBrief(
        card("chatgpt", "pass", "可用（US）", {
          unlockSupported: true,
          unlockLevel: "full",
          unlockRegion: "US",
        }),
      ),
    ).toBe("US");
    expect(
      formatCardBrief(
        card("gemini", "fail", "不可用", {
          unlockSupported: false,
          unlockLevel: "blocked",
          unlockRegion: "CN",
        }),
      ),
    ).toBe("锁·CN");
    expect(
      formatCardBrief(
        card("netflix", "pass", "可用", { unlockSupported: true, unlockLevel: "pass" }),
      ),
    ).toBe("开");
    expect(
      formatCardBrief(
        card("disney", "fail", "不可用（地区限制）", {
          unlockSupported: false,
          unlockLevel: "fail",
        }),
      ),
    ).toBe("锁");
    expect(
      formatCardBrief(card("youtube", "pass", "可用，会员信号偏弱且文案很长很长")),
    ).toBe("可用，会员信号偏弱且文…");
  });

  it("服务汇总：全通 / 部分 / 全不通 / 检测中 / 未测", () => {
    expect(formatCardBrief(card("svc-streaming", "pass", "Netflix：通"))).toBe("全通");
    expect(formatCardBrief(card("svc-ai", "warn", "Gemini：通\nChatGPT：不通"))).toBe(
      "部分",
    );
    expect(formatCardBrief(card("svc-store", "fail", "App Store：不通"))).toBe("全不通");
    expect(
      formatCardBrief(
        card("app-store", "pass", "可用（US）", {
          unlockSupported: true,
          unlockRegion: "US",
        }),
      ),
    ).toBe("通");
    expect(
      formatCardBrief(
        card("google-play", "fail", "不可用（地区限制）", {
          unlockSupported: false,
          unlockRegion: "US",
        }),
      ),
    ).toBe("不通");
    expect(formatCardBrief(card("svc-streaming", "running", "检测中…"))).toBe("检测中");
    expect(formatCardBrief(card("svc-streaming", "unknown", "Netflix：未测；原因很长"))).toBe("未测");
  });

  it("running / 尚未检测", () => {
    expect(formatCardBrief(card("latency", "running", "检测中…"))).toBe("检测中");
    expect(formatCardBrief(card("exit-ip", "unknown", "尚未检测"))).toBe("—");
  });
});
