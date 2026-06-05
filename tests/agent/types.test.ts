import { describe, expect, it } from "vitest";
import { makeSuggestion } from "../../src/agent/types";

describe("makeSuggestion", () => {
  it("defaults dedupeKey to `${sourceId}:${kind}:${title}` when omitted", () => {
    const s = makeSuggestion({
      id: "1",
      sourceId: "local-reminders",
      kind: "reminder",
      title: "Pay rent",
      action: { type: "complete-reminder", payload: "r1" },
      priority: 50,
      createdAt: 1000,
    });
    expect(s.dedupeKey).toBe("local-reminders:reminder:Pay rent");
  });

  it("keeps an explicit dedupeKey", () => {
    const s = makeSuggestion({
      id: "1",
      sourceId: "x",
      kind: "k",
      title: "t",
      action: { type: "noop" },
      priority: 0,
      createdAt: 0,
      dedupeKey: "explicit",
    });
    expect(s.dedupeKey).toBe("explicit");
  });
});
