import { describe, expect, it } from "vitest";
import { rankAndFilter } from "../../src/agent/ranking";
import { makeSuggestion } from "../../src/agent/types";

const now = 10_000;
const mk = (over: Partial<Parameters<typeof makeSuggestion>[0]> & { title: string }) =>
  makeSuggestion({
    id: over.title,
    sourceId: over.sourceId ?? "s",
    kind: over.kind ?? "k",
    title: over.title,
    action: { type: "noop" },
    priority: over.priority ?? 50,
    createdAt: over.createdAt ?? now,
  });

describe("rankAndFilter", () => {
  it("excludes suggestions whose dedupeKey is already seen", () => {
    const seen = new Set(["s:k:A"]);
    const out = rankAndFilter([mk({ title: "A" }), mk({ title: "B" })], {
      now,
      seenKeys: seen,
      learned: () => 0,
    });
    expect(out.map((s) => s.title)).toEqual(["B"]);
  });

  it("collapses duplicate dedupeKeys, keeping the higher priority", () => {
    const out = rankAndFilter(
      [mk({ title: "A", priority: 10 }), mk({ title: "A", priority: 90 })],
      { now, seenKeys: new Set(), learned: () => 0 },
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.priority).toBe(90);
  });

  it("orders by priority then learned signal", () => {
    const learned = (sourceId: string) => (sourceId === "fav" ? 100 : 0);
    const out = rankAndFilter(
      [
        mk({ title: "low", sourceId: "fav", priority: 1 }),
        mk({ title: "high", sourceId: "s", priority: 40 }),
      ],
      { now, seenKeys: new Set(), learned },
    );
    expect(out[0]!.title).toBe("low"); // 1 + 100 learned beats 40 + 0
  });
});
