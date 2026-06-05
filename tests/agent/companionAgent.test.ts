import { describe, expect, it } from "vitest";
import { AttentionBudget } from "../../src/agent/attentionBudget";
import { CompanionAgent } from "../../src/agent/companionAgent";
import { FakeClock, FakeRenderer } from "../../src/agent/foundation/fakes";
import { TemplatePhraser } from "../../src/agent/phraser/templatePhraser";
import { SuggestionPresenter } from "../../src/agent/presenter/suggestionPresenter";
import { QuietPolicy } from "../../src/agent/quietPolicy";
import { DEFAULT_AGENT_SETTINGS } from "../../src/agent/settings";
import { InMemoryPersistence } from "../../src/agent/store/persistence";
import { SuggestionStore } from "../../src/agent/store/suggestionStore";
import {
  InMemoryReminderRepo,
  LocalRemindersSource,
} from "../../src/agent/sources/localReminders";
import { SourceRegistry } from "../../src/agent/sources/sourceRegistry";

const NOON = Date.parse("2026-06-06T12:00:00Z");

function build(opts: { isTyping?: boolean; canSpend?: boolean } = {}) {
  const repo = new InMemoryReminderRepo([
    { id: "r1", text: "Pay rent", dueAt: NOON - 1000, createdAt: NOON - 1000, completed: false },
  ]);
  const registry = new SourceRegistry();
  registry.register(new LocalRemindersSource(repo));
  const renderer = new FakeRenderer();
  const store = new SuggestionStore(new InMemoryPersistence());
  const budget = new AttentionBudget({ dailyCap: opts.canSpend === false ? 0 : 3, cooldownMs: 0 });
  const quiet = new QuietPolicy({ maxIdleMsPresent: 5 * 60_000, dndRanges: [] });
  const presenter = new SuggestionPresenter(renderer, "gentle");
  const agent = new CompanionAgent({
    registry,
    settings: { ...DEFAULT_AGENT_SETTINGS, interruption: "gentle" },
    store,
    budget,
    quiet,
    phraser: new TemplatePhraser(),
    presenter,
    voice: { name: "Bongo" },
    clock: new FakeClock(NOON),
    inputState: () => ({ idleMs: 1000, isTyping: opts.isTyping ?? false }),
  });
  return { agent, renderer, repo, store };
}

describe("CompanionAgent.tick", () => {
  it("surfaces a due reminder as a cue when clear to speak", async () => {
    const { agent, renderer, store } = build();
    await agent.tick();
    expect(renderer.cueShown).toBe(true);
    expect(store.seenKeys().has("local-reminders:reminder:Pay rent")).toBe(true);
  });

  it("stays silent while the user is typing", async () => {
    const { agent, renderer } = build({ isTyping: true });
    await agent.tick();
    expect(renderer.cueShown).toBe(false);
  });

  it("stays silent when the attention budget is exhausted", async () => {
    const { agent, renderer } = build({ canSpend: false });
    await agent.tick();
    expect(renderer.cueShown).toBe(false);
  });

  it("does not re-surface an already-seen suggestion on the next tick", async () => {
    const { agent, renderer } = build();
    await agent.tick();
    renderer.hideCue();
    await agent.tick();
    expect(renderer.cueShown).toBe(false);
  });
});
