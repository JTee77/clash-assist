import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * 地区筛选条按宽度收起。
 *
 * 宽屏时「全部」和每个地区胶囊尽量平铺，只要和右侧搜索框之间还留得下空隙。
 * 放不下时从最后一个地区开始收进「更多地区」。极窄时仍由样式里的
 * `@container filterbar (max-width: 720px)` 换成「全部地区」下拉，这里不负责那一档。
 *
 * 宽度数字与 `.node-filter-bar` 上的 CSS 变量一致；量不到变量时用这些兜底。
 */
export const FILTER_PILL_GAP_PX = 6;
export const FILTER_SEARCH_WIDTH_PX = 184;
/** 胶囊行与搜索框之间至少留出的空隙。 */
export const FILTER_SEARCH_CLEARANCE_PX = 16;
/**
 * 再多露出一颗胶囊所需的额外余量。
 * 收起立即发生；展开要多出这点空，避免贴着临界宽度来回跳。
 */
export const FILTER_FIT_HYSTERESIS_PX = 8;

export type RegionBarFit = {
  /** 直接平铺的地区数（不含开头的「全部」）。等于地区总数时不显示「更多地区」。 */
  inlineCount: number;
  /** 「更多地区」控件的宽度。全部平铺时为 0。 */
  moreSelectWidth: number;
};

export type MoreRegionLabel = {
  text: string;
  /** 当前选中的地区落在溢出列表里时，下拉用加粗的 active 样式，宽度会变。 */
  active: boolean;
};

/**
 * 在给定宽度里，从前往后能平铺几个地区胶囊。
 *
 * `availableWidth` 是扣掉搜索框和预留空隙之后、留给胶囊行的宽度。
 * 「全部」始终占一颗，不计入返回的个数。
 * 没能全部平铺时，还要为「更多地区」留出 `moreSelectWidth(inlineCount)`。
 * 这个宽度由「这一刀切下去之后下拉里实际显示的文案」决定，所以不一定随个数单调：
 * 少收一颗有时会换上一句更长的文案，算法按每个候选个数自己的宽度取舍，不来回试。
 *
 * `previousCount` 有值时：当前这一刀已经放不下就立刻少放；想多放一截则要再空出
 * `hysteresisPx`，避免拖窗口时在两个个数之间闪。
 */
export function fitRegionChips({
  availableWidth,
  allChipWidth,
  regionChipWidths,
  moreSelectWidth,
  gap,
  previousCount = null,
  hysteresisPx = 0,
}: {
  availableWidth: number;
  allChipWidth: number;
  regionChipWidths: readonly number[];
  moreSelectWidth: (inlineCount: number) => number;
  gap: number;
  previousCount?: number | null;
  hysteresisPx?: number;
}): RegionBarFit {
  const n = regionChipWidths.length;
  if (n === 0) return { inlineCount: 0, moreSelectWidth: 0 };

  const available = Number.isFinite(availableWidth) ? availableWidth : 0;
  const chipGap = Number.isFinite(gap) && gap > 0 ? gap : 0;
  const slack = Number.isFinite(hysteresisPx) && hysteresisPx > 0 ? hysteresisPx : 0;

  const moreCache = new Map<number, number>();
  const moreWidth = (count: number): number => {
    const hit = moreCache.get(count);
    if (hit !== undefined) return hit;
    const raw = moreSelectWidth(count);
    const safe = Number.isFinite(raw) && raw > 0 ? raw : 0;
    moreCache.set(count, safe);
    return safe;
  };

  const widthFor = (count: number): number => {
    let width = allChipWidth;
    for (let i = 0; i < count; i++) width += chipGap + regionChipWidths[i];
    if (count < n) width += chipGap + moreWidth(count);
    return width;
  };

  const fits = (count: number, extra: number) => widthFor(count) <= available - extra;

  let ideal = 0;
  for (let k = n; k >= 0; k--) {
    if (fits(k, 0)) {
      ideal = k;
      break;
    }
  }

  const prev =
    previousCount == null || !Number.isFinite(previousCount)
      ? null
      : Math.min(n, Math.max(0, Math.trunc(previousCount)));

  // 展开要有余量；收起不等。prev 自己已经放不下时退到 ideal（ideal 用 0 余量算过）。
  let chosen = ideal;
  if (prev != null && ideal > prev && !fits(ideal, slack) && fits(prev, 0)) {
    chosen = prev;
  }

  return {
    inlineCount: chosen,
    moreSelectWidth: chosen < n ? moreWidth(chosen) : 0,
  };
}

export function splitInlineRegions<T>(
  regionGroups: readonly (readonly [string, readonly T[]])[],
  inlineCount: number,
): {
  inlineRegions: (readonly [string, readonly T[]])[];
  overflowRegions: (readonly [string, readonly T[]])[];
  overflowNodeCount: number;
} {
  const n = regionGroups.length;
  const count = Number.isFinite(inlineCount)
    ? Math.min(n, Math.max(0, Math.trunc(inlineCount)))
    : n;
  const inlineRegions = regionGroups.slice(0, count);
  const overflowRegions = regionGroups.slice(count);
  const overflowNodeCount = overflowRegions.reduce(
    (sum, [, list]) => sum + list.length,
    0,
  );
  return { inlineRegions, overflowRegions, overflowNodeCount };
}

/** 「更多地区」的选中值。选中项被收进下拉时仍返回该地区，否则空字符串（显示「更多地区」）。 */
export function moreRegionSelectValue(
  regionFilter: string | null,
  overflowRegions: readonly (readonly [string, ...unknown[]])[],
): string {
  if (regionFilter == null) return "";
  return overflowRegions.some(([reg]) => reg === regionFilter) ? regionFilter : "";
}

function readCssPx(el: HTMLElement, name: string, fallback: number): number {
  const raw = getComputedStyle(el).getPropertyValue(name).trim();
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * 量筛选条：胶囊自然宽度只在文案变化时读一次，拖窗口时只用缓存做算术。
 * 这样 ResizeObserver 不会因为「少放一颗 → 行变窄 → 又放回去」来回触发。
 */
export function useRegionBarFit({
  measureKey,
  regionIds,
  moreLabelFor,
  onFit,
}: {
  /** 文案、个数或选中项变化时改变，用来重量胶囊。 */
  measureKey: string;
  regionIds: readonly string[];
  moreLabelFor: (inlineCount: number) => MoreRegionLabel;
  onFit: (fit: RegionBarFit) => void;
}): {
  barRef: (el: HTMLDivElement | null) => void;
  allChipRef: RefObject<HTMLButtonElement | null>;
  moreProbeRef: RefObject<HTMLSelectElement | null>;
  regionChipRef: (region: string) => (el: HTMLButtonElement | null) => void;
} {
  const barNodeRef = useRef<HTMLDivElement | null>(null);
  const [barEpoch, setBarEpoch] = useState(0);
  const allChipRef = useRef<HTMLButtonElement | null>(null);
  const moreProbeRef = useRef<HTMLSelectElement | null>(null);
  const regionChipEls = useRef(new Map<string, HTMLButtonElement>());
  const regionChipRefCbs = useRef(
    new Map<string, (el: HTMLButtonElement | null) => void>(),
  );
  const regionIdsRef = useRef(regionIds);
  const moreLabelForRef = useRef(moreLabelFor);
  const onFitRef = useRef(onFit);
  const measuredRef = useRef<MeasuredChips | null>(null);
  const previousCountRef = useRef<number | null>(null);
  const lastFitRef = useRef<RegionBarFit | null>(null);

  regionIdsRef.current = regionIds;
  moreLabelForRef.current = moreLabelFor;
  onFitRef.current = onFit;

  const barRef = useCallback((el: HTMLDivElement | null) => {
    if (barNodeRef.current === el) return;
    barNodeRef.current = el;
    setBarEpoch((n) => n + 1);
  }, []);

  const regionChipRef = useCallback((region: string) => {
    const existing = regionChipRefCbs.current.get(region);
    if (existing) return existing;
    const cb = (el: HTMLButtonElement | null) => {
      if (el) regionChipEls.current.set(region, el);
      else regionChipEls.current.delete(region);
    };
    regionChipRefCbs.current.set(region, cb);
    return cb;
  }, []);

  useLayoutEffect(() => {
    let cancelled = false;
    let raf = 0;
    let tries = 0;
    measuredRef.current = null;

    const measureDom = (): boolean => {
      const bar = barNodeRef.current;
      const allEl = allChipRef.current;
      if (!bar || !allEl) return false;
      const ids = regionIdsRef.current;
      const regionEls: HTMLButtonElement[] = [];
      for (const id of ids) {
        const el = regionChipEls.current.get(id);
        if (!el) return false;
        regionEls.push(el);
      }
      const allChipWidth = allEl.offsetWidth;
      const regionChipWidths = regionEls.map((el) => el.offsetWidth);
      if (allChipWidth <= 0 || regionChipWidths.some((w) => w <= 0)) return false;

      const moreWidths: number[] = [];
      if (ids.length > 0) {
        const moreEl = moreProbeRef.current;
        const option = moreEl?.options[0];
        if (!moreEl || !option) return false;
        for (let k = 0; k < ids.length; k++) {
          const label = moreLabelForRef.current(k);
          option.text = label.text;
          option.label = label.text;
          moreEl.classList.toggle("active", label.active);
          moreEl.style.width = "auto";
          const w = moreEl.offsetWidth;
          if (w <= 0) return false;
          moreWidths.push(w);
        }
        moreEl.style.width = "";
        moreEl.classList.remove("active");
      }

      measuredRef.current = {
        allChipWidth,
        regionChipWidths,
        moreWidths,
        gap: readCssPx(bar, "--nf-pill-gap", FILTER_PILL_GAP_PX),
        searchWidth: readCssPx(bar, "--nf-search-w", FILTER_SEARCH_WIDTH_PX),
        clearance: readCssPx(bar, "--nf-search-clearance", FILTER_SEARCH_CLEARANCE_PX),
      };
      return true;
    };

    const apply = (resetHysteresis: boolean) => {
      const measured = measuredRef.current;
      const bar = barNodeRef.current;
      if (!measured || !bar || bar.clientWidth <= 0) return;
      const next = fitRegionChips({
        availableWidth: bar.clientWidth - measured.searchWidth - measured.clearance,
        allChipWidth: measured.allChipWidth,
        regionChipWidths: measured.regionChipWidths,
        moreSelectWidth: (k) => measured.moreWidths[k] ?? 0,
        gap: measured.gap,
        previousCount: resetHysteresis ? null : previousCountRef.current,
        hysteresisPx: resetHysteresis ? 0 : FILTER_FIT_HYSTERESIS_PX,
      });
      previousCountRef.current = next.inlineCount;
      const last = lastFitRef.current;
      if (
        last &&
        last.inlineCount === next.inlineCount &&
        last.moreSelectWidth === next.moreSelectWidth
      ) {
        return;
      }
      lastFitRef.current = next;
      onFitRef.current(next);
    };

    const tryMeasure = (resetHysteresis: boolean) => {
      if (cancelled || !barNodeRef.current) return;
      if (measureDom()) {
        apply(resetHysteresis);
        return;
      }
      if (tries++ < 8 && typeof requestAnimationFrame === "function") {
        raf = requestAnimationFrame(() => tryMeasure(resetHysteresis));
      }
    };

    tryMeasure(true);
    const bar = barNodeRef.current;
    const ro =
      bar && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            if (cancelled) return;
            if (!measuredRef.current) {
              tries = 0;
              tryMeasure(true);
              return;
            }
            apply(false);
          })
        : null;
    if (bar && ro) ro.observe(bar);
    return () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [measureKey, barEpoch]);

  return { barRef, allChipRef, moreProbeRef, regionChipRef };
}

type MeasuredChips = {
  allChipWidth: number;
  regionChipWidths: number[];
  /** 下标是平铺个数。 */
  moreWidths: number[];
  gap: number;
  searchWidth: number;
  clearance: number;
};
