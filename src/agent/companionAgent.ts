import type { AttentionBudget } from "./attentionBudget";
import type { Clock } from "./foundation/ports";
import type { Phraser, Voice } from "./phraser/phraser";
import { toPhraserInput } from "./phraser/phraser";
import type { SuggestionPresenter } from "./presenter/suggestionPresenter";
import type { InputState, QuietPolicy } from "./quietPolicy";
import { rankAndFilter } from "./ranking";
import type { AgentSettings } from "./settings";
import type { SourceRegistry } from "./sources/sourceRegistry";
import type { SuggestionStore } from "./store/suggestionStore";
import type { Suggestion } from "./types";

export interface CompanionAgentDeps {
  registry: SourceRegistry;
  settings: AgentSettings;
  store: SuggestionStore;
  budget: AttentionBudget;
  quiet: QuietPolicy;
  phraser: Phraser;
  presenter: SuggestionPresenter;
  voice: Voice;
  clock: Clock;
  inputState: () => InputState;
}

export class CompanionAgent {
  private phraseCache = new Map<string, string>();

  constructor(private readonly deps: CompanionAgentDeps) {}

  private enabledIds(): Set<string> {
    const ids = new Set<string>();
    for (const [id, s] of Object.entries(this.deps.settings.perSource)) {
      if (s.enabled) ids.add(id);
    }
    return ids;
  }

  private async collect(now: number): Promise<Suggestion[]> {
    const sources = this.deps.registry.enabledSources(this.enabledIds());
    const all: Suggestion[] = [];
    for (const src of sources) {
      const cfg = this.deps.settings.perSource[src.manifest.id]?.config ?? {};
      const out = await src.poll({ now, lastSeen: null, prefs: cfg });
      all.push(...out);
    }
    return all;
  }

  private async phraseFor(s: Suggestion): Promise<string> {
    const cached = this.phraseCache.get(s.dedupeKey);
    if (cached) return cached;
    const line = await this.deps.phraser.phrase(toPhraserInput(s), this.deps.voice);
    this.phraseCache.set(s.dedupeKey, line);
    return line;
  }

  async tick(): Promise<void> {
    const { settings, store, budget, quiet, presenter, clock } = this.deps;
    if (!settings.enabled) return;

    const now = clock.now();
    const candidates = await this.collect(now);
    for (const c of candidates) store.upsertPending(c);

    const ranked = rankAndFilter(candidates, {
      now,
      seenKeys: store.seenKeys(),
      learned: store.learnedSignal(),
    });
    const top = ranked[0];
    if (!top) return;

    // "only-when-asked" never surfaces proactively (dailyCap 0 also blocks below).
    if (settings.interruption === "only-when-asked") return;
    if (!quiet.ok(now, this.deps.inputState())) return;
    if (!budget.canSpend(now)) return;

    const line = await this.phraseFor(top);
    presenter.present(top, line, {
      onAccept: () => {
        const src = this.deps.registry.get(top.sourceId);
        void src?.executeAction(top.action);
        store.record({ dedupeKey: top.dedupeKey, sourceId: top.sourceId, kind: top.kind, outcome: "accepted", at: clock.now() });
      },
      onDismiss: () => {
        store.markDismissed(top);
        store.record({ dedupeKey: top.dedupeKey, sourceId: top.sourceId, kind: top.kind, outcome: "dismissed", at: clock.now() });
      },
      onSnooze: () => {
        store.markSnoozed(top);
        store.record({ dedupeKey: top.dedupeKey, sourceId: top.sourceId, kind: top.kind, outcome: "snoozed", at: clock.now() });
      },
    });
    store.markSeen(top);
    budget.spend(now);
  }
}
