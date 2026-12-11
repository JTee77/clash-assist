import { cardProcessText, type CheckCard } from "../lib/egress/types";

export type NodeCardDetailBody = {
  /** 「查看过程」里的小字。出口类型会把建议句接在后面。 */
  processText: string | undefined;
  /** 结论下方的黄块。出口类型不再单独展示。 */
  suggestionBlock: string | undefined;
};

function appendProcessLine(base: string | undefined, line: string): string {
  const trimmed = (base ?? "").replace(/^\s+|\s+$/g, "");
  if (!trimmed) return line;
  if (trimmed.split("\n").some((row) => row.trim() === line)) return trimmed;
  return `${trimmed}\n${line}`;
}

/**
 * 节点卡外置详情要画的两段字。
 * 「出口类型」的建议句并进「查看过程」，和其它过程小字同一段；
 * 没有过程、只有这句时，过程区仍然能打开。其它检查的黄块不动。
 */
export function nodeCardDetailBody(card: CheckCard): NodeCardDetailBody {
  const processText = cardProcessText(card);
  const suggestion = card.suggestion ?? card.tip;
  if (card.id !== "exit-type") {
    return { processText, suggestionBlock: suggestion };
  }
  const sentence = suggestion?.trim();
  if (!sentence) return { processText, suggestionBlock: undefined };
  return {
    processText: appendProcessLine(processText, sentence),
    suggestionBlock: undefined,
  };
}
