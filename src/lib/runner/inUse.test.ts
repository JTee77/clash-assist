import { describe, expect, it } from "vitest";
import { acceptIdleInUseRead, snapshotTrafficLeaf } from "./inUse";

describe("acceptIdleInUseRead", () => {
  it("applies an idle read that started in the current epoch", () => {
    expect(acceptIdleInUseRead(false, 0, 0)).toBe(true);
  });

  it("drops a read taken while a test owns the selector", () => {
    expect(acceptIdleInUseRead(true, 1, 1)).toBe(false);
  });

  it("drops an in-flight idle read after the test bumps the epoch, including once the test has finished", () => {
    expect(acceptIdleInUseRead(true, 0, 1)).toBe(false);
    expect(acceptIdleInUseRead(false, 0, 1)).toBe(false);
  });

  it("applies a read that starts after the test has released the selector", () => {
    expect(acceptIdleInUseRead(false, 1, 1)).toBe(true);
  });
});

describe("snapshotTrafficLeaf", () => {
  it("is missing when the snapshot only stored a group now", () => {
    expect(snapshotTrafficLeaf({ group: "节点选择", now: "香港节点" })).toBeUndefined();
    expect(snapshotTrafficLeaf(null)).toBeUndefined();
  });

  it("returns the resolved leaf, including null, and never the raw now", () => {
    expect(
      snapshotTrafficLeaf({ group: "节点选择", now: "香港节点", leaf: "HK-1" }),
    ).toBe("HK-1");
    expect(
      snapshotTrafficLeaf({ group: "节点选择", now: "DIRECT", leaf: null }),
    ).toBeNull();
  });
});
