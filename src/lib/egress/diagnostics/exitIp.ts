//! 出口 IP：TLS 多源取映射、机房关键词推断、最后一公里允许列表、出口 IP 卡片。
import { fetchTextViaProxy } from "../fetchVia";
import type { CheckCard, CheckLevel, ExitIpInfo, ExitKind } from "../types";
import { matchesLastMileIsp, matchesTransitNetwork } from "./lastMileIsp";

/** 统一的「获取失败」空结果（三次重复的字面量收敛为一个本地 helper）。 */
function emptyExitIp(): ExitIpInfo {
  return {
    ip: null,
    country: null,
    countryCode: null,
    org: null,
    isp: null,
    hosting: null,
    ipTypeLabel: "--",
  };
}

/**
 * 由组织名/ISP 关键词推断是否机房（datacenter）IP。
 * TLS IP 源（ipwho.is / ip.sb / geojs.io）不像 ip-api 那样提供 hosting 布尔字段，只能推断。
 *
 * 只在命中机房关键词时返回 true。空字段、缺字段、或有名字但没命中关键词都返回 null：
 * 那是证据不足，不是「住宅」。这里也不读 proxy / 信誉字段，命中与否都不表示地址干净。
 */
export function inferHosting(...fields: (string | null | undefined)[]): true | null {
  const blob = fields
    .map((field) => (typeof field === "string" ? field.trim() : ""))
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (!blob) return null;
  const keywords = [
    "hosting",
    "cloud",
    "datacenter",
    "data center",
    "colo",
    "vps",
    "dedicated",
    "server",
    "ovh",
    "hetzner",
    "digitalocean",
    "linode",
    "vultr",
    "leaseweb",
    "amazon",
    "aws",
    "azure",
    "oracle",
    "alibaba",
    "tencent",
    "m247",
    "datacamp",
    "packethub",
    "xtom",
    "ipxo",
    "choopa",
    "contabo",
  ];
  return keywords.some((k) => blob.includes(k)) ? true : null;
}

/**
 * 出口类型只认正面证据，按这个顺序：
 * 机房/云关键词 → 疑似机房；明确的过境/批发网络 → 疑似机房；
 * 最后一公里零售允许列表 → 较像家宽；都不中 → 不标。
 * 机房或过境优先于家宽。不根据「没有机房词」或「不在允许列表」推断类型，
 * 也不从解锁结果推断。rDNS 仅在调用方已经拿到时作为额外字段传入。
 */
export function classifyExitType(...fields: (string | null | undefined)[]): ExitKind {
  if (inferHosting(...fields) === true) return "datacenter";
  if (matchesTransitNetwork(...fields)) return "transit";
  if (matchesLastMileIsp(...fields)) return "last-mile";
  return "insufficient";
}

/** 卡片格子上的类型。证据不足是空串，不写「未判定」。 */
export function exitTypeBrief(kind: ExitKind): string {
  if (kind === "last-mile") return "较像家宽";
  if (kind === "datacenter" || kind === "transit") return "疑似机房";
  return "";
}

/** 详情里的类型句和证据来源。倾向不是定论；家宽不表示线路独占或更干净。 */
function exitTypeDetail(kind: ExitKind): string[] {
  if (kind === "last-mile") {
    return [
      "出口类型：较像家宽",
      "匹配到最后一公里运营商",
      "只表示地址类型的倾向，不表示这条线路独占或更干净。",
    ];
  }
  if (kind === "datacenter") {
    return [
      "出口类型：疑似机房",
      "组织名指向机房或云厂商",
      "这是组织名上的倾向，不是定论。",
    ];
  }
  if (kind === "transit") {
    return [
      "出口类型：疑似机房",
      "组织名指向过境或批发网络",
      "这是组织名上的倾向，不是定论。",
    ];
  }
  return ["出口类型：现有信息不足以判断", "证据不足"];
}

/** 单个源解析出的映射字段（null 表示该源失败，尝试下一个）。 */
type ExitIpSourceFields = {
  ip: string;
  country: string | null;
  countryCode: string | null;
  org: string | null;
  isp: string | null;
  /** 响应里已有的 ASN。没有就不填，不为此多打一次网络。 */
  asn: number | null;
  asnOrg: string | null;
};

function readAsn(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  const matched = /\bAS\s*(\d+)\b/i.exec(text) ?? /^(\d+)$/.exec(text);
  if (!matched) return null;
  const n = Number(matched[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * TLS-only 出口 IP 源（ip-api 免费层无 HTTPS，明文 HTTP 不适合泄漏检查工具）。
 * 顺序尝试，先成功者胜出。
 */
const EXIT_IP_SOURCES: {
  url: string;
  parse: (data: unknown) => ExitIpSourceFields | null;
}[] = [
  {
    url: "https://ipwho.is/",
    parse: (data) => {
      const d = data as {
        success?: boolean;
        ip?: string;
        country?: string;
        country_code?: string;
        connection?: { org?: string; isp?: string; asn?: unknown };
      };
      if (d.success !== true || !d.ip) return null;
      return {
        ip: d.ip,
        country: d.country ?? null,
        countryCode: d.country_code ?? null,
        org: d.connection?.org ?? null,
        isp: d.connection?.isp ?? null,
        asn: readAsn(d.connection?.asn),
        asnOrg: null,
      };
    },
  },
  {
    url: "https://api.ip.sb/geoip",
    parse: (data) => {
      const d = data as {
        ip?: string;
        country?: string;
        country_code?: string;
        organization?: string;
        isp?: string;
        asn?: unknown;
        asn_organization?: string;
      };
      // 无 success 标志；有 ip 即视为成功
      if (!d.ip) return null;
      return {
        ip: d.ip,
        country: d.country ?? null,
        countryCode: d.country_code ?? null,
        org: d.organization ?? null,
        isp: d.isp ?? null,
        asn: readAsn(d.asn),
        asnOrg: d.asn_organization ?? null,
      };
    },
  },
  {
    // 第三冗余源（v0.1.9）：geojs.io HTTPS 无鉴权、当前不打 429，用来兜住
    // ipwho.is→ip.sb 双双限流/失败时"整体取不到出口 IP"。它同样不提供 hosting
    // 权威字段，机房判定仍走上面的关键词推断（UI 老实标「疑似」，不做确认级升级——
    // 经实测，可在此工具代理出口下稳定访问且带权威机房字段的免费 HTTPS 源不存在）。
    url: "https://get.geojs.io/v1/ip/geo.json",
    parse: (data) => {
      const d = data as {
        ip?: string;
        country?: string;
        country_code?: string;
        organization?: string;
        asn?: unknown;
      };
      if (!d.ip) return null;
      return {
        ip: d.ip,
        country: d.country ?? null,
        countryCode: d.country_code ?? null,
        org: d.organization ?? null,
        isp: d.organization ?? null,
        asn: readAsn(d.asn),
        asnOrg: null,
      };
    },
  },
];

function evidenceFields(fields: ExitIpSourceFields): (string | null)[] {
  return [
    fields.org,
    fields.isp,
    fields.asnOrg,
    fields.asn != null ? `AS${fields.asn}` : null,
  ];
}

export async function fetchExitIp(
  mixedPort?: number | null,
  signal?: AbortSignal,
): Promise<ExitIpInfo> {
  // 顺序尝试（house convention：避免同时打满 Rust spawn_blocking 池）
  for (const source of EXIT_IP_SOURCES) {
    if (signal?.aborted) break;
    const r = await fetchTextViaProxy(source.url, {
      mixedPort: mixedPort ?? null,
      timeoutMs: 4000,
      signal,
    });
    if (!r.ok || !r.text) continue;
    try {
      const data = JSON.parse(r.text) as unknown;
      const fields = source.parse(data);
      if (!fields) continue;
      const evidence = evidenceFields(fields);
      const exitKind = classifyExitType(...evidence);
      const hosting = exitKind === "datacenter" ? true : null;
      return {
        ip: fields.ip,
        country: fields.country,
        countryCode: fields.countryCode,
        org: fields.org ?? fields.isp ?? fields.asnOrg ?? null,
        isp: fields.isp ?? null,
        hosting,
        hostingInferred: hosting === true ? true : undefined,
        exitKind,
        ipTypeLabel: exitTypeBrief(exitKind),
      };
    } catch {
      // 解析失败 → 尝试下一个源
    }
  }
  return emptyExitIp();
}

/**
 * 查询任意 IP 的归属国（供 DNS/WebRTC 归属判定用）。
 * 两个源顺序兜底（house convention：顺序而非并发），全失败返回 null。
 */
export async function fetchIpCountry(
  ip: string,
  mixedPort?: number | null,
  signal?: AbortSignal,
): Promise<string | null> {
  const urls = [
    `https://ipwho.is/${encodeURIComponent(ip)}`,
    `https://get.geojs.io/v1/ip/geo.json?ip=${encodeURIComponent(ip)}`,
  ];
  for (const url of urls) {
    if (signal?.aborted) return null;
    const r = await fetchTextViaProxy(url, {
      mixedPort: mixedPort ?? null,
      timeoutMs: 3000,
      signal,
    });
    if (!r.ok || !r.text) continue;
    try {
      const d = JSON.parse(r.text) as {
        country_code?: string;
        countryCode?: string;
      };
      const cc = d.country_code ?? d.countryCode ?? null;
      if (cc) return cc.toUpperCase();
    } catch {
      // 解析失败 → 尝试下一个源
    }
  }
  return null;
}

function exitKindOf(info: ExitIpInfo): ExitKind {
  if (info.exitKind === "datacenter" || info.hosting === true) return "datacenter";
  if (info.exitKind === "transit") return "transit";
  if (info.exitKind === "last-mile") return "last-mile";
  return "insufficient";
}

function countryCodeOf(info: ExitIpInfo): string | null {
  const cc = info.countryCode?.trim().toUpperCase() ?? "";
  if (!cc || cc === "?") return null;
  return cc;
}

/** 出口 IP 格：只写地区。有地区是通过；没有 IP 是失败。有 IP 但没有地区时格子留空，不写「?」。 */
export function exitIpCard(info: ExitIpInfo): CheckCard {
  if (!info.ip) {
    return {
      id: "exit-ip",
      title: "出口 IP",
      level: "fail",
      conclusion: "无法获取出口 IP",
      suggestion: "检查网络或临时关闭拦截局域网流量的规则。",
      metrics: { exitIp: null, countryCode: null, hosting: null, exitKind: null },
    };
  }
  const cc = countryCodeOf(info);
  const kind = exitKindOf(info);
  const place = [info.ip, info.country, cc].filter(Boolean).join(" · ");
  return {
    id: "exit-ip",
    title: "出口 IP",
    level: "pass",
    conclusion: place,
    process: `组织 ${info.org ?? "--"} · ISP ${info.isp ?? "--"} · 国家 ${info.country ?? "--"}`,
    metrics: {
      exitIp: info.ip,
      countryCode: cc,
      hosting: kind === "datacenter" ? true : info.hosting,
      exitKind: kind,
    },
  };
}

/** 出口类型格：同一份出口查询的类型倾向，不再打网络。 */
export function exitTypeCard(info: ExitIpInfo): CheckCard {
  const kind = info.ip ? exitKindOf(info) : "insufficient";
  const detail = exitTypeDetail(kind);
  const suspected = kind === "datacenter" || kind === "transit";
  const level: CheckLevel = suspected ? "warn" : "pass";
  const process = [
    info.ip ? `组织 ${info.org ?? "--"} · ISP ${info.isp ?? "--"}` : undefined,
    detail[1],
  ]
    .filter(Boolean)
    .join("\n");
  if (kind === "datacenter" && info.hostingInferred) {
    return {
      id: "exit-type",
      title: "出口类型",
      level,
      conclusion: detail.join("\n"),
      process: `${process}\n机房判定：由组织名关键词推断（当前 IP 源未提供该字段）`,
      suggestion: "机房 IP 可能导致部分 AI / 流媒体风控；可尝试住宅/家宽节点。",
      metrics: { exitKind: kind, hosting: true, countryCode: countryCodeOf(info) },
    };
  }
  return {
    id: "exit-type",
    title: "出口类型",
    level,
    conclusion: detail.join("\n"),
    process,
    suggestion: suspected
      ? "机房 IP 可能导致部分 AI / 流媒体风控；可尝试住宅/家宽节点。"
      : undefined,
    metrics: {
      exitKind: kind,
      hosting: kind === "datacenter",
      countryCode: countryCodeOf(info),
    },
  };
}
