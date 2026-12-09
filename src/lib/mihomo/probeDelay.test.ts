import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));

import { defaultConfig, detailFromDelayResponse, probeDelay, probeDelayDetail } from "./client";

describe("detailFromDelayResponse", () => {
  it("treats no response, auth errors, and unusable 200 bodies as controller failures", () => {
    expect(detailFromDelayResponse(null)).toEqual({ delay: null, failure: "controller" });
    expect(detailFromDelayResponse({ status: 401, json: {}, raw: "" })).toEqual({
      delay: null,
      failure: "controller",
    });
    expect(detailFromDelayResponse({ status: 500, json: {}, raw: "" })).toEqual({
      delay: null,
      failure: "controller",
    });
    expect(detailFromDelayResponse({ status: 200, json: null, raw: "not-json" })).toEqual({
      delay: null,
      failure: "controller",
    });
    expect(detailFromDelayResponse({ status: 200, json: { delay: 0 }, raw: '{"delay":0}' })).toEqual({
      delay: null,
      failure: "controller",
    });
  });

  it("treats a finished delay test that the node failed as a node failure", () => {
    expect(detailFromDelayResponse({ status: 503, json: { message: "timeout" }, raw: "" }).failure).toBe(
      "node",
    );
    expect(detailFromDelayResponse({ status: 504, json: {}, raw: "" }).failure).toBe("node");
    expect(detailFromDelayResponse({ status: 404, json: {}, raw: "" }).failure).toBe("node");
  });

  it("returns a positive delay unchanged", () => {
    expect(detailFromDelayResponse({ status: 200, json: { delay: 42 }, raw: '{"delay":42}' })).toEqual({
      delay: 42,
      failure: null,
    });
  });
});

describe("probeDelayDetail", () => {
  beforeEach(() => {
    h.invoke.mockReset();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no network")));
    (globalThis as unknown as { window: Record<string, unknown> }).window = { __TAURI_INTERNALS__: {} };
  });

  it("reports a missing controller as a controller failure and probeDelay still returns null", async () => {
    h.invoke.mockRejectedValue(new Error("broken pipe"));
    const cfg = { ...defaultConfig(), sockPath: null };
    await expect(probeDelayDetail(cfg, "HK", "https://www.gstatic.com/generate_204", 5000)).resolves.toEqual({
      delay: null,
      failure: "controller",
    });
    await expect(probeDelay(cfg, "HK", "https://www.gstatic.com/generate_204", 5000)).resolves.toBeNull();
  });

  it("reports HTTP 503 from the delay route as this node's probe failure", async () => {
    h.invoke.mockResolvedValue({
      status: 503,
      body: '{"message":"An error occurred in the delay test"}',
    });
    await expect(probeDelayDetail(defaultConfig(), "HK", "https://example.com", 5000)).resolves.toEqual({
      delay: null,
      failure: "node",
    });
    await expect(probeDelay(defaultConfig(), "HK", "https://example.com", 5000)).resolves.toBeNull();
  });
});
