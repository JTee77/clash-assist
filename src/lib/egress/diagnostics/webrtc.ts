//! WebRTC 泄漏检测：浏览器 STUN 收集 ICE 候选，与代理出口比对判泄漏。
import { classifyWebRtc, candidateScope, localeCountry } from "../leakMatrix";
import type { WebRtcCandidateType } from "../leakMatrix";
import { fetchIpCountry } from "./exitIp";
import type { CheckCard, ExitIpInfo } from "../types";

type IceCand = {
  type: string;
  address: string;
  protocol: string;
  raw: string;
  scope: "private" | "public" | "unknown";
};

/**
 * A3: Browser STUN gather — 用已知代理出口比对候选（确定性改造）。
 * 真正的泄漏信号是"公网候选 ≠ 代理出口"，据此把三类明确分开而非统统 warn。
 */
export async function checkWebRtcLeak(
  exit?: ExitIpInfo | null,
  mixedPort?: number | null,
  /** 真实归属参照（由 envRun 实测/推断后传入）；不传时退回系统区域启发式 */
  realCountryOverride?: string | null,
  signal?: AbortSignal,
): Promise<CheckCard> {
  const RTCPeer =
    typeof window !== "undefined"
      ? (window as unknown as { RTCPeerConnection?: typeof RTCPeerConnection })
          .RTCPeerConnection
      : undefined;

  const proxyExitIps = [exit?.ip].filter((x): x is string => !!x);

  if (!RTCPeer) {
    const v = classifyWebRtc({ apiAvailable: false, gatherFailed: false, candidates: [] });
    return {
      id: "webrtc",
      title: "WebRTC",
      level: v.level,
      conclusion: v.conclusion,
      process:
        "嵌入式 WebView 可能禁用 WebRTC，本环境测不了。\n测了什么：无（API 缺失）。\n可在系统浏览器用 chrome://webrtc-internals 或 BrowserLeaks 复核。",
    };
  }

  const candidates: IceCand[] = [];
  let failMsg: string | null = null;

  try {
    const pc = new RTCPeer({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        // 规则模式常把国内地址 DIRECT。只问 Google 时，STUN 走代理，直连地址不会出现。
        { urls: "stun:stun.chat.bilibili.com:3478" },
        { urls: "stun:stun.miwifi.com:3478" },
        { urls: "stun:stun.hitv.com:3478" },
      ],
    });

    const gatherDone = new Promise<void>((resolve) => {
      const timer = setTimeout(() => resolve(), 4000);
      const stop = () => {
        clearTimeout(timer);
        try { pc.close(); } catch { /* already closed */ }
        resolve();
      };
      if (signal?.aborted) stop();
      else signal?.addEventListener("abort", stop, { once: true });
      pc.onicecandidate = (ev) => {
        if (!ev.candidate) {
          clearTimeout(timer);
          resolve();
          return;
        }
        const c = ev.candidate;
        const candStr = c.candidate || "";
        // candidate: foundation component protocol priority ip port typ type …
        const parts = candStr.split(" ");
        const typIdx = parts.indexOf("typ");
        const typ = typIdx >= 0 ? parts[typIdx + 1] ?? "unknown" : "unknown";
        const address = (c as RTCIceCandidate & { address?: string }).address
          || (parts.length > 4 ? parts[4] : "")
          || "";
        const protocol = (c as RTCIceCandidate & { protocol?: string }).protocol
          || (parts.length > 2 ? parts[2] : "")
          || "";
        if (!address) return;
        const scope = candidateScope(address);
        candidates.push({
          type: typ,
          address,
          protocol,
          raw: candStr,
          scope,
        });
      };
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(timer);
          resolve();
        }
      };
    });

    pc.createDataChannel("egress-check");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await gatherDone;
    pc.close();
  } catch (e) {
    failMsg = e instanceof Error ? e.message : String(e);
  }

  const uniq = new Map<string, IceCand>();
  for (const c of candidates) {
    const key = `${c.type}|${c.address}|${c.protocol}`;
    if (!uniq.has(key)) uniq.set(key, c);
  }
  const list = [...uniq.values()];

  // 归属地判定要素：对"公网、非 relay、≠出口"的候选查归属国（最多 3 个，顺序），
  // 真实归属参照来自系统区域。查不到归属的地址保持未知 → 按旧口径处理。
  const geoCountryByAddr: Record<string, string | null> = {};
  const realCountry =
    realCountryOverride !== undefined ? realCountryOverride : localeCountry();
  const needGeo = [
    ...new Set(
      list
        .filter(
          (c) =>
            c.scope === "public" &&
            normalizeIceType(c.type) !== "relay" &&
            !proxyExitIps.includes(c.address),
        )
        .map((c) => c.address),
    ),
  ].slice(0, 3);
  for (const addr of needGeo) {
    geoCountryByAddr[addr] = await fetchIpCountry(addr, mixedPort ?? null);
  }

  const verdict = classifyWebRtc({
    apiAvailable: true,
    gatherFailed: !!failMsg,
    proxyExitIps,
    geoCountryByAddr,
    realCountry,
    candidates: list.map((c) => ({
      type: normalizeIceType(c.type),
      address: c.address,
      scope: c.scope,
    })),
  });

  const detailLines = [
    ...list.map((c) => `${c.type} ${c.scope} ${c.protocol} ${c.address}`),
    `代理出口 IP：${proxyExitIps.join(", ") || "无（先做环境检查/出口 IP 才能精确比对）"}`,
    ...verdict.rationale,
    failMsg ? `收集报错：${failMsg}` : "",
    verdict.suggestion ?? "",
    "测了什么：浏览器 RTCPeerConnection，Google STUN 以及哔哩哔哩、小米、芒果 TV 的 STUN。约 4s 收集，公网候选与代理出口、真实归属比对。",
  ].filter(Boolean);

  return {
    id: "webrtc",
    title: "WebRTC",
    level: verdict.level,
    conclusion: verdict.conclusion,
    process: detailLines.join("\n"),
  };
}

/** 归一 ICE 候选类型到 leakMatrix 的联合；未知一律 unknown。 */
function normalizeIceType(t: string): WebRtcCandidateType {
  const k = t.toLowerCase();
  if (k === "host" || k === "srflx" || k === "prflx" || k === "relay") return k;
  return "unknown";
}

/** Sync placeholder kept for type imports; prefer checkWebRtcLeak(). */
export function webrtcCard(): CheckCard {
  return {
    id: "webrtc",
    title: "WebRTC",
    level: "unknown",
    conclusion: "请调用异步 checkWebRtcLeak()",
  };
}
