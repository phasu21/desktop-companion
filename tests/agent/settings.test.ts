import { describe, expect, it } from "vitest";
import { DEFAULT_AGENT_SETTINGS, budgetConfigFor } from "../../src/agent/settings";

describe("agent settings", () => {
  it("defaults to enabled + gentle", () => {
    expect(DEFAULT_AGENT_SETTINGS.enabled).toBe(true);
    expect(DEFAULT_AGENT_SETTINGS.interruption).toBe("gentle");
  });

  it("maps only-when-asked to a zero daily cap", () => {
    expect(budgetConfigFor("only-when-asked").dailyCap).toBe(0);
  });

  it("increases the daily cap as the level gets chattier", () => {
    expect(budgetConfigFor("gentle").dailyCap).toBeLessThan(budgetConfigFor("moderate").dailyCap);
    expect(budgetConfigFor("moderate").dailyCap).toBeLessThan(budgetConfigFor("chatty").dailyCap);
  });
});
