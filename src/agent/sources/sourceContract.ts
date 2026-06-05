import { describe, expect, it } from "vitest";
import type { SuggestionSource } from "./suggestionSource";

/** Every SuggestionSource implementation must pass this. Call it from the source's test file. */
export function runSourceContract(name: string, makeSource: () => SuggestionSource): void {
  describe(`SuggestionSource contract: ${name}`, () => {
    it("has a well-formed manifest", () => {
      const m = makeSource().manifest;
      expect(m.id).toBeTruthy();
      expect(m.displayName).toBeTruthy();
      expect(m.version).toBeTruthy();
      expect(m.pollIntervalSec).toBeGreaterThan(0);
      expect(Array.isArray(m.permissions)).toBe(true);
    });

    it("poll() returns suggestions tagged with this source's id", async () => {
      const src = makeSource();
      const out = await src.poll({ now: 1000, lastSeen: null, prefs: {} });
      expect(Array.isArray(out)).toBe(true);
      for (const s of out) expect(s.sourceId).toBe(src.manifest.id);
    });

    it("validateConfig() returns a tagged result", () => {
      const v = makeSource().validateConfig({});
      expect(typeof v.ok).toBe("boolean");
      if (!v.ok) expect(Array.isArray(v.errors)).toBe(true);
    });

    it("executeAction() resolves to an ActionResult", async () => {
      const r = await makeSource().executeAction({ type: "noop" });
      expect(typeof r.ok).toBe("boolean");
    });
  });
}
