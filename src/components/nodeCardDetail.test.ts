import { describe, expect, it } from "vitest";
import { toEnglish } from "../i18n";
import { exitTypeCard } from "../lib/egress/diagnostics/exitIp";
import type { CheckCard, ExitIpInfo } from "../lib/egress/types";
import { nodeCardDetailBody } from "./nodeCardDetail";

const SENTENCE = "机房 IP 可能导致部分 AI / 流媒体风控；可尝试住宅/家宽节点。";
const SENTENCE_EN =
  "Datacenter IPs may trigger risk controls on some AI / streaming services; try a residential node.";

function info(over: Partial<ExitIpInfo> = {}): ExitIpInfo {
  return {
    ip: "5.6.7.8",
    country: "Germany",
    countryCode: "DE",
    org: "Hetzner Online GmbH",
    isp: "Hetzner",
    hosting: true,
    exitKind: "datacenter",
    ipTypeLabel: "疑似机房",
    ...over,
  };
}

function card(over: Partial<CheckCard> & Pick<CheckCard, "id">): CheckCard {
  return {
    title: over.id,
    level: "warn",
    conclusion: "结论",
    ...over,
  };
}

describe("节点卡「出口类型」详情", () => {
  it("疑似机房的建议句进过程小字，不再单独成黄块", () => {
    const typed = exitTypeCard(info());
    expect(typed.suggestion).toBe(SENTENCE);
    const body = nodeCardDetailBody(typed);
    expect(body.suggestionBlock).toBeUndefined();
    const lines = body.processText?.split("\n") ?? [];
    expect(lines[lines.length - 1]).toBe(SENTENCE);
    expect(body.processText).toContain("组织 Hetzner Online GmbH · ISP Hetzner");
    expect(body.processText).toContain("组织名指向机房或云厂商");
    expect(toEnglish(body.processText ?? "")).toContain(SENTENCE_EN);
  });

  it("关键词推断的机房说明仍在过程里，建议句接在它后面", () => {
    const typed = exitTypeCard(info({ hostingInferred: true }));
    const body = nodeCardDetailBody(typed);
    const lines = body.processText?.split("\n") ?? [];
    expect(lines[lines.length - 2]).toBe("机房判定：由组织名关键词推断（当前 IP 源未提供该字段）");
    expect(lines[lines.length - 1]).toBe(SENTENCE);
    expect(body.suggestionBlock).toBeUndefined();
    expect(lines.filter((line) => line === SENTENCE)).toHaveLength(1);
  });

  it("过境网络同样把这句放进过程", () => {
    const typed = exitTypeCard(
      info({
        org: "PCCW Global Limited",
        isp: "PCCW Global",
        hosting: null,
        exitKind: "transit",
        ipTypeLabel: "疑似机房",
      }),
    );
    const body = nodeCardDetailBody(typed);
    expect(typed.suggestion).toBe(SENTENCE);
    expect(body.suggestionBlock).toBeUndefined();
    expect(body.processText?.endsWith(`\n${SENTENCE}`)).toBe(true);
    expect(body.processText).toContain("组织名指向过境或批发网络");
  });

  it("较像家宽和证据不足没有这句，过程保持原样", () => {
    const home = exitTypeCard(
      info({
        org: "Hong Kong Broadband Network Ltd.",
        isp: "HKBN",
        hosting: null,
        exitKind: "last-mile",
        ipTypeLabel: "较像家宽",
      }),
    );
    const unknown = exitTypeCard(
      info({
        ip: null,
        org: null,
        isp: null,
        hosting: null,
        exitKind: "insufficient",
        ipTypeLabel: "--",
      }),
    );
    for (const typed of [home, unknown]) {
      const body = nodeCardDetailBody(typed);
      expect(typed.suggestion).toBeUndefined();
      expect(body.suggestionBlock).toBeUndefined();
      expect(body.processText).toBe(typed.process);
      expect(body.processText ?? "").not.toContain(SENTENCE);
    }
  });

  it("没有过程文本时，建议句本身仍能被「查看过程」打开", () => {
    const body = nodeCardDetailBody(
      card({
        id: "exit-type",
        title: "出口类型",
        conclusion: "出口类型：疑似机房",
        process: " \n ",
        suggestion: SENTENCE,
      }),
    );
    expect(body.processText).toBe(SENTENCE);
    expect(body.processText?.trim()).toBeTruthy();
    expect(body.suggestionBlock).toBeUndefined();
  });

  it("过程里已经有这句时不重复", () => {
    const body = nodeCardDetailBody(
      card({
        id: "exit-type",
        process: `组织 Example · ISP Example\n${SENTENCE}`,
        suggestion: SENTENCE,
      }),
    );
    expect(body.processText).toBe(`组织 Example · ISP Example\n${SENTENCE}`);
  });

  it("旧字段 tip 也并进过程，不留黄块", () => {
    const body = nodeCardDetailBody(
      card({
        id: "exit-type",
        process: "组织 Example · ISP Example",
        tip: SENTENCE,
      }),
    );
    expect(body.suggestionBlock).toBeUndefined();
    expect(body.processText).toBe(`组织 Example · ISP Example\n${SENTENCE}`);
  });

  it("其它节点检查的建议仍留在黄块，不写进过程", () => {
    const bandwidth = card({
      id: "bandwidth",
      title: "抽样带宽",
      level: "fail",
      conclusion: "测速失败",
      process: "下行失败",
      suggestion: "请确认VPN软件已连上后再测。",
    });
    const exitIp = card({
      id: "exit-ip",
      title: "出口 IP",
      level: "fail",
      conclusion: "无法获取出口 IP",
      suggestion: "检查网络或临时关闭拦截局域网流量的规则。",
    });
    const sameSentence = card({
      id: "latency",
      process: "采样失败",
      suggestion: SENTENCE,
    });
    for (const typed of [bandwidth, exitIp, sameSentence]) {
      const body = nodeCardDetailBody(typed);
      expect(body.suggestionBlock).toBe(typed.suggestion);
      expect(body.processText).toBe(typed.process);
      expect(body.processText ?? "").not.toContain(typed.suggestion ?? "\0");
    }
  });
});
