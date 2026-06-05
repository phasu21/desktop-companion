import { describe, expect, it } from "vitest";
import { SourceRegistry } from "../../src/agent/sources/sourceRegistry";
import type { SuggestionSource } from "../../src/agent/sources/suggestionSource";

const fake = (id: string): SuggestionSource => ({
  manifest: { id, displayName: id, version: "1", pollIntervalSec: 60, permissions: [], configSchema: {} },
  poll: async () => [],
  executeAction: async () => ({ ok: true }),
  validateConfig: () => ({ ok: true }),
});

describe("SourceRegistry", () => {
  it("registers and returns enabled sources in order", () => {
    const r = new SourceRegistry();
    r.register(fake("a"));
    r.register(fake("b"));
    const enabled = r.enabledSources(new Set(["b"]));
    expect(enabled.map((s) => s.manifest.id)).toEqual(["b"]);
  });

  it("rejects duplicate ids", () => {
    const r = new SourceRegistry();
    r.register(fake("a"));
    expect(() => r.register(fake("a"))).toThrow(/already registered/);
  });
});
