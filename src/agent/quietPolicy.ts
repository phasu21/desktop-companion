import type { Millis } from "./types";

export interface InputState {
  /** ms since the last input event. */
  idleMs: Millis;
  isTyping: boolean;
}

export interface DndRange {
  /** minutes-of-day [0,1440). If startMin > endMin the range wraps midnight. */
  startMin: number;
  endMin: number;
}

export interface QuietConfig {
  /** above this idle, treat the user as absent and stay quiet. */
  maxIdleMsPresent: Millis;
  dndRanges: DndRange[];
}

function minuteOfDayUTC(now: Millis): number {
  const d = new Date(now);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

function inRange(minute: number, r: DndRange): boolean {
  if (r.startMin <= r.endMin) return minute >= r.startMin && minute < r.endMin;
  // wraps midnight
  return minute >= r.startMin || minute < r.endMin;
}

export class QuietPolicy {
  constructor(private readonly config: QuietConfig) {}

  ok(now: Millis, input: InputState): boolean {
    if (input.isTyping) return false;
    if (input.idleMs > this.config.maxIdleMsPresent) return false;
    const minute = minuteOfDayUTC(now);
    if (this.config.dndRanges.some((r) => inRange(minute, r))) return false;
    return true;
  }
}
