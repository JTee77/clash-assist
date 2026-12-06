import type { CheckCard, EgressReport, ExitIpInfo } from "../egress/types";
import type { ConnectionState, ProxyNode } from "../mihomo";
import type { GateResult, NodeScoreResult } from "../score";

export type RunnerProgress = {
  text: string;
  current?: number;
  total?: number;
  testingNode?: string;
  /** 机器可读阶段（CLI NDJSON 进度用；GUI 只看 text） */
  stage?: "precheck" | "switch" | "test" | "restore";
};

/** Shared UI hooks — no React; HomePage wires setState here. */
export type RunnerHooks = {
  onProgress: (p: RunnerProgress | null) => void;
  onNodeCards: (cards: CheckCard[]) => void;
  onUpsertNodeCard?: (card: CheckCard) => void;
  onReport?: (r: EgressReport) => void;
  onUpsertScore?: (score: NodeScoreResult) => void;
  onScores?: (scores: NodeScoreResult[]) => void;
  onHint?: (msg: string | null) => void;
  onRestoreError?: (msg: string | null) => void;
  onGate?: (g: GateResult) => void;
  /** Env runner */
  onEnvCards?: (cards: CheckCard[]) => void;
  onUpsertEnvCard?: (card: CheckCard) => void;
  /**
   * User's traffic leaf (not a group `now`, and not a node this test just
   * switched to). Called at test start, before the first switch PUT, and again
   * after a successful restore.
   */
  onInUseLeaf?: (leaf: string | null) => void;
};

export type TestContext = {
  connection: ConnectionState;
  forceMock: boolean;
  mixedPort: number | null;
  ensureGate: () => Promise<GateResult>;
};

export type TestAllContext = TestContext & {
  nodes: ProxyNode[];
  shouldAbort: () => boolean;
};

export type TestOneContext = TestContext & {
  node: ProxyNode;
  /** 与测全部同一面停止旗。单节点界面没有停止按钮时可不传。 */
  shouldAbort?: () => boolean;
};

export type RunEnvContext = {
  connection: ConnectionState;
  mixedPort: number | null;
  /**
   * 同一次运行里刚拿到的出口。有地址时 env 诊断会复用、不再拉取。
   * 「重新检查环境」传 null，不把上一轮 report.exitIp 传进来。
   */
  exitIp?: ExitIpInfo | null;
};
