import { beforeEach, describe, expect, it } from "vitest";
import { AttentionBudget } from "../../src/agent/attentionBudget";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
// 2026-06-06T12:00:00Z
const T = Date.parse("2026-06-06T12:00:00Z");

describe("AttentionBudget", () => {
  let b: AttentionBudget;
  beforeEach(() => {
    b = new AttentionBudget({ dailyCap: 2, cooldownMs: HOUR });
  });

  it("allows a spend when fresh", () => {
    expect(b.canSpend(T)).toBe(true);
  });

  it("blocks during cooldown after a spend", () => {
    b.spend(T);
    expect(b.canSpend(T + 30 * 60 * 1000)).toBe(false);
    expect(b.canSpend(T + HOUR)).toBe(true);
  });

  it("blocks once the daily cap is reached", () => {
    b.spend(T);
    b.spend(T + HOUR);
    expect(b.canSpend(T + 2 * HOUR)).toBe(false);
  });

  it("resets the daily count on a new calendar day", () => {
    b.spend(T);
    b.spend(T + HOUR);
    expect(b.canSpend(T + DAY)).toBe(true);
  });

  it("blocks while snoozed and recovers after", () => {
    b.snooze(T + 3 * HOUR);
    expect(b.canSpend(T)).toBe(false);
    expect(b.canSpend(T + 3 * HOUR)).toBe(true);
  });

  it("blocks for the rest of the day when muted", () => {
    b.muteForDay(T);
    expect(b.canSpend(T + 5 * HOUR)).toBe(false);
    expect(b.canSpend(T + DAY)).toBe(true);
  });

  it("a dailyCap of 0 always blocks (only-when-asked)", () => {
    const z = new AttentionBudget({ dailyCap: 0, cooldownMs: 0 });
    expect(z.canSpend(T)).toBe(false);
  });
});
