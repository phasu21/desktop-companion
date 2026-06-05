import { describe, expect, it } from "vitest";
import { TemplatePhraser } from "../../src/agent/phraser/templatePhraser";

describe("TemplatePhraser", () => {
  const phraser = new TemplatePhraser();
  const voice = { name: "Bongo" };

  it("is deterministic for the same input", async () => {
    const a = await phraser.phrase({ kind: "reminder", title: "Pay rent" }, voice);
    const b = await phraser.phrase({ kind: "reminder", title: "Pay rent" }, voice);
    expect(a).toBe(b);
  });

  it("includes the title", async () => {
    const line = await phraser.phrase({ kind: "reminder", title: "Pay rent" }, voice);
    expect(line).toContain("Pay rent");
  });

  it("uses a generic template for unknown kinds", async () => {
    const line = await phraser.phrase({ kind: "mystery", title: "Thing" }, voice);
    expect(line).toContain("Thing");
  });
});
