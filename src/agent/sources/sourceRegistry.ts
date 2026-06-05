import type { SuggestionSource } from "./suggestionSource";

export class SourceRegistry {
  private sources = new Map<string, SuggestionSource>();

  register(source: SuggestionSource): void {
    if (this.sources.has(source.manifest.id)) {
      throw new Error(`source already registered: ${source.manifest.id}`);
    }
    this.sources.set(source.manifest.id, source);
  }

  get(id: string): SuggestionSource | undefined {
    return this.sources.get(id);
  }

  /** sources whose id is in `enabledIds`, in registration order. */
  enabledSources(enabledIds: Set<string>): SuggestionSource[] {
    return [...this.sources.values()].filter((s) => enabledIds.has(s.manifest.id));
  }
}
