import { makeSuggestion, type SourceContext, type Suggestion, type SuggestionAction } from "../types";
import type {
  ActionResult,
  ConfigValidation,
  SourceManifest,
  SuggestionSource,
} from "./suggestionSource";

export interface Reminder {
  id: string;
  text: string;
  /** epoch ms the reminder is due, or null for an undated "someday" note. */
  dueAt: number | null;
  createdAt: number;
  completed: boolean;
}

export interface ReminderRepo {
  list(): Reminder[];
  get(id: string): Reminder | undefined;
  complete(id: string): boolean;
}

export class InMemoryReminderRepo implements ReminderRepo {
  private items: Map<string, Reminder>;
  constructor(seed: Reminder[] = []) {
    this.items = new Map(seed.map((r) => [r.id, r]));
  }
  list(): Reminder[] {
    return [...this.items.values()];
  }
  get(id: string): Reminder | undefined {
    return this.items.get(id);
  }
  complete(id: string): boolean {
    const r = this.items.get(id);
    if (!r) return false;
    r.completed = true;
    return true;
  }
}

const MANIFEST: SourceManifest = {
  id: "local-reminders",
  displayName: "Reminders",
  version: "1.0.0",
  pollIntervalSec: 60,
  permissions: ["local-storage"],
  configSchema: { lookaheadSec: "number" },
};

export class LocalRemindersSource implements SuggestionSource {
  manifest = MANIFEST;
  constructor(private readonly repo: ReminderRepo) {}

  async poll(ctx: SourceContext): Promise<Suggestion[]> {
    return this.repo
      .list()
      .filter((r) => !r.completed && r.dueAt !== null && r.dueAt <= ctx.now)
      .map((r) =>
        makeSuggestion({
          id: r.id,
          sourceId: this.manifest.id,
          kind: "reminder",
          title: r.text,
          action: { type: "complete-reminder", payload: r.id },
          priority: 70,
          createdAt: r.createdAt,
        }),
      );
  }

  async executeAction(action: SuggestionAction): Promise<ActionResult> {
    if (action.type !== "complete-reminder" || !action.payload) {
      return { ok: false, message: "unsupported action" };
    }
    const ok = this.repo.complete(action.payload);
    return { ok, message: ok ? undefined : "reminder not found" };
  }

  validateConfig(cfg: Record<string, unknown>): ConfigValidation {
    if ("lookaheadSec" in cfg && typeof cfg.lookaheadSec !== "number") {
      return { ok: false, errors: ["lookaheadSec must be a number"] };
    }
    return { ok: true };
  }
}
