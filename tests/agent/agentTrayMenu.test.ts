import { describe, expect, it } from "vitest";
import { AttentionBudget } from "../../src/agent/attentionBudget";
import { FakeTray } from "../../src/agent/foundation/fakes";
import { buildAgentTrayMenu } from "../../src/agent/tray/agentTrayMenu";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-06-06T12:00:00Z");

describe("buildAgentTrayMenu", () => {
  it("snooze 1h tells the budget to snooze for an hour", () => {
    const tray = new FakeTray();
    const budget = new AttentionBudget({ dailyCap: 3, cooldownMs: 0 });
    tray.setAgentMenu(
      buildAgentTrayMenu({ budget, now: () => NOW, onOpenSuggestions: () => {}, onOpenSettings: () => {} }),
    );
    tray.click("snooze-1h");
    expect(budget.canSpend(NOW)).toBe(false);
    expect(budget.canSpend(NOW + HOUR)).toBe(true);
  });

  it("mute today blocks for the rest of the day", () => {
    const tray = new FakeTray();
    const budget = new AttentionBudget({ dailyCap: 3, cooldownMs: 0 });
    tray.setAgentMenu(
      buildAgentTrayMenu({ budget, now: () => NOW, onOpenSuggestions: () => {}, onOpenSettings: () => {} }),
    );
    tray.click("mute-today");
    expect(budget.canSpend(NOW + 3 * HOUR)).toBe(false);
  });

  it("wires open + settings callbacks", () => {
    const tray = new FakeTray();
    let opened = 0;
    let settings = 0;
    tray.setAgentMenu(
      buildAgentTrayMenu({
        budget: new AttentionBudget({ dailyCap: 3, cooldownMs: 0 }),
        now: () => NOW,
        onOpenSuggestions: () => (opened += 1),
        onOpenSettings: () => (settings += 1),
      }),
    );
    tray.click("open-suggestions");
    tray.click("open-settings");
    expect(opened).toBe(1);
    expect(settings).toBe(1);
  });
});
