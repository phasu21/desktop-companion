import type { SourceContext, Suggestion, SuggestionAction } from "../types";

export interface SourceManifest {
  id: string;
  displayName: string;
  version: string;
  pollIntervalSec: number;
  /** capabilities declared up-front, surfaced to the user (agentskills.io-aligned). */
  permissions: string[];
  configSchema: Record<string, unknown>;
}

export interface ActionResult {
  ok: boolean;
  message?: string;
}

export type ConfigValidation = { ok: true } | { ok: false; errors: string[] };

export interface SuggestionSource {
  manifest: SourceManifest;
  poll(ctx: SourceContext): Promise<Suggestion[]>;
  executeAction(action: SuggestionAction): Promise<ActionResult>;
  validateConfig(cfg: Record<string, unknown>): ConfigValidation;
}
