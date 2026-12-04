export type CheckLevel = "pass" | "warn" | "fail" | "unknown" | "running";

/**
 * 出口地址类型倾向。
 * datacenter：机房/云关键词。transit：过境或批发网络。两者卡片都写「疑似机房」。
 * last-mile：零售最后一公里，「较像家宽」。
 * insufficient：现有信息不够，卡片不写类型，也不是检测失败。
 */
export type ExitKind = "datacenter" | "transit" | "last-mile" | "insufficient";

/** Structured numbers/flags for scoring & UI — prefer over parsing conclusion text. */
export type CheckCardMetrics = {
  /** Bandwidth sample (Mbps). */
  downMbps?: number | null;
  upMbps?: number | null;
  /** Latency sample (ms). */
  latencyMs?: number | null;
  /** Exit IP card. */
  exitIp?: string | null;
  countryCode?: string | null;
  /**
   * true：组织名命中机房关键词（疑似机房）。
   * null / false：没有这层证据。false 不是家宽，家宽只看 `exitKind === "last-mile"`。
   */
  hosting?: boolean | null;
  /**
   * 出口类型倾向。datacenter 与 last-mile 同时成立时取 datacenter。
   * insufficient：证据不足，卡片不标类型。
   */
  exitKind?: ExitKind | null;
  /** Unlock / service cards. */
  unlockSupported?: boolean;
  unlockLevel?: string | null;
  unlockRegion?: string | null;
  /**
   * Exit address echoed by this probe's own response (Cloudflare `ip=`).
   * Set on a representative site card. null means that response had no echo.
   * Not an exit type and not a score input.
   */
  siteExitIp?: string | null;
  /** Representative per-site exits. Only on the exit-ip card. */
  siteExits?: { id: string; title: string; ip: string | null }[];
  /**
   * True when two or more observed exits (the main lookup and site echoes) are not the same address.
   * Explained in the expanded exit-IP conclusion. Does not change the compact cell, exit type, or score.
   */
  exitInconsistent?: boolean;
  /** True when both an IPv4 and an IPv6 address were observed. Expanded detail only. */
  dualStack?: boolean;
  /**
   * Registration country vs usage country, only when both exist and differ.
   * Weak detail hint. Never an exit type and never a score input.
   */
  registrationMismatch?: { registered: string; used: string } | null;
};

export interface CheckCard {
  id: string;
  title: string;
  level: CheckLevel;
  /** Always-visible plain-Chinese one-sentence result */
  conclusion: string;
  /** Technical detail (URLs, HTTP codes, timings…); collapsed by default in UI */
  process?: string;
  /** Always-visible next-step tip (actionable; omit when nothing useful) */
  suggestion?: string;
  /** @deprecated Prefer `conclusion`. Kept for migration / older callers. */
  summary?: string;
  /** @deprecated Prefer `process`. */
  detail?: string;
  /** @deprecated Prefer `suggestion`. */
  tip?: string;
  /**
   * True when the check could not actually run through the proxy (no mixed-port
   * available) and we REFUSED to fall back to a direct browser fetch, so the
   * result is neither good nor bad — genuinely "未验证". Scoring drops such a
   * dimension from the weighted average rather than treating it as a failure.
   */
  unverified?: boolean;
  /** Machine-readable probe outputs; scoring reads these instead of parsing copy. */
  metrics?: CheckCardMetrics;
  /**
   * Windows DNS 卡的网卡摘要（后端 raw_hint，含网卡名、描述、内网 DNS）。只用于展示：
   * 不拼进 `process`，所以评分的关键词匹配读不到它（PR #51 M-4：中文 Windows 的
   * PPPoE 网卡叫「宽带连接」）；写结果缓存前会被去掉（PR #51 S-3）。
   * macOS 的 scutil 原文仍按原样放在 `process` 里，行为不变。
   */
  adapterHint?: string;
}

/** 卡片「过程」区展示的全文：`process`（或旧字段 `detail`）后接网卡摘要。 */
export function cardProcessText(card: CheckCard): string | undefined {
  const base = card.process ?? card.detail;
  if (!card.adapterHint) return base;
  const hint = `网卡摘要：\n${card.adapterHint}`;
  return base ? `${base}\n${hint}` : hint;
}

export interface ExitIpInfo {
  ip: string | null;
  country: string | null;
  countryCode: string | null;
  org: string | null;
  isp: string | null;
  /**
   * true：关键词命中，疑似机房。null：没有机房关键词。
   * 不把 false / null 当作家宽；家宽只看 exitKind === "last-mile"。
   */
  hosting: boolean | null;
  /** true when `hosting` was keyword-inferred (TLS sources don't provide it) */
  hostingInferred?: boolean;
  /** 较像家宽 / 疑似机房 / 证据不足。缺省与 insufficient 一样，不标类型。 */
  exitKind?: ExitKind;
  /** 疑似机房、较像家宽，或证据不足时的空串。失败占位仍是 "--"。 */
  ipTypeLabel: string;
}

export interface UnlockResult {
  supported: boolean;
  /** Internal machine level: full | web_only | app_only | blocked | unknown */
  level?: string;
  region: string | null;
  /** Short headline for the card conclusion (plain Chinese, no jargon) */
  status: string;
  /** One-line breakdowns shown in process */
  lines?: string[];
  /** What we probed */
  probed?: string[];
  /** What we explicitly did not probe */
  notProbed?: string[];
  /**
   * Exit address echoed by this probe's own response, when it had one.
   * null means the response was read and did not include an exit address.
   */
  echoedExitIp?: string | null;
}

export interface EgressReport {
  ranAt: string;
  cards: CheckCard[];
  exitIp: ExitIpInfo | null;
  gemini: UnlockResult | null;
  chatgpt: UnlockResult | null;
  latencyMs: number | null;
  note: string;
}
