import type { Millis, Suggestion } from "./types";

export type LearnedSignal = (sourceId: string) => number;

export interface RankOptions {
  now: Millis;
  seenKeys: Set<string>;
  /** per-source adjustment derived from the interaction log. */
  learned: LearnedSignal;
}

function score(s: Suggestion, opts: RankOptions): number {
  // newer suggestions get a tiny recency nudge (max ~1 point over an hour)
  const ageMin = Math.max(0, (opts.now - s.createdAt) / 60_000);
  const recency = Math.max(0, 1 - ageMin / 60);
  return s.priority + opts.learned(s.sourceId) + recency;
}

export function rankAndFilter(candidates: Suggestion[], opts: RankOptions): Suggestion[] {
  const byKey = new Map<string, Suggestion>();
  for (const s of candidates) {
    if (opts.seenKeys.has(s.dedupeKey)) continue;
    const existing = byKey.get(s.dedupeKey);
    if (!existing || s.priority > existing.priority) byKey.set(s.dedupeKey, s);
  }
  return [...byKey.values()].sort((a, b) => score(b, opts) - score(a, opts));
}
