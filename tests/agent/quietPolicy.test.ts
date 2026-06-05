import { describe, expect, it } from "vitest";
import { QuietPolicy } from "../../src/agent/quietPolicy";

const NOON = Date.parse("2026-06-06T12:00:00Z"); // 12:00 UTC
const config = {
  maxIdleMsPresent: 5 * 60 * 1000,
  // DND 22:00–07:00 (wraps midnight), expressed in UTC minutes for the test.
  dndRanges: [{ startMin: 22 * 60, endMin: 7 * 60 }],
};

describe("QuietPolicy", () => {
  const policy = new QuietPolicy(config);

  it("allows when active, present, and outside DND", () => {
    expect(policy.ok(NOON, { idleMs: 1000, isTyping: false })).toBe(true);
  });

  it("blocks while typing", () => {
    expect(policy.ok(NOON, { idleMs: 1000, isTyping: true })).toBe(false);
  });

  it("blocks when the user is absent (idle beyond presence window)", () => {
    expect(policy.ok(NOON, { idleMs: 10 * 60 * 1000, isTyping: false })).toBe(false);
  });

  it("blocks inside a wrap-around DND range", () => {
    const at2300 = Date.parse("2026-06-06T23:00:00Z");
    expect(policy.ok(at2300, { idleMs: 1000, isTyping: false })).toBe(false);
    const at0300 = Date.parse("2026-06-06T03:00:00Z");
    expect(policy.ok(at0300, { idleMs: 1000, isTyping: false })).toBe(false);
  });
});
