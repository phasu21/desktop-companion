export type Millis = number;

export type SuggestionActionType =
  | "open-url"
  | "open-uri"
  | "complete-reminder"
  | "noop";

export interface SuggestionAction {
  type: SuggestionActionType;
  /** url, uri, or domain id (e.g. reminder id). Absent for "noop". */
  payload?: string;
}

export interface Suggestion {
  id: string;
  sourceId: string;
  /** coarse category, e.g. "reminder" | "playlist" | "video". */
  kind: string;
  title: string;
  detail?: string;
  action: SuggestionAction;
  /** 0..100, higher = more important. */
  priority: number;
  /** stable key used for dedupe across ticks. */
  dedupeKey: string;
  createdAt: Millis;
}

export interface SourceContext {
  now: Millis;
  /** last time this source was polled, or null on first poll. */
  lastSeen: Millis | null;
  prefs: Record<string, unknown>;
}

export type NewSuggestion = Omit<Suggestion, "dedupeKey"> & { dedupeKey?: string };

export function makeSuggestion(input: NewSuggestion): Suggestion {
  return {
    ...input,
    dedupeKey: input.dedupeKey ?? `${input.sourceId}:${input.kind}:${input.title}`,
  };
}
