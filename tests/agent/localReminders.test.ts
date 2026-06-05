import { describe, expect, it } from "vitest";
import {
  InMemoryReminderRepo,
  LocalRemindersSource,
} from "../../src/agent/sources/localReminders";
import { runSourceContract } from "../../src/agent/sources/sourceContract";

runSourceContract("local-reminders", () => new LocalRemindersSource(new InMemoryReminderRepo()));

describe("LocalRemindersSource", () => {
  it("surfaces reminders that are due", async () => {
    const repo = new InMemoryReminderRepo([
      { id: "r1", text: "Pay rent", dueAt: 5000, createdAt: 0, completed: false },
      { id: "r2", text: "Later", dueAt: 50_000, createdAt: 0, completed: false },
    ]);
    const src = new LocalRemindersSource(repo);
    const out = await src.poll({ now: 10_000, lastSeen: null, prefs: {} });
    expect(out.map((s) => s.title)).toEqual(["Pay rent"]);
    expect(out[0]!.action).toEqual({ type: "complete-reminder", payload: "r1" });
  });

  it("does not surface completed reminders", async () => {
    const repo = new InMemoryReminderRepo([
      { id: "r1", text: "Done", dueAt: 1, createdAt: 0, completed: true },
    ]);
    const out = await new LocalRemindersSource(repo).poll({ now: 10_000, lastSeen: null, prefs: {} });
    expect(out).toHaveLength(0);
  });

  it("completes a reminder via executeAction", async () => {
    const repo = new InMemoryReminderRepo([
      { id: "r1", text: "Pay rent", dueAt: 1, createdAt: 0, completed: false },
    ]);
    const src = new LocalRemindersSource(repo);
    const res = await src.executeAction({ type: "complete-reminder", payload: "r1" });
    expect(res.ok).toBe(true);
    expect(repo.get("r1")!.completed).toBe(true);
  });

  it("rejects config whose `lookaheadSec` is not a number", () => {
    const src = new LocalRemindersSource(new InMemoryReminderRepo());
    const v = src.validateConfig({ lookaheadSec: "soon" });
    expect(v.ok).toBe(false);
  });
});
