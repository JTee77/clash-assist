import type { CheckCard } from "./types";

/** Mbps 简写（卡内格子用；去尾随 0，避免 ↓60.0 占位）。 */
function fmtMbps(v: number): string {
  if (!Number.isFinite(v)) return "—";
  const raw =
    v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
  return raw.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

/** 无 metrics 时截短 conclusion，避免长句撑格。 */
function shortConclusion(card: CheckCard, max = 12): string {
  const c = (card.conclusion ?? card.summary ?? "").trim();
  if (!c || c === "尚未检测") return "—";
  if (c === "检测中…") return "检测中";
  if (c.length <= max) return c;
  return `${c.slice(0, max - 1)}…`;
}

/**
 * 节点卡展开格的极简文案：优先 CheckCard.metrics，不把长 conclusion 塞进格子。
 * 完整 conclusion / process / suggestion 留给外置详情面板。
 */
export function formatCardBrief(card: CheckCard): string {
  if (card.level === "running") return "检测中";

  const m = card.metrics;
  const id = card.id;

  if (id === "exit-ip") {
    if (card.level === "fail" && (m?.exitIp == null || m?.exitIp === "")) {
      return "无出口";
    }
    if (m && (m.countryCode || m.hosting != null || m.exitKind)) {
      const cc = (m.countryCode ?? "?").toUpperCase();
      // 格子大约 55px、11px 加粗且不换行，放不下「较像家宽 / 疑似机房」。
      // 这里只用短词；语气更稳的说法留在详情结论里。
      // 证据不足只留地区，不写「未判定」。机房优先于家宽。
      if (m.hosting === true || m.exitKind === "datacenter") return `${cc} · 机房`;
      if (m.exitKind === "last-mile") return `${cc} · 家宽`;
      return cc;
    }
    return shortConclusion(card);
  }

  if (id === "latency") {
    if (m?.latencyMs != null && Number.isFinite(m.latencyMs)) {
      return `${Math.round(m.latencyMs)} ms`;
    }
    if (card.level === "fail" || m?.latencyMs === null) return "失败";
    return shortConclusion(card);
  }

  if (id === "bandwidth") {
    if (m && (m.downMbps != null || m.upMbps != null)) {
      const d = m.downMbps != null ? fmtMbps(m.downMbps) : "—";
      const u = m.upMbps != null ? fmtMbps(m.upMbps) : "—";
      return `↓${d}\n↑${u}`;
    }
    if (card.level === "fail") return "失败";
    return shortConclusion(card);
  }

  if (id === "reachability") {
    if (card.unverified) return "未验证";
    if (card.level === "pass") return "通";
    if (card.level === "fail") return "不通";
    if (card.level === "warn") return "部分通";
    return shortConclusion(card);
  }

  // 服务解锁汇总卡：全通 / 部分 / 全不通（检测中已在入口处理）
  if (
    id === "svc-streaming" ||
    id === "svc-ai" ||
    id === "svc-store" ||
    id.startsWith("svc-")
  ) {
    if (card.level === "pass") return "全通";
    if (card.level === "warn") return "部分";
    if (card.level === "fail") return "全不通";
    return "未测";
  }

  // 商店：页面区码不是节点商店区，格子只写通或不通。
  if (id === "app-store" || id === "google-play") {
    if (card.level === "pass" || card.level === "warn") return "通";
    if (card.level === "fail") return "不通";
    return shortConclusion(card);
  }

  // 解锁 / 服务类：区码优先，其次开/锁
  if (m && (m.unlockSupported != null || m.unlockRegion || m.unlockLevel)) {
    const region = m.unlockRegion?.trim();
    if (region) {
      if (m.unlockSupported === false) return `锁·${region}`;
      return region;
    }
    if (m.unlockSupported === true) return "开";
    if (m.unlockSupported === false) return "锁";
  }

  return shortConclusion(card);
}
