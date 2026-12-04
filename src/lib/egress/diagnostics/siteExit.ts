//! 代表性站点的出口是否一致，以及这个节点有没有同时出现 IPv4 和 IPv6。
//!
//! 流媒体 / AI / 商店各取一个已经在测的站点（TikTok、ChatGPT、App Store）。
//! 只从它们现有响应里的 Cloudflare `ip=` 记录出口，不为每个站点再发请求。
//! 另外只加一次双栈探测（先 IPv4 回显，再 IPv6 回显）。
//! 注册地和使用地只在详情里作弱提示，不写入出口类型，也不进评分。
import { fetchTextViaProxy } from "../fetchVia";
import type { CheckCard } from "../types";
import { UA } from "./probe";

/** 一个双栈探测：两个回显地址，都是现有允许的主机，不是一批新站点。 */
const DUAL_STACK_V4_URL = "https://api.ipify.org";
const DUAL_STACK_V6_URL = "https://ipv6.icanhazip.com";
/** 查已经拿到的出口地址的注册地。走节点的 mixed-port，不新开控制器。 */
const REGISTRATION_WHOIS_URL = "https://stat.ripe.net/data/whois/data.json?resource=";

const NO_ECHO = "响应里没有出口地址";

export type SiteGroup = "streaming" | "ai" | "store";

export type SiteExitSample = {
  id: string;
  title: string;
  group: SiteGroup;
  /** 规范化后的地址。null 表示这次响应没有带回出口。 */
  ip: string | null;
  /** 写进详情的地址，保留探测看到的写法。 */
  display: string | null;
};

/** 每类一个。商店只看 App Store，不再加 Google Play。 */
export const REPRESENTATIVE_SITES: readonly {
  id: string;
  title: string;
  group: SiteGroup;
}[] = [
  { id: "tiktok", title: "TikTok", group: "streaming" },
  { id: "chatgpt", title: "ChatGPT", group: "ai" },
  { id: "app-store", title: "App Store", group: "store" },
];

const V4 =
  /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

function expandIpv6(input: string): string | null {
  const t = input.toLowerCase();
  if (!t.includes(":") || t.includes(".")) return null;
  const halves = t.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (part: string) => (part === "" ? [] : part.split(":"));
  let groups: string[];
  if (halves.length === 2) {
    const left = groupsOf(halves[0] ?? "");
    const right = groupsOf(halves[1] ?? "");
    if (left.length + right.length > 7) return null;
    groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  } else {
    groups = groupsOf(halves[0] ?? "");
  }
  if (groups.length !== 8) return null;
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map((group) => group.padStart(4, "0")).join(":");
}

/** 比较用的地址。IPv4 映射的 IPv6 当成 IPv4，避免同址被说成两个出口。 */
export function canonicalIp(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  let t = raw.trim();
  if (!t) return null;
  if (t.startsWith("[") && t.endsWith("]")) t = t.slice(1, -1);
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(t);
  if (mapped?.[1] && V4.test(mapped[1])) return mapped[1];
  if (V4.test(t)) return t;
  return expandIpv6(t);
}

export function addressFamily(ip: string | null | undefined): "ipv4" | "ipv6" | null {
  const canonical = canonicalIp(ip);
  if (!canonical) return null;
  return canonical.includes(":") ? "ipv6" : "ipv4";
}

/**
 * Cloudflare trace 的 `ip=` 行。只认单独一行，不从普通 HTML 里抠地址。
 * 返回规范化地址；调用方要展示原文时再保留行里的写法。
 */
export function parseTraceExitIp(body: string): string | null {
  return readTraceExit(body)?.ip ?? null;
}

export function readTraceExit(body: string): { ip: string; display: string } | null {
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("ip=")) continue;
    const display = trimmed.slice(3).trim().split(/\s+/)[0] ?? "";
    const ip = canonicalIp(display);
    if (ip) return { ip, display: ip.includes(":") ? display : ip };
  }
  return null;
}

function readEchoBody(
  text: string,
  family: "ipv4" | "ipv6",
): { ip: string; display: string } | null {
  const display = text.trim().split(/\s+/)[0]?.replace(/^["']|["']$/g, "") ?? "";
  const ip = canonicalIp(display);
  if (!ip || addressFamily(ip) !== family) return null;
  return { ip, display: family === "ipv6" ? display : ip };
}

/**
 * 至少两个观察（主出口和/或站点回显）才能说不一致。
 * 只有一个地址，或者大家相同，都不标不一致。
 */
export function exitsInconsistent(
  primary: string | null | undefined,
  samples: readonly { ip: string | null }[],
): boolean {
  const primaryIp = canonicalIp(primary);
  const siteIps = samples
    .map((sample) => sample.ip)
    .filter((ip): ip is string => !!ip);
  const observed = [...(primaryIp ? [primaryIp] : []), ...siteIps];
  if (observed.length < 2) return false;
  return new Set(observed).size > 1;
}

export function sawBothFamilies(ips: readonly (string | null | undefined)[]): boolean {
  let v4 = false;
  let v6 = false;
  for (const ip of ips) {
    const family = addressFamily(ip);
    if (family === "ipv4") v4 = true;
    if (family === "ipv6") v6 = true;
  }
  return v4 && v6;
}

/** 两边都是两位国家码且不相同才提示。相同或缺一边都不写。 */
export function registrationMismatch(
  registered: string | null | undefined,
  used: string | null | undefined,
): { registered: string; used: string } | null {
  const reg = registered?.trim().toUpperCase() ?? "";
  const use = used?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(reg) || !/^[A-Z]{2}$/.test(use)) return null;
  if (reg === use) return null;
  return { registered: reg, used: use };
}

export function parseWhoisCountry(text: string): string | null {
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  const records = (data as { data?: { records?: unknown } })?.data?.records;
  if (!Array.isArray(records)) return null;
  for (const record of records) {
    if (!Array.isArray(record)) continue;
    for (const item of record) {
      if (!item || typeof item !== "object") continue;
      const key = String((item as { key?: unknown }).key ?? "");
      if (key.toLowerCase() !== "country") continue;
      const value = String((item as { value?: unknown }).value ?? "")
        .trim()
        .toUpperCase();
      if (/^[A-Z]{2}$/.test(value)) return value;
    }
  }
  return null;
}

export function siteExitsFromCards(cards: readonly CheckCard[]): SiteExitSample[] {
  return REPRESENTATIVE_SITES.map((site) => {
    const card = cards.find((item) => item.id === site.id);
    const raw = card?.metrics?.siteExitIp;
    const ip = typeof raw === "string" ? canonicalIp(raw) : null;
    return {
      ...site,
      ip,
      display: ip,
    };
  });
}

export function annotateExitIpCard(
  card: CheckCard,
  input: {
    samples: readonly SiteExitSample[];
    ipv4: string | null;
    ipv6: string | null;
    ipv4Display?: string | null;
    ipv6Display?: string | null;
    registeredCountry: string | null;
    usageCountry: string | null;
  },
): CheckCard {
  const primary = typeof card.metrics?.exitIp === "string" ? card.metrics.exitIp : null;
  const inconsistent = exitsInconsistent(primary, input.samples);
  const dualStack = sawBothFamilies([
    primary,
    input.ipv4,
    input.ipv6,
    ...input.samples.map((sample) => sample.ip),
  ]);
  const mismatch = registrationMismatch(input.registeredCountry, input.usageCountry);
  const lines = [
    (card.conclusion ?? "").trim(),
    "",
    "各站出口",
    ...input.samples.map(
      (sample) => `${sample.title}：${sample.display ?? NO_ECHO}`,
    ),
    "",
    "地址族",
    `IPv4：${input.ipv4Display || input.ipv4 || "无"}`,
    `IPv6：${input.ipv6Display || input.ipv6 || "无"}`,
  ];
  if (inconsistent) lines.push("", "看到的出口地址不一致。");
  if (dualStack) lines.push("", "同时看到 IPv4 和 IPv6。");
  if (mismatch) {
    lines.push(
      "",
      `注册地 ${mismatch.registered} 与使用地 ${mismatch.used} 不一致。这只是地点对照，不代表出口类型。`,
    );
  }
  return {
    ...card,
    conclusion: lines.filter((line, index, all) => !(line === "" && all[index - 1] === "")).join("\n"),
    metrics: {
      ...card.metrics,
      siteExits: input.samples.map((sample) => ({
        id: sample.id,
        title: sample.title,
        ip: sample.ip,
      })),
      exitInconsistent: inconsistent,
      dualStack,
      registrationMismatch: mismatch,
    },
  };
}

async function readFamily(
  url: string,
  family: "ipv4" | "ipv6",
  mixedPort: number | null | undefined,
  signal?: AbortSignal,
): Promise<{ ip: string; display: string } | null> {
  if (signal?.aborted) return null;
  try {
    const response = await fetchTextViaProxy(url, {
      mixedPort: mixedPort ?? null,
      timeoutMs: 3000,
      signal,
      userAgent: UA,
    });
    if (!response.ok || !response.text) return null;
    return readEchoBody(response.text, family);
  } catch {
    return null;
  }
}

/** 一次双栈探测。顺序请求，避免再占满代理池。失败就是没看到，不改出口类型。 */
export async function probeDualStack(
  mixedPort?: number | null,
  signal?: AbortSignal,
): Promise<{
  ipv4: string | null;
  ipv6: string | null;
  ipv4Display: string | null;
  ipv6Display: string | null;
}> {
  const v4 = await readFamily(DUAL_STACK_V4_URL, "ipv4", mixedPort, signal);
  const v6 = await readFamily(DUAL_STACK_V6_URL, "ipv6", mixedPort, signal);
  return {
    ipv4: v4?.ip ?? null,
    ipv6: v6?.ip ?? null,
    ipv4Display: v4?.display ?? null,
    ipv6Display: v6?.display ?? null,
  };
}

/** 注册地。没有出口地址或没有使用地时不查。失败返回 null，详情里就不写这句。 */
export async function fetchRegistrationCountry(
  ip: string,
  mixedPort?: number | null,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!ip || signal?.aborted) return null;
  const url = `${REGISTRATION_WHOIS_URL}${encodeURIComponent(ip)}`;
  try {
    const response = await fetchTextViaProxy(url, {
      mixedPort: mixedPort ?? null,
      timeoutMs: 3000,
      signal,
      userAgent: UA,
    });
    if (!response.ok || !response.text) return null;
    return parseWhoisCountry(response.text);
  } catch {
    return null;
  }
}

export async function observeExitShape(
  mixedPort: number | null | undefined,
  exit: { ip: string | null; countryCode: string | null },
  signal?: AbortSignal,
): Promise<{
  ipv4: string | null;
  ipv6: string | null;
  ipv4Display: string | null;
  ipv6Display: string | null;
  registeredCountry: string | null;
}> {
  const usage = exit.countryCode?.trim() ?? "";
  const registeredCountry =
    exit.ip && /^[A-Za-z]{2}$/.test(usage)
      ? await fetchRegistrationCountry(exit.ip, mixedPort, signal)
      : null;
  const dual = await probeDualStack(mixedPort, signal);
  return { ...dual, registeredCountry };
}
