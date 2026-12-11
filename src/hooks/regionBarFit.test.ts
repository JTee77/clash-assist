import { describe, expect, it } from "vitest";
import {
  fitRegionChips,
  moreRegionSelectValue,
  splitInlineRegions,
} from "./regionBarFit";

describe("fitRegionChips", () => {
  it("shows every region when they fit, including more than five", () => {
    const regionChipWidths = Array.from({ length: 8 }, () => 20);
    // 全部 30 + 8 颗（间距 4 + 胶囊 20）= 222，不需要「更多地区」
    const fit = fitRegionChips({
      availableWidth: 222,
      allChipWidth: 30,
      regionChipWidths,
      moreSelectWidth: () => {
        throw new Error("overflow control is not measured when every region fits");
      },
      gap: 4,
    });
    expect(fit).toEqual({ inlineCount: 8, moreSelectWidth: 0 });

    const wide = fitRegionChips({
      availableWidth: 1000,
      allChipWidth: 30,
      regionChipWidths,
      moreSelectWidth: () => 48,
      gap: 4,
    });
    expect(wide.inlineCount).toBe(8);
    expect(wide.moreSelectWidth).toBe(0);
  });

  it("drops regions from the end and reserves the more control", () => {
    const regionChipWidths = Array.from({ length: 8 }, () => 20);
    // 8 颗要 222。7 颗 + 更多(48) = 30 + 7*(4+20) + (4+48) = 250
    // 6 颗 + 更多 = 226。5 颗 + 更多 = 202。
    const fit = fitRegionChips({
      availableWidth: 221,
      allChipWidth: 30,
      regionChipWidths,
      moreSelectWidth: () => 48,
      gap: 4,
    });
    expect(fit.inlineCount).toBe(5);
    expect(fit.moreSelectWidth).toBe(48);
  });

  it("folds an extra region when the more control is wider than the last chip", () => {
    // 4 颗正好 100。收起最后一颗还要加上更宽的「更多地区」，3 颗 + 更多 = 110，
    // 所以直接收到 2 颗 + 更多 = 90。
    const fit = fitRegionChips({
      availableWidth: 99,
      allChipWidth: 20,
      regionChipWidths: [20, 20, 20, 20],
      moreSelectWidth: () => 30,
      gap: 0,
    });
    expect(fit).toEqual({ inlineCount: 2, moreSelectWidth: 30 });
  });

  it("uses the more-control width of that split, including a wider selected label", () => {
    // 只收起最后一颗时，下拉改显示被选中的地区，比「更多地区」更宽。
    const moreSelectWidth = (inlineCount: number) => (inlineCount === 3 ? 100 : 40);
    // 4 颗 = 130；3 颗 + 宽下拉 = 200；2 颗 + 窄下拉 = 110。
    const fit = fitRegionChips({
      availableWidth: 129,
      allChipWidth: 10,
      regionChipWidths: [30, 30, 30, 30],
      moreSelectWidth,
      gap: 0,
    });
    expect(fit).toEqual({ inlineCount: 2, moreSelectWidth: 40 });
  });

  it("keeps only the leading all chip plus more when the row is tight", () => {
    // 2 颗 = 150；1 颗 + 更多 = 110；0 颗 + 更多 = 70。
    const base = {
      allChipWidth: 20,
      regionChipWidths: [30, 80],
      moreSelectWidth: () => 40,
      gap: 10,
    };
    expect(fitRegionChips({ ...base, availableWidth: 70 })).toEqual({
      inlineCount: 0,
      moreSelectWidth: 40,
    });
    expect(fitRegionChips({ ...base, availableWidth: 110 }).inlineCount).toBe(1);
    expect(fitRegionChips({ ...base, availableWidth: 150 }).inlineCount).toBe(2);
  });

  it("still reports the more control when even that row does not fit", () => {
    const fit = fitRegionChips({
      availableWidth: 10,
      allChipWidth: 40,
      regionChipWidths: [40],
      moreSelectWidth: () => 60,
      gap: 6,
    });
    expect(fit).toEqual({ inlineCount: 0, moreSelectWidth: 60 });
  });

  it("does not oscillate at the boundary: expand needs slack, collapse does not", () => {
    // 3 颗 = 80，2 颗 + 更多也是 80，1 颗 + 更多 = 60。刚好放下 3 颗时再窄 1px 就得收到 1 颗。
    const args = {
      allChipWidth: 20,
      regionChipWidths: [20, 20, 20],
      moreSelectWidth: () => 20,
      gap: 0,
      hysteresisPx: 8,
    };
    const at = (availableWidth: number, previousCount: number | null) =>
      fitRegionChips({ ...args, availableWidth, previousCount }).inlineCount;

    expect(at(80, null)).toBe(3);
    // 少 1px 立刻收起，不会停在放不下的 3。
    expect(at(79, 3)).toBe(1);
    // 回到刚好放下 3 颗时，没有 8px 余量，保持收起。
    expect(at(80, 1)).toBe(1);
    expect(at(87, 1)).toBe(1);
    // 多出余量后一次展开，随后在临界宽度上不再跳回 1。
    expect(at(88, 1)).toBe(3);
    expect(at(80, 3)).toBe(3);
    expect(at(79, 3)).toBe(1);

    const wobble = [80, 79, 80, 79, 80];
    const seen: number[] = [];
    let previous: number | null = null;
    for (const availableWidth of wobble) {
      previous = at(availableWidth, previous);
      seen.push(previous);
    }
    expect(seen).toEqual([3, 1, 1, 1, 1]);
  });

  it("expands immediately when hysteresis is zero", () => {
    const fit = fitRegionChips({
      availableWidth: 80,
      allChipWidth: 20,
      regionChipWidths: [20, 20, 20],
      moreSelectWidth: () => 20,
      gap: 0,
      previousCount: 1,
      hysteresisPx: 0,
    });
    expect(fit.inlineCount).toBe(3);
  });
});

describe("splitInlineRegions / moreRegionSelectValue", () => {
  const groups = [
    ["中国香港", ["a", "b", "c"]],
    ["日本", ["d"]],
    ["美国", ["e", "f"]],
  ] as const;

  it("folds the tail into overflow and sums node counts", () => {
    const split = splitInlineRegions(groups, 1);
    expect(split.inlineRegions.map(([reg]) => reg)).toEqual(["中国香港"]);
    expect(split.overflowRegions.map(([reg]) => reg)).toEqual(["日本", "美国"]);
    expect(split.overflowNodeCount).toBe(3);

    const all = splitInlineRegions(groups, 3);
    expect(all.overflowRegions).toEqual([]);
    expect(all.overflowNodeCount).toBe(0);

    const none = splitInlineRegions(groups, 0);
    expect(none.inlineRegions).toEqual([]);
    expect(none.overflowNodeCount).toBe(6);
  });

  it("keeps a folded selection as the more-menu value", () => {
    const { overflowRegions } = splitInlineRegions(groups, 1);
    expect(moreRegionSelectValue("日本", overflowRegions)).toBe("日本");
    expect(moreRegionSelectValue("美国", overflowRegions)).toBe("美国");
    expect(moreRegionSelectValue("中国香港", overflowRegions)).toBe("");
    expect(moreRegionSelectValue(null, overflowRegions)).toBe("");
  });
});
