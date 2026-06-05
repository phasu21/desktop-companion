import { describe, expect, it } from "vitest";
import { FakeRenderer } from "../../src/agent/foundation/fakes";
import { SuggestionPresenter } from "../../src/agent/presenter/suggestionPresenter";
import { makeSuggestion } from "../../src/agent/types";

const sug = makeSuggestion({
  id: "1",
  sourceId: "local-reminders",
  kind: "reminder",
  title: "Pay rent",
  action: { type: "complete-reminder", payload: "r1" },
  priority: 70,
  createdAt: 0,
});
const handlers = { onAccept: () => {}, onDismiss: () => {}, onSnooze: () => {} };

describe("SuggestionPresenter", () => {
  it("gentle: shows a cue (no bubble) until the cue is clicked", () => {
    const r = new FakeRenderer();
    const p = new SuggestionPresenter(r, "gentle");
    p.present(sug, "Don't forget: Pay rent", handlers);
    expect(r.cueShown).toBe(true);
    expect(r.bubble).toBeNull();
    expect(r.states).toContain("has-suggestion");

    p.onCueClick();
    expect(r.bubble?.text).toBe("Don't forget: Pay rent");
    expect(r.states).toContain("speaking");
  });

  it("chatty: opens the bubble immediately", () => {
    const r = new FakeRenderer();
    const p = new SuggestionPresenter(r, "chatty");
    p.present(sug, "Psst — Pay rent?", handlers);
    expect(r.bubble?.text).toBe("Psst — Pay rent?");
  });

  it("invoking the bubble action triggers onAccept and hides the bubble", () => {
    const r = new FakeRenderer();
    let accepted = false;
    const p = new SuggestionPresenter(r, "chatty");
    p.present(sug, "x", { ...handlers, onAccept: () => (accepted = true) });
    r.bubble!.action.onInvoke();
    expect(accepted).toBe(true);
    expect(r.bubble).toBeNull();
  });
});
