//! 分流：直连出口对一次代理出口。直连旁路仍是境外探测点对照。
import { fetchTextViaProxy } from "../fetchVia";
import { getRulesSummary } from "../../mihomo/client";
import type { ControllerConfig } from "../../mihomo/types";
import { fetchIpCountry } from "./exitIp";
import { probeV4Via } from "./ipv6";
import { isReachableStatus } from "./probe";
import type { CheckCard, CheckLevel } from "../types";

export function classifySplitExits(input: {
  proxyConfigured: boolean;
  directIp: string | null;
  proxyIp: string | null;
  directCountry: string | null;
  proxyCountry: string | null;
}): { level: CheckLevel; conclusion: string } {
  if (!input.proxyConfigured || !input.directIp || !input.proxyIp) {
    return { level: "unknown", conclusion: "无法判断" };
  }
  if (input.directIp === input.proxyIp) {
    return { level: "warn", conclusion: "未分流" };
  }
  const directCn = input.directCountry?.toUpperCase() === "CN";
  const proxyCn = input.proxyCountry?.toUpperCase() === "CN";
  if (proxyCn) return { level: "warn", conclusion: "代理出口仍在国内" };
  if (directCn && input.proxyCountry && !proxyCn) {
    return { level: "pass", conclusion: "分流正常" };
  }
  if (input.directCountry && input.proxyCountry && !directCn && !proxyCn) {
    return { level: "warn", conclusion: "两个出口都在国外" };
  }
  return { level: "unknown", conclusion: "无法判断" };
}

/**
 * 直连回显对一次代理回显。结论只写判断；两个地址和规则计数在过程里。
 */
export async function checkSplitRouting(
  mixedPort?: number | null,
  mihomoConfig?: ControllerConfig | null,
  signal?: AbortSignal,
): Promise<CheckCard> {
  const port = mixedPort ?? null;
  const expectProxy = port != null && port > 0;
  const directIp = await probeV4Via(null, 4500, signal);
  const proxyIp = expectProxy ? await probeV4Via(port, 4500, signal) : null;
  const directCountry =
    directIp && !signal?.aborted ? await fetchIpCountry(directIp, port, signal) : null;
  const proxyCountry =
    proxyIp && proxyIp !== directIp && !signal?.aborted
      ? await fetchIpCountry(proxyIp, port, signal)
      : proxyIp && directIp && proxyIp === directIp
        ? directCountry
        : null;
  const verdict = classifySplitExits({
    proxyConfigured: expectProxy,
    directIp,
    proxyIp,
    directCountry,
    proxyCountry,
  });

  let rulesLine = "规则库：未查询（无 Mihomo 配置或不适用）";
  if (mihomoConfig && !signal?.aborted) {
    const rules = await getRulesSummary(mihomoConfig);
    if (rules.error) {
      rulesLine = `规则库：${rules.error}`;
    } else {
      rulesLine = `规则库抽样：共 ${rules.total} 条 · DIRECT ${rules.directCount} · REJECT ${rules.rejectCount} · 其它 ${rules.otherCount} · 含 CN/国内线索 ${rules.cnHintCount}`;
    }
  }

  const process = [
    `直连 ${directIp ?? "无"}${directCountry ? ` · ${directCountry}` : ""}`,
    expectProxy
      ? `代理 ${proxyIp ?? "无"}${proxyCountry ? ` · ${proxyCountry}` : ""}`
      : "未连上代理口",
    rulesLine,
    "测了什么：各取一次 IPv4 回显，比较是不是同一个地址、在不在国内。",
  ].join("\n");

  return {
    id: "split-routing",
    title: "分流检查",
    level: verdict.level,
    conclusion: verdict.conclusion,
    process,
  };
}

/**
 * B6: 直连旁路粗检 — mixed-port fail + direct foreign OK → 可能未走代理直连.
 */
export async function checkBareEgress(
  mixedPort?: number | null,
  signal?: AbortSignal,
): Promise<CheckCard> {
  const port = mixedPort ?? null;
  const expectProxy = port != null && port > 0;
  const timeoutMs = 4000;
  const targets = [
    {
      label: "Google 204",
      url: "https://www.google.com/generate_204",
    },
    {
      label: "Cloudflare 204",
      url: "https://cp.cloudflare.com/generate_204",
    },
  ];

  async function one(
    url: string,
    label: string,
    mp: number | null,
  ): Promise<{ label: string; url: string; ok: boolean; status: number; ms: number; path: string }> {
    const t0 = performance.now();
    if (signal?.aborted) {
      return { label, url, ok: false, status: 0, ms: 0, path: "已取消" };
    }
    const r = await fetchTextViaProxy(url, {
      mixedPort: mp,
      timeoutMs,
      signal,
    });
    const ms = Math.round(performance.now() - t0);
    const ok = isReachableStatus(r.status, r.ok) || (r.status >= 200 && r.status < 400);
    return {
      label,
      url,
      ok,
      status: r.status,
      ms,
      path: mp != null && mp > 0 ? `mixed-port(${mp})` : "直连(无代理)",
    };
  }

  const viaMixed = [];
  const viaDirect = [];
  for (const t of targets) {
    if (expectProxy) {
      viaMixed.push(await one(t.url, t.label, port));
      if (viaMixed[viaMixed.length - 1].ok) break;
    }
  }
  for (const t of targets) {
    viaDirect.push(await one(t.url, t.label, null));
    if (viaDirect[viaDirect.length - 1].ok) break;
  }

  const mixedOk = viaMixed.some((p) => p.ok);
  const directOk = viaDirect.some((p) => p.ok);

  const lines = [
    expectProxy
      ? `经代理：${mixedOk ? "可达" : "失败"}（探测 ${viaMixed.length} 次）`
      : "未配置 mixed-port，无法做「代理应在线」对照",
    `直连境外：${directOk ? "可达" : "失败"}（探测 ${viaDirect.length} 次）`,
    ...viaMixed.map(
      (p) => `代理 ${p.label} → ${p.ok ? "OK" : "失败"} HTTP ${p.status || "超时"} · ${p.ms}ms · ${p.path}`,
    ),
    ...viaDirect.map(
      (p) => `直连 ${p.label} → ${p.ok ? "OK" : "失败"} HTTP ${p.status || "超时"} · ${p.ms}ms · ${p.path}`,
    ),
    "测了什么：同一境外 HTTPS 探测点，分别走 mixed-port 与 Rust 真直连（不走系统代理）。",
  ];

  let level: CheckLevel;
  let conclusion: string;
  if (!expectProxy) {
    level = "unknown";
    conclusion = "无法判断";
    lines.push(
      directOk
        ? "直连境外可达；尚未连上代理口，无法判断是否存在未走代理直连"
        : "直连境外不可达；尚未连上代理口",
    );
  } else if (!mixedOk && directOk) {
    level = "warn";
    conclusion = "可能未走代理直连";
    lines.push("代理路径失败但直连境外仍通");
  } else if (!mixedOk && !directOk) {
    level = "unknown";
    conclusion = "无法判断";
    lines.push("代理与直连境外均失败 — 可能离线或探测点不可达");
  } else if (mixedOk && !directOk) {
    level = "pass";
    conclusion = "未见绕过";
    lines.push("代理路径可达，直连境外失败 — 未见「代理挂了仍直出」");
  } else {
    level = "pass";
    conclusion = "未见绕过";
    lines.push("代理路径可达（直连境外亦通，属环境常见情况）");
  }

  return {
    id: "bare-egress",
    title: "直连旁路检查",
    level,
    conclusion,
    process: lines.join("\n"),
    suggestion: undefined,
  };
}
