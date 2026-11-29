/**
 * Resolve which node the user is actually on from the /proxies map, and locate
 * the authoritative Selector group(s) needed to temporarily switch to a target
 * leaf node and cleanly restore afterwards.
 *
 * Preferred groups (Proxy, GLOBAL, 节点选择, …) are followed through nested
 * Selector / URLTest / Fallback / LoadBalance chains until a real leaf.
 * DIRECT, REJECT, PASS, and other group names are never returned.
 *
 * After a subscription switch the main picker is often renamed (「🚀 节点选择」)
 * and policy groups (NETFLIX, AI, Telegram, …) disagree on `now`. An exact
 * preferred name that chains to a leaf still wins. Otherwise a Selector whose
 * name looks like the main picker (选择 / proxy, including an emoji prefix)
 * wins — even when it only lists other groups and the real node is further
 * down the chain. If there is no such name, the Selector with the most real
 * leaves wins. Null only when that is still ambiguous, or the main picker
 * itself is sitting on DIRECT.
 *
 * Which group carries mixed-port traffic depends on Clash mode (`options.mode`,
 * from GET /configs):
 * - `global`: GLOBAL is the switch / 「使用中」 group.
 * - `rule` (and any other non-global mode, including a missing mode): GLOBAL is
 *   not that group when a real main picker exists (`Proxy`, `节点选择` /
 *   `😣 节点选择` / `🚀 节点选择`, `手动选择`, …). A GLOBAL selector sitting on
 *   a real node must not hide the main picker.
 * - `direct`: traffic does not go through a proxy selector. Current node is
 *   null and a node test must fail instead of switching some group and
 *   reporting that path.
 */
import { IGNORE_PROXY_TYPES, JUNK_NAME_KEYWORDS, type ProxyInfo } from "./types";

const GROUP_TYPES = new Set(["Selector", "URLTest", "Fallback", "LoadBalance"]);

/** User-facing selector groups, most authoritative first. */
export const PREFER_GROUP_NAMES = [
  "Proxy",
  "GLOBAL",
  "proxy",
  "SELECT",
  "节点选择",
  "手动选择",
  "自动选择",
];

const MAX_HOPS = 8;

/** Clash running mode as it affects which selector carries mixed-port traffic. */
export type ClashTrafficMode = "global" | "rule" | "direct";

export type ProxyResolveOptions = {
  /**
   * GET /configs `mode`. Omitted or unknown non-global values are treated as
   * rule: do not let GLOBAL outrank a real main picker.
   */
  mode?: string | null;
};

/**
 * `global` is the only mode where the GLOBAL selector carries mixed-port traffic.
 * `direct` bypasses proxies. Everything else (rule, script, missing) follows rules.
 */
export function normalizeClashMode(
  mode: string | null | undefined,
): ClashTrafficMode | undefined {
  if (typeof mode !== "string") return undefined;
  const m = mode.trim().toLowerCase();
  if (!m) return undefined;
  if (m === "global") return "global";
  if (m === "direct") return "direct";
  return "rule";
}

/** Shown when a node test would not traverse any proxy selector. */
export const DIRECT_MODE_BLOCK_MESSAGE =
  "当前是直连模式，流量不经过节点，没法检测。请先在 Clash 里改成规则或全局模式。";

export function nodeTestBlockReason(
  mode: string | null | undefined,
): string | null {
  return normalizeClashMode(mode) === "direct" ? DIRECT_MODE_BLOCK_MESSAGE : null;
}

function isJunkName(name: string): boolean {
  if (name.startsWith("PASS") || name.startsWith("REJECT")) return true;
  return JUNK_NAME_KEYWORDS.some((k) => name.includes(k));
}

/** A real leaf proxy: exists, not a group/pseudo type (Direct/Reject/Pass…), not junk. */
function isRealLeaf(
  proxies: Record<string, ProxyInfo>,
  name: string | undefined,
): name is string {
  if (!name) return false;
  const p = proxies[name];
  if (!p) return false;
  if (IGNORE_PROXY_TYPES.has(p.type)) return false;
  return !isJunkName(name);
}

function isSelectorType(p: ProxyInfo | undefined): boolean {
  return (p?.type ?? "").toLowerCase() === "selector";
}

function isGroupType(p: ProxyInfo | undefined): boolean {
  if (!p?.type) return false;
  if (GROUP_TYPES.has(p.type)) return true;
  const lower = p.type.toLowerCase();
  return (
    lower === "selector" ||
    lower === "urltest" ||
    lower === "fallback" ||
    lower === "loadbalance"
  );
}

/**
 * 3 = main picker (节点选择 / proxy / …), 2 = some other「选择」group,
 * 1 = name mentions 节点 (often a region subgroup), 0 = neither.
 */
export function selectorNameRank(name: string): number {
  const lower = name.toLowerCase();
  if (
    name.includes("节点选择") ||
    name.includes("手动选择") ||
    name.includes("选择节点") ||
    name.includes("代理选择") ||
    name.includes("选择代理") ||
    lower.includes("proxy") ||
    lower === "select"
  ) {
    return 3;
  }
  if (name.includes("选择")) return 2;
  if (name.includes("节点")) return 1;
  return 0;
}

/** Walk `now` through nested groups until a real leaf. Cycles and DIRECT stop as null. */
function followToLeaf(
  proxies: Record<string, ProxyInfo>,
  start: string,
): string | null {
  const seen = new Set<string>();
  let current: string | undefined = start;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (!current || seen.has(current)) return null;
    seen.add(current);
    if (isRealLeaf(proxies, current)) return current;
    const group: ProxyInfo | undefined = proxies[current];
    if (!group || !isGroupType(group)) return null;
    current = group.now;
  }
  return null;
}

function countRealLeaves(
  proxies: Record<string, ProxyInfo>,
  group: ProxyInfo,
): number {
  let n = 0;
  for (const name of group.all ?? []) {
    if (isRealLeaf(proxies, name)) n++;
  }
  return n;
}

interface Cand {
  group: string;
  leaf: string;
  leaves: number;
  rank: number;
  selector: boolean;
}

/** Highest rank, then most real leaves. Different leaves at that peak → null. */
function uniqueCandByRank(cands: Cand[]): Cand | null {
  return uniqueCandBy(cands, (c) => [c.rank, c.leaves]);
}

/** Most real leaves, then higher name rank. Different leaves at that peak → null. */
function uniqueCandBySize(cands: Cand[]): Cand | null {
  return uniqueCandBy(cands, (c) => [c.leaves, c.rank]);
}

function uniqueCandBy(
  cands: Cand[],
  key: (c: Cand) => [number, number],
): Cand | null {
  if (cands.length === 0) return null;
  let best = key(cands[0]);
  for (const c of cands) {
    const k = key(c);
    if (k[0] > best[0] || (k[0] === best[0] && k[1] > best[1])) best = k;
  }
  const top = cands.filter((c) => {
    const k = key(c);
    return k[0] === best[0] && k[1] === best[1];
  });
  const leaf = top[0].leaf;
  return top.every((c) => c.leaf === leaf) ? top[0] : null;
}

function resolvePrimaryEntry(
  proxies: Record<string, ProxyInfo>,
  options?: ProxyResolveOptions,
): { group: string; leaf: string } | null {
  const mode = normalizeClashMode(options?.mode);
  if (mode === "direct") return null;

  // Global mode: mixed-port traffic follows GLOBAL only. A main picker that
  // points somewhere else is not the exit, and GLOBAL→DIRECT is not a node.
  if (mode === "global" && proxies.GLOBAL) {
    const leaf = followToLeaf(proxies, "GLOBAL");
    return leaf ? { group: "GLOBAL", leaf } : null;
  }

  for (const g of PREFER_GROUP_NAMES) {
    // In rule mode (and when mode is unknown) GLOBAL is not the traffic group
    // just because its `now` is a real leaf. Verge keeps GLOBAL on a node while
    // mixed-port still follows `节点选择`.
    if (g === "GLOBAL") continue;
    if (!proxies[g]) continue;
    const leaf = followToLeaf(proxies, g);
    if (leaf) return { group: g, leaf };
  }

  const strong: Cand[] = [];
  let sawStrongSelector = false;
  const resolved: Cand[] = [];

  for (const [name, p] of Object.entries(proxies)) {
    if (!isGroupType(p)) continue;
    // Same hole as the prefer list: a GLOBAL leaf must not beat a renamed
    // main picker, and must not beat "largest selector" when other groups exist.
    if (name === "GLOBAL") continue;
    const rank = selectorNameRank(name);
    const selector = isSelectorType(p);
    if (selector && rank >= 2) sawStrongSelector = true;
    const leaf = followToLeaf(proxies, name);
    if (!leaf) continue;
    const cand: Cand = {
      group: name,
      leaf,
      leaves: countRealLeaves(proxies, p),
      rank,
      selector,
    };
    resolved.push(cand);
    if (selector && rank >= 2) strong.push(cand);
  }

  // A renamed main picker (「🚀 节点选择」) owns the answer. If every such
  // selector is on DIRECT, do not borrow a niche policy group's node — or GLOBAL.
  if (sawStrongSelector) {
    const hit = uniqueCandByRank(strong);
    return hit ? { group: hit.group, leaf: hit.leaf } : null;
  }

  if (resolved.length > 0) {
    const only = resolved[0].leaf;
    if (resolved.every((c) => c.leaf === only)) {
      const firstSel = resolved.find((c) => c.selector) ?? resolved[0];
      return { group: firstSel.group, leaf: firstSel.leaf };
    }
    const selectors = resolved.filter((c) => c.selector);
    const hit = uniqueCandBySize(selectors.length > 0 ? selectors : resolved);
    return hit ? { group: hit.group, leaf: hit.leaf } : null;
  }

  // Nothing else can name a leaf (minimal config whose only selector is GLOBAL).
  const globalLeaf = followToLeaf(proxies, "GLOBAL");
  return globalLeaf ? { group: "GLOBAL", leaf: globalLeaf } : null;
}

export function resolveCurrentProxy(
  proxies: Record<string, ProxyInfo>,
  options?: ProxyResolveOptions,
): string | null {
  return resolvePrimaryEntry(proxies, options)?.leaf ?? null;
}

/**
 * Effective leaf of the group that carries mixed-port traffic.
 * Direct mode is never a proxy leaf. After a temporary switch this must equal
 * the node under test — a shared exit IP is not evidence either way.
 */
export function effectiveTrafficLeaf(
  proxies: Record<string, ProxyInfo>,
  options?: ProxyResolveOptions,
): string | null {
  return resolveCurrentProxy(proxies, options);
}

export function switchedLeafMatches(
  proxies: Record<string, ProxyInfo>,
  targetNode: string,
  options?: ProxyResolveOptions,
): boolean {
  if (!targetNode) return false;
  if (normalizeClashMode(options?.mode) === "direct") return false;
  return effectiveTrafficLeaf(proxies, options) === targetNode;
}

/** Rust `mihomo_list_nodes` 返回的一条真实节点（只带 name + type 就够判定用）。 */
export type SlimNodeLike = { name: string; type: string };

/** Rust `mihomo_list_nodes` 返回的一条策略组摘要（`all` 原样搬运，不做计数）。 */
export type SlimGroupLike = {
  name: string;
  type: string;
  now?: string | null;
  all?: string[] | null;
};

/**
 * 把 Rust 的轻量返回（节点表 + 组表）拼回 `resolveCurrentProxy` 需要的 proxies 字典。
 *
 * 判定只用到三类信息：条目的 `type`、组的 `now`、组的 `all`。真实节点的能力位
 * （udp / delay / alive）在这份字典里刻意不带，避免有人误以为可以在这里读它们。
 *
 * 语料对拍见 `tests/fixtures/proxies/` + `currentProxyFixtures.test.ts`：Rust 侧
 * 只保证「组表搬运无损」，判定规则在这里（且只在这里）有一份实现。
 */
export function buildProxyMapFromSlim(
  nodes: readonly SlimNodeLike[],
  groups: readonly SlimGroupLike[],
): Record<string, ProxyInfo> {
  const map: Record<string, ProxyInfo> = {};
  for (const n of nodes) {
    map[n.name] = { name: n.name, type: n.type };
  }
  for (const g of groups) {
    map[g.name] = {
      name: g.name,
      type: g.type,
      now: g.now ?? undefined,
      all: g.all ?? undefined,
    };
  }
  return map;
}

/** 从 Rust 轻量返回里判定当前节点（GUI 主路径用；规则模式同样能识别主选择组）。 */
export function resolveCurrentProxyFromSlim(
  nodes: readonly SlimNodeLike[],
  groups: readonly SlimGroupLike[],
  options?: ProxyResolveOptions,
): string | null {
  return resolveCurrentProxy(buildProxyMapFromSlim(nodes, groups), options);
}

export type SelectorSnapshot = {
  group: string;
  /** 该策略组当前选中的节点（或子组）名 */
  now: string | null;
  /**
   * 当存在嵌套分组或规则分流组时，记录所有受影响策略组的原始状态，
   * 以便切回时按逆序 100% 恢复用户原来的分组结构。
   */
  restoreChain?: Array<{ group: string; now: string }>;
  /**
   * Traffic leaf from the same `/proxies` read (`resolveCurrentProxy`).
   * `now` may be a child group; the in-use badge matches this leaf.
   * Absent when the snapshot was built without a proxy map.
   */
  leaf?: string | null;
};

/**
 * Copy the resolved traffic leaf onto a selector snapshot from the same proxy map.
 * Callers that only have `now` must not treat that string as the badge: it can be
 * a nested group name.
 */
export function attachTrafficLeaf(
  snap: SelectorSnapshot,
  proxies: Record<string, ProxyInfo>,
  options?: ProxyResolveOptions,
): SelectorSnapshot {
  return { ...snap, leaf: resolveCurrentProxy(proxies, options) };
}

/**
 * 在 proxies 字典里解析主控 Selector 策略组快照（纯函数，供 client.ts 与单测共用）。
 *
 * 规则：
 * 1. `mode=direct`：没有可测的代理路径，返回 null（调用方必须明确失败，不能静默测）。
 * 2. `mode=global`：切换组就是 `GLOBAL`（哪怕它当前停在 DIRECT，测节点时要切的也是它）。
 * 3. 规则模式（以及没读到 mode）：绝不把 `GLOBAL` 当主切换组，只要还存在真正的主选择组
 *    （含 emoji 前缀的 `节点选择`）。`GLOBAL` 停在真实节点上也不行——规则模式的混合端口
 *    流量不跟 GLOBAL。`GLOBAL` 停在 DIRECT 时同样跳过。
 * 4. 优先取与 `resolveCurrentProxy` 同一权威主 Selector（如 `Proxy`、`🔰 节点选择`、`🚀 节点选择` 或节点最多的主组）。
 *    策略组（NETFLIX / AI / Telegram）不能因为 `now` 是叶子就被当成主切换组。
 * 5. 若主组通过嵌套子组（如 `🔰 节点选择` -> `♻️ 自动选择` 或 `🇭🇰 香港节点`）指向叶子，
 *    将整条 Selector 链记入 `restoreChain`，确保测完后即便切过主组也能恢复回原来的子组。
 */
export function resolveSelectorSnapshotFromMap(
  proxies: Record<string, ProxyInfo>,
  nodeName?: string | null,
  options?: ProxyResolveOptions,
): SelectorSnapshot | null {
  const isSwitchable = (p: ProxyInfo | undefined) => {
    if (!p) return false;
    const t = (p.type || "").toLowerCase();
    return t === "selector" || t === "urltest" || t === "fallback";
  };

  // 收集从根组沿着 now 向下走的所有可切换组链条
  const buildChain = (rootGroup: string): Array<{ group: string; now: string }> => {
    const chain: Array<{ group: string; now: string }> = [];
    const seen = new Set<string>();
    let cur: string | undefined = rootGroup;
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      if (!cur || seen.has(cur)) break;
      seen.add(cur);
      const p: ProxyInfo | undefined = proxies[cur];
      if (!p || !isGroupType(p)) break;
      if (isSelectorType(p) && p.now) {
        chain.push({ group: cur, now: p.now });
      }
      cur = p.now;
    }
    return chain;
  };

  const mode = normalizeClashMode(options?.mode);
  if (mode === "direct") return null;

  // Global mode: the traffic group is GLOBAL even when `now` is DIRECT
  // (a test switches GLOBAL itself). Do not fall through to 节点选择.
  if (mode === "global" && proxies.GLOBAL && isSwitchable(proxies.GLOBAL)) {
    const chain = buildChain("GLOBAL");
    return {
      group: "GLOBAL",
      now: proxies.GLOBAL.now ?? nodeName ?? null,
      ...(chain.length > 1 ? { restoreChain: chain } : {}),
    };
  }

  // 1) 先用权威主组识别算法找当前真正生效的顶层策略组
  const primary = resolvePrimaryEntry(proxies, options);
  if (primary) {
    const p = proxies[primary.group];
    // 若顶层本身是 URLTest（例如「自动选择」），找引用它的外层主 Selector
    let rootGroup = primary.group;
    if (!isSelectorType(p)) {
      for (const [gName, gInfo] of Object.entries(proxies)) {
        if (isSelectorType(gInfo) && gInfo.now === primary.group) {
          rootGroup = gName;
          break;
        }
      }
    }
    const rootInfo = proxies[rootGroup];
    if (rootInfo && isSwitchable(rootInfo)) {
      const chain = buildChain(rootGroup);
      // 其它 Selector（专项组，或规则实际走的 PROXY）当前停在叶子或 DIRECT 时一并记下，
      // 测完按这条链切回，避免只恢复名字更优先的「节点选择」。
      const fullChain = [...chain, ...otherSelectorRestore(proxies, rootGroup, chain)];
      return {
        group: rootGroup,
        now: rootInfo.now ?? nodeName ?? null,
        ...(fullChain.length > 1 ? { restoreChain: fullChain } : {}),
      };
    }
  }

  // 2) 若指定了 nodeName，按权威度排序寻找包含该节点的 Selector（排除停在 DIRECT 的 GLOBAL）
  const scored: Array<{ name: string; score: number; leaves: number }> = [];
  for (const [name, p] of Object.entries(proxies)) {
    if (!isSwitchable(p)) continue;
    if (nodeName && !p.all?.includes(nodeName)) continue;
    if (!nodeName && !p.now) continue;

    // 规则模式（以及未知 mode）下 GLOBAL 不是流量组：停在 DIRECT 或停在真实节点都不优先。
    // 只有 mode=global 才让 GLOBAL 参与打分。
    const isGlobalDirect =
      name === "GLOBAL" && (!p.now || p.now === "DIRECT" || p.now === "REJECT");
    const globalNotTraffic = name === "GLOBAL" && mode !== "global";
    const exactPreferIdx = PREFER_GROUP_NAMES.indexOf(name);
    const rank = selectorNameRank(name);
    const selBonus = isSelectorType(p) ? 100 : 0;
    const globalPenalty = isGlobalDirect || globalNotTraffic ? -500 : 0;
    const preferBonus =
      exactPreferIdx >= 0 && !isGlobalDirect ? (20 - exactPreferIdx) * 10 : 0;
    const leaves = countRealLeaves(proxies, p);
    const score = selBonus + preferBonus + rank * 30 + globalPenalty;
    scored.push({ name, score, leaves });
  }

  scored.sort((a, b) => b.score - a.score || b.leaves - a.leaves);
  const best = scored[0]?.name;
  if (!best) return null;
  const now = proxies[best]?.now ?? nodeName ?? null;
  const chain = buildChain(best);
  const fullChain = [...chain, ...otherSelectorRestore(proxies, best, chain)];
  return {
    group: best,
    now,
    ...(fullChain.length > 1 ? { restoreChain: fullChain } : {}),
  };
}

/**
 * Selectors we may switch away from, besides the root, so the end of a test can
 * put them back. A group parked on DIRECT still counts: that is a real prior
 * choice, not "no group".
 */
function otherSelectorRestore(
  proxies: Record<string, ProxyInfo>,
  rootGroup: string,
  chain: Array<{ group: string; now: string }>,
): Array<{ group: string; now: string }> {
  const extras: Array<{ group: string; now: string }> = [];
  for (const [gName, gInfo] of Object.entries(proxies)) {
    if (gName === rootGroup || gName === "GLOBAL") continue;
    if (!isSelectorType(gInfo) || !gInfo.now) continue;
    if (chain.some((c) => c.group === gName)) continue;
    const parkedOnDirect = gInfo.now === "DIRECT" || gInfo.now === "REJECT";
    if (
      (isRealLeaf(proxies, gInfo.now) || parkedOnDirect) &&
      countRealLeaves(proxies, gInfo) > 0
    ) {
      extras.push({ group: gName, now: gInfo.now });
    }
  }
  return extras;
}

/**
 * 给定目标节点 `targetNode`，在 `proxies` 中计算需要执行的切换步骤 `Array<{ group, name }>`。
 *
 * 兼容所有主流机场分组形态：
 * 1. **扁平主组**（`🔰 节点选择` 的 `all` 直接包含 `targetNode`）：
 *    直接切换 `[{ group: "🔰 节点选择", name: targetNode }]`。
 * 2. **地区/嵌套子组**（`🚀 节点选择` 的 `all` 只有 `["🇭🇰 香港节点", "🇺🇸 美国节点"]`，而 `🇺🇸 美国节点` 的 `all` 包含 `targetNode`）：
 *    返回两步：`[{ group: "🇺🇸 美国节点", name: targetNode }, { group: "🚀 节点选择", name: "🇺🇸 美国节点" }]`，
 *    确保主入口真正导流到该目标节点。
 * 3. **专项分流组覆盖**（例如测 AI / Netflix / Google 时，如果配置中存在独立的 `🤖 人工智能`、`🎥 NETFLIX`、`🌍 国外媒体` 等 Selector，
 *    且该组当前没有指向主组、而是独立选了别的节点，同时它的 `all` 包含主组或目标节点）：
 *    自动同步切换，防止主组切了但专项流量仍走旧节点。
 */
export function resolveSwitchPlanFromMap(
  proxies: Record<string, ProxyInfo>,
  targetNode: string,
  primaryGroupHint?: string | null,
  options?: ProxyResolveOptions,
): Array<{ group: string; name: string }> {
  const mode = normalizeClashMode(options?.mode);
  if (mode === "direct") return [];

  const snap = resolveSelectorSnapshotFromMap(proxies, targetNode, options);
  // The mode-aware snapshot wins over a caller hint. In rule mode a hint of
  // GLOBAL (the old bug: one snapshot group reused for every node) must not
  // override `节点选择`. GLOBAL is the switch target only in global mode, or
  // when it is genuinely the only selector.
  let mainGroup: string | null;
  if (mode === "global") {
    mainGroup = proxies.GLOBAL ? "GLOBAL" : (snap?.group ?? primaryGroupHint ?? null);
  } else {
    const snapped =
      snap?.group && snap.group !== "GLOBAL" ? snap.group : null;
    const hinted =
      primaryGroupHint && primaryGroupHint !== "GLOBAL" ? primaryGroupHint : null;
    mainGroup = snapped ?? hinted ?? snap?.group ?? null;
  }

  const isSelector = (name: string) => isSelectorType(proxies[name]);

  // 能在最多 3 层 Selector 内把 group 切到 targetNode 的路径（从下往上切换）
  const findPathFromGroup = (
    startGroup: string,
  ): Array<{ group: string; name: string }> | null => {
    const g0 = proxies[startGroup];
    if (!g0 || !isSelector(startGroup)) return null;
    if (g0.all?.includes(targetNode)) {
      return [{ group: startGroup, name: targetNode }];
    }
    // 二级嵌套：startGroup -> childGroup (Selector) -> targetNode
    for (const child of g0.all ?? []) {
      const g1 = proxies[child];
      if (!g1 || !isSelector(child)) continue;
      if (g1.all?.includes(targetNode)) {
        return [
          { group: child, name: targetNode },
          { group: startGroup, name: child },
        ];
      }
      // 三级嵌套：startGroup -> child -> grandChild (Selector) -> targetNode
      for (const grand of g1.all ?? []) {
        const g2 = proxies[grand];
        if (!g2 || !isSelector(grand)) continue;
        if (g2.all?.includes(targetNode)) {
          return [
            { group: grand, name: targetNode },
            { group: child, name: grand },
            { group: startGroup, name: child },
          ];
        }
      }
    }
    return null;
  };

  if (mainGroup) {
    const plan = findPathFromGroup(mainGroup);
    if (plan) return plan;
  }

  // 全局模式流量只跟 GLOBAL。主组够不着目标时不能改去切别的组。
  if (mode === "global") return [];

  // 主组（往往是名字更优先的「节点选择」）不含这个节点时，不要因此报切换失败。
  // 规则模式下若恰好还有一个 Selector 含该节点（例如流量走 PROXY），就切那一个。
  // 有两个及以上都含该节点时分不清谁在承载探针，保持空计划，不猜。
  const candidates: Array<Array<{ group: string; name: string }>> = [];
  for (const name of Object.keys(proxies)) {
    if (name === "GLOBAL" || name === mainGroup) continue;
    const plan = findPathFromGroup(name);
    if (plan) candidates.push(plan);
  }
  return candidates.length === 1 ? candidates[0]! : [];
}

/**
 * 计划里最外层组沿 `now` 走到的叶子是不是目标。
 * 用来确认「这次实际切换的组」已经落到目标上，而不是另一个名字更优先、但不含该节点的组。
 */
export function switchPlanApplied(
  proxies: Record<string, ProxyInfo>,
  steps: ReadonlyArray<{ group: string; name: string }>,
  targetNode: string,
  options?: ProxyResolveOptions,
): boolean {
  if (!targetNode || steps.length === 0) return false;
  if (normalizeClashMode(options?.mode) === "direct") return false;
  const root = steps[steps.length - 1];
  if (!root) return false;
  return followToLeaf(proxies, root.group) === targetNode;
}
