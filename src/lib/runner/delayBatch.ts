import type { NodeScoreResult } from "../score";

/** 「测全部」预检确认是这个节点自己失败时写入的原因。界面用这句话，不用缩写。 */
export const DELAY_PROBE_FAILURE_REASON = "延迟探测失败，按不可用处理。";

/**
 * 短于一次延迟探测超时（5 秒）。
 * 整批在这个窗口里结束，来不及是逐个节点等到超时。
 */
export const BATCH_PROBE_FAILURE_WINDOW_MS = 3_000;

/** 与「测全部」预检并发一致。 */
export const PRECHECK_CONCURRENCY = 12;

export const DELAY_PROBE_TIMEOUT_MS = 5_000;

/** 整批没测成时的说明。节点保持未测，不写成不可用。 */
export const PROBE_BATCH_INCOMPLETE =
  "这次延迟探测没有完成，节点仍是未测。请确认 VPN 软件已打开后再测一次。";

/**
 * 缓存里没有 `delayProbe: "node"` 的「延迟探测失败」。
 * 带这个标记的是后来确认过的单节点失败，可以照常恢复。
 */
export function isUntaggedDelayProbeFailure(score: NodeScoreResult): boolean {
  if (!score || score.stars !== "unavailable" || score.delayProbe === "node") return false;
  if (score.blurb === DELAY_PROBE_FAILURE_REASON) return true;
  return (score.breakdown ?? []).some(
    (item) => item?.key === "availability" && item.note === DELAY_PROBE_FAILURE_REASON,
  );
}

/** 全部 ranAt 都能解析时返回最大减最小；否则 null。 */
export function ranAtSpanMs(scores: readonly NodeScoreResult[]): number | null {
  if (scores.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const score of scores) {
    const t = Date.parse(score.ranAt);
    if (!Number.isFinite(t)) return null;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  return max - min;
}

export function latestRanAt(scores: readonly NodeScoreResult[]): string | null {
  let best: { iso: string; t: number } | null = null;
  for (const score of scores) {
    const t = Date.parse(score.ranAt);
    if (!Number.isFinite(t)) continue;
    if (!best || t >= best.t) best = { iso: score.ranAt, t };
  }
  return best?.iso ?? null;
}

/**
 * 一整批未标注的「延迟探测失败」。
 * 这更像当时请求控制器失败，不是每个节点现在都不可用。
 */
export function isClusteredDelayProbeBatch(scores: readonly NodeScoreResult[]): boolean {
  if (scores.length < 2) return false;
  if (!scores.every(isUntaggedDelayProbeFailure)) return false;
  const span = ranAtSpanMs(scores);
  if (span == null) return true;
  if (span <= BATCH_PROBE_FAILURE_WINDOW_MS) return true;
  // 超过一轮并发仍挤在一次 5 秒超时之内：对不上逐节点超时。
  return scores.length > PRECHECK_CONCURRENCY && span < DELAY_PROBE_TIMEOUT_MS;
}

export function partitionDelayProbeScores(
  scores: NodeScoreResult[],
  fallbackAt: string | null = null,
): { scores: NodeScoreResult[]; discardedDelayBatchAt: string | null } {
  const untrusted = scores.filter(isUntaggedDelayProbeFailure);
  if (!isClusteredDelayProbeBatch(untrusted)) {
    return { scores, discardedDelayBatchAt: null };
  }
  return {
    scores: scores.filter((score) => !isUntaggedDelayProbeFailure(score)),
    discardedDelayBatchAt: latestRanAt(untrusted) ?? fallbackAt,
  };
}

export type ProbeBatchRow = {
  delay: number | null;
  failure: "controller" | "node" | null;
  skipped?: boolean;
  startedAt: number;
  finishedAt: number;
};

/**
 * 这一轮预检的失败不要写进节点评分：
 * - 全部是控制器请求失败（连慢也不是节点挂了）
 * - 或者整批失败耗时短于一次探测超时
 * 已经测出延迟的不在此列。单个节点自己的探测失败也不在此列。
 */
export function shouldDiscardProbeBatch(rows: readonly ProbeBatchRow[]): boolean {
  const done = rows.filter((row) => !row.skipped);
  if (done.length === 0) return false;
  if (done.some((row) => row.delay != null)) return false;
  if (done.every((row) => row.failure === "controller")) return true;
  if (done.length < 2) return false;
  const start = Math.min(...done.map((row) => row.startedAt));
  const end = Math.max(...done.map((row) => row.finishedAt));
  return end - start <= BATCH_PROBE_FAILURE_WINDOW_MS;
}
