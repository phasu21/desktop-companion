import { describe, expect, it } from "vitest";
import { InMemoryPersistence } from "../../src/agent/store/persistence";
import { SuggestionStore } from "../../src/agent/store/suggestionStore";
import { makeSuggestion } from "../../src/agent/types";

const sug = makeSuggestion({
  id: "1",
  sourceId: "local-reminders",
  kind: "reminder",
  title: "Pay rent",
  action: { type: "complete-reminder", payload: "r1" },
  priority: 50,
  createdAt: 1000,
});

describe("SuggestionStore", () => {
  it("marks a suggestion seen and reports it in seenKeys", () => {
    const store = new SuggestionStore(new InMemoryPersistence());
    store.upsertPending(sug);
    store.markSeen(sug);
    expect(store.seenKeys().has(sug.dedupeKey)).toBe(true);
  });

  it("persists across instances via the port", () => {
    const port = new InMemoryPersistence();
    const a = new SuggestionStore(port);
    a.upsertPending(sug);
    a.markSeen(sug);
    const b = new SuggestionStore(port);
    expect(b.seenKeys().has(sug.dedupeKey)).toBe(true);
  });

  it("falls back to defaults on invalid stored data", () => {
    const store = new SuggestionStore(new InMemoryPersistence("not json"));
    expect(store.seenKeys().size).toBe(0);
  });

  it("falls back to defaults on an unknown schema version", () => {
    const store = new SuggestionStore(new InMemoryPersistence(JSON.stringify({ version: 99 })));
    expect(store.seenKeys().size).toBe(0);
  });

  it("builds a learned signal that rewards accepts and penalizes dismisses", () => {
    const store = new SuggestionStore(new InMemoryPersistence());
    store.record({ dedupeKey: "k", sourceId: "fav", kind: "reminder", outcome: "accepted", at: 1 });
    store.record({ dedupeKey: "k2", sourceId: "spam", kind: "reminder", outcome: "dismissed", at: 2 });
    const learned = store.learnedSignal();
    expect(learned("fav")).toBeGreaterThan(0);
    expect(learned("spam")).toBeLessThan(0);
    expect(learned("unknown")).toBe(0);
  });
});
