import type { Millis } from "./types";

export interface BudgetConfig {
  /** max proactive nudges per calendar day. 0 disables proactive surfacing. */
  dailyCap: number;
  /** minimum gap between nudges. */
  cooldownMs: Millis;
}

export interface BudgetState {
  dayKey: string;
  spentToday: number;
  lastSpendAt: Millis | null;
  snoozedUntil: Millis | null;
  mutedDayKey: string | null;
}

function dayKeyOf(now: Millis): string {
  return new Date(now).toISOString().slice(0, 10);
}

export class AttentionBudget {
  private state: BudgetState;

  constructor(
    private readonly config: BudgetConfig,
    state?: Partial<BudgetState>,
  ) {
    this.state = {
      dayKey: state?.dayKey ?? "",
      spentToday: state?.spentToday ?? 0,
      lastSpendAt: state?.lastSpendAt ?? null,
      snoozedUntil: state?.snoozedUntil ?? null,
      mutedDayKey: state?.mutedDayKey ?? null,
    };
  }

  private rollDay(now: Millis): void {
    const key = dayKeyOf(now);
    if (this.state.dayKey !== key) {
      this.state.dayKey = key;
      this.state.spentToday = 0;
    }
  }

  canSpend(now: Millis): boolean {
    this.rollDay(now);
    if (this.config.dailyCap <= 0) return false;
    if (this.state.mutedDayKey === this.state.dayKey) return false;
    if (this.state.snoozedUntil !== null && now < this.state.snoozedUntil) return false;
    if (this.state.spentToday >= this.config.dailyCap) return false;
    if (this.state.lastSpendAt !== null && now - this.state.lastSpendAt < this.config.cooldownMs) {
      return false;
    }
    return true;
  }

  spend(now: Millis): void {
    this.rollDay(now);
    this.state.spentToday += 1;
    this.state.lastSpendAt = now;
  }

  snooze(untilMs: Millis): void {
    this.state.snoozedUntil = untilMs;
  }

  muteForDay(now: Millis): void {
    this.state.mutedDayKey = dayKeyOf(now);
  }

  snapshot(): BudgetState {
    return { ...this.state };
  }
}
