import type { AttentionBudget } from "../attentionBudget";
import type { TrayItem } from "../foundation/ports";
import type { Millis } from "../types";

export interface AgentTrayDeps {
  budget: AttentionBudget;
  now(): Millis;
  onOpenSuggestions(): void;
  onOpenSettings(): void;
}

const HOUR = 60 * 60 * 1000;

export function buildAgentTrayMenu(deps: AgentTrayDeps): TrayItem[] {
  return [
    {
      id: "snooze-1h",
      label: "Snooze 1 hour",
      onClick: () => deps.budget.snooze(deps.now() + HOUR),
    },
    {
      id: "mute-today",
      label: "Mute for today",
      onClick: () => deps.budget.muteForDay(deps.now()),
    },
    {
      id: "open-suggestions",
      label: "Open suggestions",
      onClick: () => deps.onOpenSuggestions(),
    },
    {
      id: "open-settings",
      label: "Companion Agent settings…",
      onClick: () => deps.onOpenSettings(),
    },
  ];
}
