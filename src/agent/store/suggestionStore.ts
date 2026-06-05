import type { LearnedSignal } from "../ranking";
import type { Millis, Suggestion } from "../types";

export type SuggestionStatus = "pending" | "seen" | "snoozed" | "dismissed";
export type InteractionOutcome = "accepted" | "dismissed" | "snoozed";

export interface StoredSuggestion {
  suggestion: Suggestion;
  status: SuggestionStatus;
  updatedAt: Millis;
}

export interface InteractionEvent {
  dedupeKey: string;
  sourceId: string;
  kind: string;
  outcome: InteractionOutcome;
  at: Millis;
}

interface SchemaV1 {
  version: 1;
  items: Record<string, StoredSuggestion>;
  log: InteractionEvent[];
}

function emptySchema(): SchemaV1 {
  return { version: 1, items: {}, log: [] };
}

export class SuggestionStore {
  private data: SchemaV1;

  constructor(private readonly port: { load(): string | null; save(s: string): void }) {
    this.data = SuggestionStore.read(port.load());
  }

  private static read(raw: string | null): SchemaV1 {
    if (!raw) return emptySchema();
    try {
      const parsed = JSON.parse(raw) as Partial<SchemaV1>;
      if (parsed.version !== 1 || !parsed.items || !parsed.log) return emptySchema();
      return { version: 1, items: parsed.items, log: parsed.log };
    } catch {
      return emptySchema();
    }
  }

  private flush(): void {
    this.port.save(JSON.stringify(this.data));
  }

  private setStatus(s: Suggestion, status: SuggestionStatus): void {
    this.data.items[s.dedupeKey] = { suggestion: s, status, updatedAt: s.createdAt };
    this.flush();
  }

  upsertPending(s: Suggestion): void {
    if (!this.data.items[s.dedupeKey]) this.setStatus(s, "pending");
  }

  markSeen(s: Suggestion): void {
    this.setStatus(s, "seen");
  }

  markDismissed(s: Suggestion): void {
    this.setStatus(s, "dismissed");
  }

  markSnoozed(s: Suggestion): void {
    this.setStatus(s, "snoozed");
  }

  /** dedupeKeys that should not be re-surfaced proactively. */
  seenKeys(): Set<string> {
    const keys = new Set<string>();
    for (const [key, item] of Object.entries(this.data.items)) {
      if (item.status === "seen" || item.status === "dismissed") keys.add(key);
    }
    return keys;
  }

  record(event: InteractionEvent): void {
    this.data.log.push(event);
    this.flush();
  }

  /** +2 per accept, -3 per dismiss, per source; unseen sources => 0. */
  learnedSignal(): LearnedSignal {
    const tally = new Map<string, number>();
    for (const e of this.data.log) {
      const delta = e.outcome === "accepted" ? 2 : e.outcome === "dismissed" ? -3 : 0;
      tally.set(e.sourceId, (tally.get(e.sourceId) ?? 0) + delta);
    }
    return (sourceId: string) => tally.get(sourceId) ?? 0;
  }
}
