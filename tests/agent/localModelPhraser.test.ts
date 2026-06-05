import { describe, expect, it } from "vitest";
import { LocalModelPhraser, type ModelClient } from "../../src/agent/phraser/localModelPhraser";
import { TemplatePhraser } from "../../src/agent/phraser/templatePhraser";

const voice = { name: "Bongo" };

function client(opts: { available: boolean; reply?: string; throws?: boolean }): ModelClient {
  return {
    isAvailable: async () => opts.available,
    complete: async () => {
      if (opts.throws) throw new Error("model down");
      return opts.reply ?? "  A friendly line.\nsecond line  ";
    },
  };
}

describe("LocalModelPhraser", () => {
  const fallback = new TemplatePhraser();

  it("uses the model when available and returns a single trimmed line", async () => {
    const p = new LocalModelPhraser(client({ available: true }), fallback);
    const line = await p.phrase({ kind: "reminder", title: "Pay rent" }, voice);
    expect(line).toBe("A friendly line.");
  });

  it("falls back to templates when the model is unavailable", async () => {
    const p = new LocalModelPhraser(client({ available: false }), fallback);
    const line = await p.phrase({ kind: "reminder", title: "Pay rent" }, voice);
    expect(line).toContain("Pay rent");
  });

  it("falls back to templates when the model throws", async () => {
    const p = new LocalModelPhraser(client({ available: true, throws: true }), fallback);
    const line = await p.phrase({ kind: "reminder", title: "Pay rent" }, voice);
    expect(line).toContain("Pay rent");
  });
});
