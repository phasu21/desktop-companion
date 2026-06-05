import type { BudgetConfig } from "./attentionBudget";
import type { DndRange } from "./quietPolicy";

export type InterruptionLevel = "only-when-asked" | "gentle" | "moderate" | "chatty";

export interface SourceSettings {
  enabled: boolean;
  config: Record<string, unknown>;
}

export interface AgentSettings {
  enabled: boolean;
  interruption: InterruptionLevel;
  dndRanges: DndRange[];
  maxIdleMsPresent: number;
  perSource: Record<string, SourceSettings>;
}

const MIN = 60 * 1000;

const BUDGETS: Record<InterruptionLevel, BudgetConfig> = {
  "only-when-asked": { dailyCap: 0, cooldownMs: 0 },
  gentle: { dailyCap: 3, cooldownMs: 120 * MIN },
  moderate: { dailyCap: 6, cooldownMs: 45 * MIN },
  chatty: { dailyCap: 20, cooldownMs: 10 * MIN },
};

export function budgetConfigFor(level: InterruptionLevel): BudgetConfig {
  return BUDGETS[level];
}

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  enabled: true,
  interruption: "gentle",
  dndRanges: [{ startMin: 22 * 60, endMin: 7 * 60 }],
  maxIdleMsPresent: 5 * MIN,
  perSource: {
    "local-reminders": { enabled: true, config: {} },
  },
};
