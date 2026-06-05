# Companion Agent — Proactive Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the v1 Companion Agent — a proactive loop that surfaces one tasteful suggestion at a time through the pet, with a single `local-reminders` source behind a pluggable, MCP/agentskills-aligned `SuggestionSource` boundary.

**Architecture:** All decision logic is pure TypeScript under `src/agent/`, unit-tested with Vitest and no app launch. A `CompanionAgent` loop collects candidate `Suggestion`s from registered sources, dedupes/ranks them, gates them through two pure modules (`AttentionBudget` for cadence, `QuietPolicy` for timing), phrases the winner with a local-model-first `Phraser` (template fallback), and renders it via a `Renderer` port. Foundation pieces the PRD will build later (input observer, renderer, tray, clock) are defined here as small ports with in-memory fakes, so the agent is fully testable in isolation.

**Tech Stack:** TypeScript (ESM, strict), Vitest, Node 20+. No framework dependencies in `src/agent/` — it drops into the planned Tauri frontend later.

---

## File Structure

```
package.json                              # npm scripts + deps (vitest, typescript)
tsconfig.json                             # strict TS, ESM
vitest.config.ts                          # test config
src/agent/
  types.ts                                # Suggestion, SuggestionAction, SourceContext, Millis
  attentionBudget.ts                      # AttentionBudget (pure cadence gate)
  quietPolicy.ts                          # QuietPolicy (pure timing gate)
  ranking.ts                              # rankAndFilter (dedupe + score + learned signal)
  settings.ts                             # AgentSettings, defaults, budgetConfigFor(level)
  store/
    persistence.ts                        # PersistencePort + InMemoryPersistence
    suggestionStore.ts                    # SuggestionStore (versioned schema + interaction log)
  phraser/
    phraser.ts                            # Phraser interface, PhraserInput, Voice
    templatePhraser.ts                    # TemplatePhraser (deterministic fallback)
    localModelPhraser.ts                  # LocalModelPhraser (Ollama port) + fallback
  sources/
    suggestionSource.ts                   # SuggestionSource, SourceManifest, ActionResult
    sourceRegistry.ts                     # SourceRegistry
    sourceContract.ts                     # runSourceContract() reusable test suite
    localReminders.ts                     # local-reminders source + InMemoryReminderRepo
  foundation/
    ports.ts                              # Clock, InputObserver, Renderer, Tray, AnimationState
    fakes.ts                              # FakeClock, FakeInputObserver, FakeRenderer, FakeTray
  presenter/
    suggestionPresenter.ts                # cue -> bubble logic driving Renderer + animation states
  companionAgent.ts                       # the loop: tick() wiring everything
  tray/
    agentTrayMenu.ts                      # buildAgentTrayMenu() snooze/mute/open/settings
tests/agent/                              # mirrors src/agent/ with *.test.ts files
```

Every file has one responsibility. The two gates (`attentionBudget`, `quietPolicy`) are pure and own the anti-annoyance behavior. `companionAgent.ts` only orchestrates — no business rules live there that aren't covered by a unit elsewhere.

---

## Task 1: Project scaffold

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `src/agent/smoke.ts`
- Test: `tests/agent/smoke.test.ts`

- [ ] **Step 1: Write `package.json`**

```json
{
  "name": "desktop-companion",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "typescript": "^5.5.4",
    "vitest": "^2.0.5"
  }
}
```

- [ ] **Step 2: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "types": ["vitest/globals"]
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 3: Write `vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
```

- [ ] **Step 4: Write the smoke source and test**

`src/agent/smoke.ts`:

```ts
export const AGENT_VERSION = "0.0.0";
```

`tests/agent/smoke.test.ts`:

```ts
import { expect, test } from "vitest";
import { AGENT_VERSION } from "../../src/agent/smoke";

test("toolchain runs", () => {
  expect(AGENT_VERSION).toBe("0.0.0");
});
```

- [ ] **Step 5: Install and run**

Run: `npm install && npm test`
Expected: 1 passing test (`tests/agent/smoke.test.ts`).

- [ ] **Step 6: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts src/agent/smoke.ts tests/agent/smoke.test.ts
git commit -m "chore: scaffold TS + Vitest toolchain for companion agent"
```

---

## Task 2: Core types

**Files:**
- Create: `src/agent/types.ts`
- Test: `tests/agent/types.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/types.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { makeSuggestion } from "../../src/agent/types";

describe("makeSuggestion", () => {
  it("defaults dedupeKey to `${sourceId}:${kind}:${title}` when omitted", () => {
    const s = makeSuggestion({
      id: "1",
      sourceId: "local-reminders",
      kind: "reminder",
      title: "Pay rent",
      action: { type: "complete-reminder", payload: "r1" },
      priority: 50,
      createdAt: 1000,
    });
    expect(s.dedupeKey).toBe("local-reminders:reminder:Pay rent");
  });

  it("keeps an explicit dedupeKey", () => {
    const s = makeSuggestion({
      id: "1",
      sourceId: "x",
      kind: "k",
      title: "t",
      action: { type: "noop" },
      priority: 0,
      createdAt: 0,
      dedupeKey: "explicit",
    });
    expect(s.dedupeKey).toBe("explicit");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/types.test.ts`
Expected: FAIL — cannot find module / `makeSuggestion` not exported.

- [ ] **Step 3: Write `src/agent/types.ts`**

```ts
export type Millis = number;

export type SuggestionActionType =
  | "open-url"
  | "open-uri"
  | "complete-reminder"
  | "noop";

export interface SuggestionAction {
  type: SuggestionActionType;
  /** url, uri, or domain id (e.g. reminder id). Absent for "noop". */
  payload?: string;
}

export interface Suggestion {
  id: string;
  sourceId: string;
  /** coarse category, e.g. "reminder" | "playlist" | "video". */
  kind: string;
  title: string;
  detail?: string;
  action: SuggestionAction;
  /** 0..100, higher = more important. */
  priority: number;
  /** stable key used for dedupe across ticks. */
  dedupeKey: string;
  createdAt: Millis;
}

export interface SourceContext {
  now: Millis;
  /** last time this source was polled, or null on first poll. */
  lastSeen: Millis | null;
  prefs: Record<string, unknown>;
}

export type NewSuggestion = Omit<Suggestion, "dedupeKey"> & { dedupeKey?: string };

export function makeSuggestion(input: NewSuggestion): Suggestion {
  return {
    ...input,
    dedupeKey: input.dedupeKey ?? `${input.sourceId}:${input.kind}:${input.title}`,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/types.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/types.ts tests/agent/types.test.ts
git commit -m "feat(agent): core Suggestion types + factory"
```

---

## Task 3: AttentionBudget (cadence gate)

**Files:**
- Create: `src/agent/attentionBudget.ts`
- Test: `tests/agent/attentionBudget.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/attentionBudget.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { AttentionBudget } from "../../src/agent/attentionBudget";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
// 2026-06-06T12:00:00Z
const T = Date.parse("2026-06-06T12:00:00Z");

describe("AttentionBudget", () => {
  let b: AttentionBudget;
  beforeEach(() => {
    b = new AttentionBudget({ dailyCap: 2, cooldownMs: HOUR });
  });

  it("allows a spend when fresh", () => {
    expect(b.canSpend(T)).toBe(true);
  });

  it("blocks during cooldown after a spend", () => {
    b.spend(T);
    expect(b.canSpend(T + 30 * 60 * 1000)).toBe(false);
    expect(b.canSpend(T + HOUR)).toBe(true);
  });

  it("blocks once the daily cap is reached", () => {
    b.spend(T);
    b.spend(T + HOUR);
    expect(b.canSpend(T + 2 * HOUR)).toBe(false);
  });

  it("resets the daily count on a new calendar day", () => {
    b.spend(T);
    b.spend(T + HOUR);
    expect(b.canSpend(T + DAY)).toBe(true);
  });

  it("blocks while snoozed and recovers after", () => {
    b.snooze(T + 3 * HOUR);
    expect(b.canSpend(T)).toBe(false);
    expect(b.canSpend(T + 3 * HOUR)).toBe(true);
  });

  it("blocks for the rest of the day when muted", () => {
    b.muteForDay(T);
    expect(b.canSpend(T + 5 * HOUR)).toBe(false);
    expect(b.canSpend(T + DAY)).toBe(true);
  });

  it("a dailyCap of 0 always blocks (only-when-asked)", () => {
    const z = new AttentionBudget({ dailyCap: 0, cooldownMs: 0 });
    expect(z.canSpend(T)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/attentionBudget.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/agent/attentionBudget.ts`**

```ts
import type { Millis } from "./types";

export interface BudgetConfig {
  /** max proactive nudges per calendar day. 0 disables proactive surfacing. */
  dailyCap: number;
  /** minimum gap between nudges. */
  cooldownMs: Millis;
}

export interface BudgetState {
  dayKey: string;
  spentToday: number;
  lastSpendAt: Millis | null;
  snoozedUntil: Millis | null;
  mutedDayKey: string | null;
}

function dayKeyOf(now: Millis): string {
  return new Date(now).toISOString().slice(0, 10);
}

export class AttentionBudget {
  private state: BudgetState;

  constructor(
    private readonly config: BudgetConfig,
    state?: Partial<BudgetState>,
  ) {
    this.state = {
      dayKey: state?.dayKey ?? "",
      spentToday: state?.spentToday ?? 0,
      lastSpendAt: state?.lastSpendAt ?? null,
      snoozedUntil: state?.snoozedUntil ?? null,
      mutedDayKey: state?.mutedDayKey ?? null,
    };
  }

  private rollDay(now: Millis): void {
    const key = dayKeyOf(now);
    if (this.state.dayKey !== key) {
      this.state.dayKey = key;
      this.state.spentToday = 0;
    }
  }

  canSpend(now: Millis): boolean {
    this.rollDay(now);
    if (this.config.dailyCap <= 0) return false;
    if (this.state.mutedDayKey === this.state.dayKey) return false;
    if (this.state.snoozedUntil !== null && now < this.state.snoozedUntil) return false;
    if (this.state.spentToday >= this.config.dailyCap) return false;
    if (this.state.lastSpendAt !== null && now - this.state.lastSpendAt < this.config.cooldownMs) {
      return false;
    }
    return true;
  }

  spend(now: Millis): void {
    this.rollDay(now);
    this.state.spentToday += 1;
    this.state.lastSpendAt = now;
  }

  snooze(untilMs: Millis): void {
    this.state.snoozedUntil = untilMs;
  }

  muteForDay(now: Millis): void {
    this.state.mutedDayKey = dayKeyOf(now);
  }

  snapshot(): BudgetState {
    return { ...this.state };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/attentionBudget.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/attentionBudget.ts tests/agent/attentionBudget.test.ts
git commit -m "feat(agent): AttentionBudget cadence gate"
```

---

## Task 4: QuietPolicy (timing gate)

**Files:**
- Create: `src/agent/quietPolicy.ts`
- Test: `tests/agent/quietPolicy.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/quietPolicy.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/quietPolicy.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/agent/quietPolicy.ts`**

```ts
import type { Millis } from "./types";

export interface InputState {
  /** ms since the last input event. */
  idleMs: Millis;
  isTyping: boolean;
}

export interface DndRange {
  /** minutes-of-day [0,1440). If startMin > endMin the range wraps midnight. */
  startMin: number;
  endMin: number;
}

export interface QuietConfig {
  /** above this idle, treat the user as absent and stay quiet. */
  maxIdleMsPresent: Millis;
  dndRanges: DndRange[];
}

function minuteOfDayUTC(now: Millis): number {
  const d = new Date(now);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

function inRange(minute: number, r: DndRange): boolean {
  if (r.startMin <= r.endMin) return minute >= r.startMin && minute < r.endMin;
  // wraps midnight
  return minute >= r.startMin || minute < r.endMin;
}

export class QuietPolicy {
  constructor(private readonly config: QuietConfig) {}

  ok(now: Millis, input: InputState): boolean {
    if (input.isTyping) return false;
    if (input.idleMs > this.config.maxIdleMsPresent) return false;
    const minute = minuteOfDayUTC(now);
    if (this.config.dndRanges.some((r) => inRange(minute, r))) return false;
    return true;
  }
}
```

> Note: minutes are evaluated in UTC for deterministic tests. When wired to the real app, pass DND ranges already converted to the user's local offset, or swap `getUTCHours` for `getHours` once a timezone strategy is chosen (tracked in the spec's Open Questions).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/quietPolicy.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/quietPolicy.ts tests/agent/quietPolicy.test.ts
git commit -m "feat(agent): QuietPolicy timing gate"
```

---

## Task 5: Ranking + dedupe

**Files:**
- Create: `src/agent/ranking.ts`
- Test: `tests/agent/ranking.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/ranking.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { rankAndFilter } from "../../src/agent/ranking";
import { makeSuggestion } from "../../src/agent/types";

const now = 10_000;
const mk = (over: Partial<Parameters<typeof makeSuggestion>[0]> & { title: string }) =>
  makeSuggestion({
    id: over.title,
    sourceId: over.sourceId ?? "s",
    kind: over.kind ?? "k",
    title: over.title,
    action: { type: "noop" },
    priority: over.priority ?? 50,
    createdAt: over.createdAt ?? now,
  });

describe("rankAndFilter", () => {
  it("excludes suggestions whose dedupeKey is already seen", () => {
    const seen = new Set(["s:k:A"]);
    const out = rankAndFilter([mk({ title: "A" }), mk({ title: "B" })], {
      now,
      seenKeys: seen,
      learned: () => 0,
    });
    expect(out.map((s) => s.title)).toEqual(["B"]);
  });

  it("collapses duplicate dedupeKeys, keeping the higher priority", () => {
    const out = rankAndFilter(
      [mk({ title: "A", priority: 10 }), mk({ title: "A", priority: 90 })],
      { now, seenKeys: new Set(), learned: () => 0 },
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.priority).toBe(90);
  });

  it("orders by priority then learned signal", () => {
    const learned = (sourceId: string) => (sourceId === "fav" ? 100 : 0);
    const out = rankAndFilter(
      [
        mk({ title: "low", sourceId: "fav", priority: 1 }),
        mk({ title: "high", sourceId: "s", priority: 40 }),
      ],
      { now, seenKeys: new Set(), learned },
    );
    expect(out[0]!.title).toBe("low"); // 1 + 100 learned beats 40 + 0
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/ranking.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/agent/ranking.ts`**

```ts
import type { Millis, Suggestion } from "./types";

export type LearnedSignal = (sourceId: string) => number;

export interface RankOptions {
  now: Millis;
  seenKeys: Set<string>;
  /** per-source adjustment derived from the interaction log. */
  learned: LearnedSignal;
}

function score(s: Suggestion, opts: RankOptions): number {
  // newer suggestions get a tiny recency nudge (max ~1 point over an hour)
  const ageMin = Math.max(0, (opts.now - s.createdAt) / 60_000);
  const recency = Math.max(0, 1 - ageMin / 60);
  return s.priority + opts.learned(s.sourceId) + recency;
}

export function rankAndFilter(candidates: Suggestion[], opts: RankOptions): Suggestion[] {
  const byKey = new Map<string, Suggestion>();
  for (const s of candidates) {
    if (opts.seenKeys.has(s.dedupeKey)) continue;
    const existing = byKey.get(s.dedupeKey);
    if (!existing || s.priority > existing.priority) byKey.set(s.dedupeKey, s);
  }
  return [...byKey.values()].sort((a, b) => score(b, opts) - score(a, opts));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/ranking.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/ranking.ts tests/agent/ranking.test.ts
git commit -m "feat(agent): rankAndFilter dedupe + scoring"
```

---

## Task 6: Suggestion Store (persistence + interaction log)

**Files:**
- Create: `src/agent/store/persistence.ts`
- Create: `src/agent/store/suggestionStore.ts`
- Test: `tests/agent/suggestionStore.test.ts`

- [ ] **Step 1: Write the persistence port + in-memory adapter**

`src/agent/store/persistence.ts`:

```ts
export interface PersistencePort {
  load(): string | null;
  save(serialized: string): void;
}

export class InMemoryPersistence implements PersistencePort {
  constructor(private data: string | null = null) {}
  load(): string | null {
    return this.data;
  }
  save(serialized: string): void {
    this.data = serialized;
  }
}
```

- [ ] **Step 2: Write the failing test**

`tests/agent/suggestionStore.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { InMemoryPersistence } from "../../src/agent/store/persistence";
import { SuggestionStore } from "../../src/agent/store/suggestionStore";
import { makeSuggestion } from "../../src/agent/types";

const sug = makeSuggestion({
  id: "1",
  sourceId: "local-reminders",
  kind: "reminder",
  title: "Pay rent",
  action: { type: "complete-reminder", payload: "r1" },
  priority: 50,
  createdAt: 1000,
});

describe("SuggestionStore", () => {
  it("marks a suggestion seen and reports it in seenKeys", () => {
    const store = new SuggestionStore(new InMemoryPersistence());
    store.upsertPending(sug);
    store.markSeen(sug);
    expect(store.seenKeys().has(sug.dedupeKey)).toBe(true);
  });

  it("persists across instances via the port", () => {
    const port = new InMemoryPersistence();
    const a = new SuggestionStore(port);
    a.upsertPending(sug);
    a.markSeen(sug);
    const b = new SuggestionStore(port);
    expect(b.seenKeys().has(sug.dedupeKey)).toBe(true);
  });

  it("falls back to defaults on invalid stored data", () => {
    const store = new SuggestionStore(new InMemoryPersistence("not json"));
    expect(store.seenKeys().size).toBe(0);
  });

  it("falls back to defaults on an unknown schema version", () => {
    const store = new SuggestionStore(new InMemoryPersistence(JSON.stringify({ version: 99 })));
    expect(store.seenKeys().size).toBe(0);
  });

  it("builds a learned signal that rewards accepts and penalizes dismisses", () => {
    const store = new SuggestionStore(new InMemoryPersistence());
    store.record({ dedupeKey: "k", sourceId: "fav", kind: "reminder", outcome: "accepted", at: 1 });
    store.record({ dedupeKey: "k2", sourceId: "spam", kind: "reminder", outcome: "dismissed", at: 2 });
    const learned = store.learnedSignal();
    expect(learned("fav")).toBeGreaterThan(0);
    expect(learned("spam")).toBeLessThan(0);
    expect(learned("unknown")).toBe(0);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/agent/suggestionStore.test.ts`
Expected: FAIL — `SuggestionStore` module not found.

- [ ] **Step 4: Write `src/agent/store/suggestionStore.ts`**

```ts
import type { LearnedSignal } from "../ranking";
import type { Millis, Suggestion } from "../types";

export type SuggestionStatus = "pending" | "seen" | "snoozed" | "dismissed";
export type InteractionOutcome = "accepted" | "dismissed" | "snoozed";

export interface StoredSuggestion {
  suggestion: Suggestion;
  status: SuggestionStatus;
  updatedAt: Millis;
}

export interface InteractionEvent {
  dedupeKey: string;
  sourceId: string;
  kind: string;
  outcome: InteractionOutcome;
  at: Millis;
}

interface SchemaV1 {
  version: 1;
  items: Record<string, StoredSuggestion>;
  log: InteractionEvent[];
}

function emptySchema(): SchemaV1 {
  return { version: 1, items: {}, log: [] };
}

export class SuggestionStore {
  private data: SchemaV1;

  constructor(private readonly port: { load(): string | null; save(s: string): void }) {
    this.data = SuggestionStore.read(port.load());
  }

  private static read(raw: string | null): SchemaV1 {
    if (!raw) return emptySchema();
    try {
      const parsed = JSON.parse(raw) as Partial<SchemaV1>;
      if (parsed.version !== 1 || !parsed.items || !parsed.log) return emptySchema();
      return { version: 1, items: parsed.items, log: parsed.log };
    } catch {
      return emptySchema();
    }
  }

  private flush(): void {
    this.port.save(JSON.stringify(this.data));
  }

  private setStatus(s: Suggestion, status: SuggestionStatus): void {
    this.data.items[s.dedupeKey] = { suggestion: s, status, updatedAt: s.createdAt };
    this.flush();
  }

  upsertPending(s: Suggestion): void {
    if (!this.data.items[s.dedupeKey]) this.setStatus(s, "pending");
  }

  markSeen(s: Suggestion): void {
    this.setStatus(s, "seen");
  }

  markDismissed(s: Suggestion): void {
    this.setStatus(s, "dismissed");
  }

  markSnoozed(s: Suggestion): void {
    this.setStatus(s, "snoozed");
  }

  /** dedupeKeys that should not be re-surfaced proactively. */
  seenKeys(): Set<string> {
    const keys = new Set<string>();
    for (const [key, item] of Object.entries(this.data.items)) {
      if (item.status === "seen" || item.status === "dismissed") keys.add(key);
    }
    return keys;
  }

  record(event: InteractionEvent): void {
    this.data.log.push(event);
    this.flush();
  }

  /** +2 per accept, -3 per dismiss, per source; unseen sources => 0. */
  learnedSignal(): LearnedSignal {
    const tally = new Map<string, number>();
    for (const e of this.data.log) {
      const delta = e.outcome === "accepted" ? 2 : e.outcome === "dismissed" ? -3 : 0;
      tally.set(e.sourceId, (tally.get(e.sourceId) ?? 0) + delta);
    }
    return (sourceId: string) => tally.get(sourceId) ?? 0;
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run tests/agent/suggestionStore.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Commit**

```bash
git add src/agent/store/ tests/agent/suggestionStore.test.ts
git commit -m "feat(agent): SuggestionStore with versioned schema + interaction log"
```

---

## Task 7: Phraser interface + TemplatePhraser

**Files:**
- Create: `src/agent/phraser/phraser.ts`
- Create: `src/agent/phraser/templatePhraser.ts`
- Test: `tests/agent/templatePhraser.test.ts`

- [ ] **Step 1: Write the interface**

`src/agent/phraser/phraser.ts`:

```ts
import type { Suggestion } from "../types";

/** The ONLY data the phraser may see — enforces the privacy boundary at the type level. */
export type PhraserInput = Pick<Suggestion, "kind" | "title" | "detail">;

export interface Voice {
  name: string;
}

export interface Phraser {
  phrase(input: PhraserInput, voice: Voice): Promise<string>;
}

export function toPhraserInput(s: Suggestion): PhraserInput {
  return { kind: s.kind, title: s.title, detail: s.detail };
}
```

- [ ] **Step 2: Write the failing test**

`tests/agent/templatePhraser.test.ts`:

```ts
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
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/agent/templatePhraser.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Write `src/agent/phraser/templatePhraser.ts`**

```ts
import type { Phraser, PhraserInput, Voice } from "./phraser";

const TEMPLATES: Record<string, string[]> = {
  reminder: ["Don't forget: {title}", "Psst — {title}?", "Still on your list: {title}"],
  playlist: ["Feel like some music? {title}", "Maybe play {title}?"],
  video: ["New from a favorite: {title}", "Fresh upload: {title}"],
  _default: ["Hey — {title}", "Thought you'd want: {title}"],
};

/** Deterministic template selection so output is stable per input (no randomness). */
function pick(list: string[], seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return list[h % list.length]!;
}

export class TemplatePhraser implements Phraser {
  async phrase(input: PhraserInput, _voice: Voice): Promise<string> {
    const list = TEMPLATES[input.kind] ?? TEMPLATES._default!;
    return pick(list, input.kind + "|" + input.title).replace("{title}", input.title);
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run tests/agent/templatePhraser.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add src/agent/phraser/phraser.ts src/agent/phraser/templatePhraser.ts tests/agent/templatePhraser.test.ts
git commit -m "feat(agent): Phraser boundary + deterministic TemplatePhraser"
```

---

## Task 8: LocalModelPhraser with template fallback

**Files:**
- Create: `src/agent/phraser/localModelPhraser.ts`
- Test: `tests/agent/localModelPhraser.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/localModelPhraser.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/localModelPhraser.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/agent/phraser/localModelPhraser.ts`**

```ts
import type { Phraser, PhraserInput, Voice } from "./phraser";

/** Port over an on-device model runner (e.g. Ollama). Implementations live in the Tauri layer. */
export interface ModelClient {
  isAvailable(): Promise<boolean>;
  complete(prompt: string): Promise<string>;
}

function buildPrompt(input: PhraserInput, voice: Voice): string {
  // Only safe fields are interpolated. No activity/screen/keystroke data is available here.
  const detail = input.detail ? `\nDetail: ${input.detail}` : "";
  return [
    `You are ${voice.name}, a cute desktop pet. Write ONE short, friendly line (max 12 words)`,
    `suggesting the following to the user. No quotes, no emoji spam.`,
    `Kind: ${input.kind}\nTitle: ${input.title}${detail}`,
  ].join("\n");
}

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/)[0]!.trim();
}

export class LocalModelPhraser implements Phraser {
  constructor(
    private readonly client: ModelClient,
    private readonly fallback: Phraser,
  ) {}

  async phrase(input: PhraserInput, voice: Voice): Promise<string> {
    try {
      if (!(await this.client.isAvailable())) return this.fallback.phrase(input, voice);
      const out = await this.client.complete(buildPrompt(input, voice));
      const line = firstLine(out);
      return line.length > 0 ? line : this.fallback.phrase(input, voice);
    } catch {
      return this.fallback.phrase(input, voice);
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/localModelPhraser.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/phraser/localModelPhraser.ts tests/agent/localModelPhraser.test.ts
git commit -m "feat(agent): LocalModelPhraser with guaranteed template fallback"
```

---

## Task 9: SuggestionSource interface + registry + contract suite

**Files:**
- Create: `src/agent/sources/suggestionSource.ts`
- Create: `src/agent/sources/sourceRegistry.ts`
- Create: `src/agent/sources/sourceContract.ts`
- Test: `tests/agent/sourceRegistry.test.ts`

- [ ] **Step 1: Write the interface**

`src/agent/sources/suggestionSource.ts`:

```ts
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
```

- [ ] **Step 2: Write the registry**

`src/agent/sources/sourceRegistry.ts`:

```ts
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
```

- [ ] **Step 3: Write the reusable contract suite**

`src/agent/sources/sourceContract.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { SuggestionSource } from "./suggestionSource";

/** Every SuggestionSource implementation must pass this. Call it from the source's test file. */
export function runSourceContract(name: string, makeSource: () => SuggestionSource): void {
  describe(`SuggestionSource contract: ${name}`, () => {
    it("has a well-formed manifest", () => {
      const m = makeSource().manifest;
      expect(m.id).toBeTruthy();
      expect(m.displayName).toBeTruthy();
      expect(m.version).toBeTruthy();
      expect(m.pollIntervalSec).toBeGreaterThan(0);
      expect(Array.isArray(m.permissions)).toBe(true);
    });

    it("poll() returns suggestions tagged with this source's id", async () => {
      const src = makeSource();
      const out = await src.poll({ now: 1000, lastSeen: null, prefs: {} });
      expect(Array.isArray(out)).toBe(true);
      for (const s of out) expect(s.sourceId).toBe(src.manifest.id);
    });

    it("validateConfig() returns a tagged result", () => {
      const v = makeSource().validateConfig({});
      expect(typeof v.ok).toBe("boolean");
      if (!v.ok) expect(Array.isArray(v.errors)).toBe(true);
    });

    it("executeAction() resolves to an ActionResult", async () => {
      const r = await makeSource().executeAction({ type: "noop" });
      expect(typeof r.ok).toBe("boolean");
    });
  });
}
```

- [ ] **Step 4: Write the registry test**

`tests/agent/sourceRegistry.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { SourceRegistry } from "../../src/agent/sources/sourceRegistry";
import type { SuggestionSource } from "../../src/agent/sources/suggestionSource";

const fake = (id: string): SuggestionSource => ({
  manifest: { id, displayName: id, version: "1", pollIntervalSec: 60, permissions: [], configSchema: {} },
  poll: async () => [],
  executeAction: async () => ({ ok: true }),
  validateConfig: () => ({ ok: true }),
});

describe("SourceRegistry", () => {
  it("registers and returns enabled sources in order", () => {
    const r = new SourceRegistry();
    r.register(fake("a"));
    r.register(fake("b"));
    const enabled = r.enabledSources(new Set(["b"]));
    expect(enabled.map((s) => s.manifest.id)).toEqual(["b"]);
  });

  it("rejects duplicate ids", () => {
    const r = new SourceRegistry();
    r.register(fake("a"));
    expect(() => r.register(fake("a"))).toThrow(/already registered/);
  });
});
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/agent/sourceRegistry.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add src/agent/sources/ tests/agent/sourceRegistry.test.ts
git commit -m "feat(agent): SuggestionSource interface, registry, and contract suite"
```

---

## Task 10: local-reminders source

**Files:**
- Create: `src/agent/sources/localReminders.ts`
- Test: `tests/agent/localReminders.test.ts`

- [ ] **Step 1: Write the failing test (includes the reusable contract)**

`tests/agent/localReminders.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/localReminders.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/agent/sources/localReminders.ts`**

```ts
import { makeSuggestion, type SourceContext, type Suggestion, type SuggestionAction } from "../types";
import type {
  ActionResult,
  ConfigValidation,
  SourceManifest,
  SuggestionSource,
} from "./suggestionSource";

export interface Reminder {
  id: string;
  text: string;
  /** epoch ms the reminder is due, or null for an undated "someday" note. */
  dueAt: number | null;
  createdAt: number;
  completed: boolean;
}

export interface ReminderRepo {
  list(): Reminder[];
  get(id: string): Reminder | undefined;
  complete(id: string): boolean;
}

export class InMemoryReminderRepo implements ReminderRepo {
  private items: Map<string, Reminder>;
  constructor(seed: Reminder[] = []) {
    this.items = new Map(seed.map((r) => [r.id, r]));
  }
  list(): Reminder[] {
    return [...this.items.values()];
  }
  get(id: string): Reminder | undefined {
    return this.items.get(id);
  }
  complete(id: string): boolean {
    const r = this.items.get(id);
    if (!r) return false;
    r.completed = true;
    return true;
  }
}

const MANIFEST: SourceManifest = {
  id: "local-reminders",
  displayName: "Reminders",
  version: "1.0.0",
  pollIntervalSec: 60,
  permissions: ["local-storage"],
  configSchema: { lookaheadSec: "number" },
};

export class LocalRemindersSource implements SuggestionSource {
  manifest = MANIFEST;
  constructor(private readonly repo: ReminderRepo) {}

  async poll(ctx: SourceContext): Promise<Suggestion[]> {
    return this.repo
      .list()
      .filter((r) => !r.completed && r.dueAt !== null && r.dueAt <= ctx.now)
      .map((r) =>
        makeSuggestion({
          id: r.id,
          sourceId: this.manifest.id,
          kind: "reminder",
          title: r.text,
          action: { type: "complete-reminder", payload: r.id },
          priority: 70,
          createdAt: r.createdAt,
        }),
      );
  }

  async executeAction(action: SuggestionAction): Promise<ActionResult> {
    if (action.type !== "complete-reminder" || !action.payload) {
      return { ok: false, message: "unsupported action" };
    }
    const ok = this.repo.complete(action.payload);
    return { ok, message: ok ? undefined : "reminder not found" };
  }

  validateConfig(cfg: Record<string, unknown>): ConfigValidation {
    if ("lookaheadSec" in cfg && typeof cfg.lookaheadSec !== "number") {
      return { ok: false, errors: ["lookaheadSec must be a number"] };
    }
    return { ok: true };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/localReminders.test.ts`
Expected: PASS (contract suite + 4 behavior tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/sources/localReminders.ts tests/agent/localReminders.test.ts
git commit -m "feat(agent): local-reminders source (v1 proving source)"
```

---

## Task 11: Foundation ports + fakes

**Files:**
- Create: `src/agent/foundation/ports.ts`
- Create: `src/agent/foundation/fakes.ts`
- Test: `tests/agent/fakes.test.ts`

- [ ] **Step 1: Write the ports**

`src/agent/foundation/ports.ts`:

```ts
import type { Millis } from "../types";
import type { InputState } from "../quietPolicy";

export interface Clock {
  now(): Millis;
}

/** Normalized, privacy-preserving events from the PRD's input observer. */
export type NormalizedEventType =
  | "key-press"
  | "mouse-click"
  | "pointer-move"
  | "idle"
  | "activity-resume";

export interface InputObserver {
  getState(): InputState;
  /** fires when the user returns from idle — the natural moment to speak. */
  onActivityResume(cb: () => void): void;
}

export type AnimationState =
  | "idle"
  | "typing"
  | "clicking"
  | "dragging"
  | "sleeping"
  | "waking"
  | "has-suggestion"
  | "speaking";

export interface BubbleAction {
  label: string;
  onInvoke(): void;
}

export interface Renderer {
  setAnimationState(state: AnimationState): void;
  showCue(): void;
  hideCue(): void;
  showBubble(text: string, action: BubbleAction): void;
  hideBubble(): void;
}

export interface TrayItem {
  id: string;
  label: string;
  onClick(): void;
}

export interface Tray {
  setAgentMenu(items: TrayItem[]): void;
}
```

- [ ] **Step 2: Write the fakes**

`src/agent/foundation/fakes.ts`:

```ts
import type { InputState } from "../quietPolicy";
import type { Millis } from "../types";
import type {
  AnimationState,
  BubbleAction,
  Clock,
  InputObserver,
  Renderer,
  Tray,
  TrayItem,
} from "./ports";

export class FakeClock implements Clock {
  constructor(public t: Millis = 0) {}
  now(): Millis {
    return this.t;
  }
  advance(ms: Millis): void {
    this.t += ms;
  }
}

export class FakeInputObserver implements InputObserver {
  private resumeCbs: Array<() => void> = [];
  constructor(public state: InputState = { idleMs: 1000, isTyping: false }) {}
  getState(): InputState {
    return this.state;
  }
  onActivityResume(cb: () => void): void {
    this.resumeCbs.push(cb);
  }
  emitResume(): void {
    for (const cb of this.resumeCbs) cb();
  }
}

export class FakeRenderer implements Renderer {
  states: AnimationState[] = [];
  cueShown = false;
  bubble: { text: string; action: BubbleAction } | null = null;
  setAnimationState(state: AnimationState): void {
    this.states.push(state);
  }
  showCue(): void {
    this.cueShown = true;
  }
  hideCue(): void {
    this.cueShown = false;
  }
  showBubble(text: string, action: BubbleAction): void {
    this.bubble = { text, action };
  }
  hideBubble(): void {
    this.bubble = null;
  }
}

export class FakeTray implements Tray {
  items: TrayItem[] = [];
  setAgentMenu(items: TrayItem[]): void {
    this.items = items;
  }
  click(id: string): void {
    this.items.find((i) => i.id === id)?.onClick();
  }
}
```

- [ ] **Step 3: Write a focused fake test**

`tests/agent/fakes.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { FakeClock, FakeInputObserver, FakeRenderer } from "../../src/agent/foundation/fakes";

describe("foundation fakes", () => {
  it("FakeClock advances", () => {
    const c = new FakeClock(100);
    c.advance(50);
    expect(c.now()).toBe(150);
  });

  it("FakeInputObserver delivers resume callbacks", () => {
    const io = new FakeInputObserver();
    let fired = 0;
    io.onActivityResume(() => (fired += 1));
    io.emitResume();
    expect(fired).toBe(1);
  });

  it("FakeRenderer records bubble text", () => {
    const r = new FakeRenderer();
    r.showBubble("hi", { label: "ok", onInvoke: () => {} });
    expect(r.bubble?.text).toBe("hi");
  });
});
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/fakes.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/foundation/ tests/agent/fakes.test.ts
git commit -m "feat(agent): foundation ports + in-memory fakes"
```

---

## Task 12: AgentSettings + budget mapping

**Files:**
- Create: `src/agent/settings.ts`
- Test: `tests/agent/settings.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/settings.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/settings.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/agent/settings.ts`**

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/settings.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/settings.ts tests/agent/settings.test.ts
git commit -m "feat(agent): AgentSettings + interruption->budget mapping"
```

---

## Task 13: SuggestionPresenter

**Files:**
- Create: `src/agent/presenter/suggestionPresenter.ts`
- Test: `tests/agent/suggestionPresenter.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/suggestionPresenter.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { FakeRenderer } from "../../src/agent/foundation/fakes";
import { SuggestionPresenter } from "../../src/agent/presenter/suggestionPresenter";
import { makeSuggestion } from "../../src/agent/types";

const sug = makeSuggestion({
  id: "1",
  sourceId: "local-reminders",
  kind: "reminder",
  title: "Pay rent",
  action: { type: "complete-reminder", payload: "r1" },
  priority: 70,
  createdAt: 0,
});
const handlers = { onAccept: () => {}, onDismiss: () => {}, onSnooze: () => {} };

describe("SuggestionPresenter", () => {
  it("gentle: shows a cue (no bubble) until the cue is clicked", () => {
    const r = new FakeRenderer();
    const p = new SuggestionPresenter(r, "gentle");
    p.present(sug, "Don't forget: Pay rent", handlers);
    expect(r.cueShown).toBe(true);
    expect(r.bubble).toBeNull();
    expect(r.states).toContain("has-suggestion");

    p.onCueClick();
    expect(r.bubble?.text).toBe("Don't forget: Pay rent");
    expect(r.states).toContain("speaking");
  });

  it("chatty: opens the bubble immediately", () => {
    const r = new FakeRenderer();
    const p = new SuggestionPresenter(r, "chatty");
    p.present(sug, "Psst — Pay rent?", handlers);
    expect(r.bubble?.text).toBe("Psst — Pay rent?");
  });

  it("invoking the bubble action triggers onAccept and hides the bubble", () => {
    const r = new FakeRenderer();
    let accepted = false;
    const p = new SuggestionPresenter(r, "chatty");
    p.present(sug, "x", { ...handlers, onAccept: () => (accepted = true) });
    r.bubble!.action.onInvoke();
    expect(accepted).toBe(true);
    expect(r.bubble).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/suggestionPresenter.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/agent/presenter/suggestionPresenter.ts`**

```ts
import type { Renderer } from "../foundation/ports";
import type { InterruptionLevel } from "../settings";
import type { Suggestion } from "../types";

export interface PresentHandlers {
  onAccept(): void;
  onDismiss(): void;
  onSnooze(): void;
}

interface Active {
  suggestion: Suggestion;
  line: string;
  handlers: PresentHandlers;
}

export class SuggestionPresenter {
  private active: Active | null = null;

  constructor(
    private readonly renderer: Renderer,
    private readonly level: InterruptionLevel,
  ) {}

  present(suggestion: Suggestion, line: string, handlers: PresentHandlers): void {
    this.active = { suggestion, line, handlers };
    if (this.level === "chatty") {
      this.openBubble();
    } else {
      this.renderer.setAnimationState("has-suggestion");
      this.renderer.showCue();
    }
  }

  /** called by the UI when the user clicks the cued pet. */
  onCueClick(): void {
    if (this.active) this.openBubble();
  }

  /** open the most recent suggestion's bubble (used by the tray "open" action). */
  open(): void {
    if (this.active) this.openBubble();
  }

  dismiss(): void {
    if (!this.active) return;
    this.active.handlers.onDismiss();
    this.close();
  }

  private openBubble(): void {
    const a = this.active!;
    this.renderer.hideCue();
    this.renderer.setAnimationState("speaking");
    this.renderer.showBubble(a.line, {
      label: "Open",
      onInvoke: () => {
        a.handlers.onAccept();
        this.close();
      },
    });
  }

  private close(): void {
    this.renderer.hideBubble();
    this.renderer.setAnimationState("idle");
    this.active = null;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/suggestionPresenter.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/agent/presenter/ tests/agent/suggestionPresenter.test.ts
git commit -m "feat(agent): SuggestionPresenter cue->bubble UI logic"
```

---

## Task 14: CompanionAgent loop (integration)

**Files:**
- Create: `src/agent/companionAgent.ts`
- Test: `tests/agent/companionAgent.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/companionAgent.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { AttentionBudget } from "../../src/agent/attentionBudget";
import { CompanionAgent } from "../../src/agent/companionAgent";
import { FakeClock, FakeRenderer } from "../../src/agent/foundation/fakes";
import { TemplatePhraser } from "../../src/agent/phraser/templatePhraser";
import { SuggestionPresenter } from "../../src/agent/presenter/suggestionPresenter";
import { QuietPolicy } from "../../src/agent/quietPolicy";
import { DEFAULT_AGENT_SETTINGS } from "../../src/agent/settings";
import { InMemoryPersistence } from "../../src/agent/store/persistence";
import { SuggestionStore } from "../../src/agent/store/suggestionStore";
import {
  InMemoryReminderRepo,
  LocalRemindersSource,
} from "../../src/agent/sources/localReminders";
import { SourceRegistry } from "../../src/agent/sources/sourceRegistry";

const NOON = Date.parse("2026-06-06T12:00:00Z");

function build(opts: { isTyping?: boolean; canSpend?: boolean } = {}) {
  const repo = new InMemoryReminderRepo([
    { id: "r1", text: "Pay rent", dueAt: NOON - 1000, createdAt: NOON - 1000, completed: false },
  ]);
  const registry = new SourceRegistry();
  registry.register(new LocalRemindersSource(repo));
  const renderer = new FakeRenderer();
  const store = new SuggestionStore(new InMemoryPersistence());
  const budget = new AttentionBudget({ dailyCap: opts.canSpend === false ? 0 : 3, cooldownMs: 0 });
  const quiet = new QuietPolicy({ maxIdleMsPresent: 5 * 60_000, dndRanges: [] });
  const presenter = new SuggestionPresenter(renderer, "gentle");
  const agent = new CompanionAgent({
    registry,
    settings: { ...DEFAULT_AGENT_SETTINGS, interruption: "gentle" },
    store,
    budget,
    quiet,
    phraser: new TemplatePhraser(),
    presenter,
    voice: { name: "Bongo" },
    clock: new FakeClock(NOON),
    inputState: () => ({ idleMs: 1000, isTyping: opts.isTyping ?? false }),
  });
  return { agent, renderer, repo, store };
}

describe("CompanionAgent.tick", () => {
  it("surfaces a due reminder as a cue when clear to speak", async () => {
    const { agent, renderer, store } = build();
    await agent.tick();
    expect(renderer.cueShown).toBe(true);
    expect(store.seenKeys().has("local-reminders:reminder:Pay rent")).toBe(true);
  });

  it("stays silent while the user is typing", async () => {
    const { agent, renderer } = build({ isTyping: true });
    await agent.tick();
    expect(renderer.cueShown).toBe(false);
  });

  it("stays silent when the attention budget is exhausted", async () => {
    const { agent, renderer } = build({ canSpend: false });
    await agent.tick();
    expect(renderer.cueShown).toBe(false);
  });

  it("does not re-surface an already-seen suggestion on the next tick", async () => {
    const { agent, renderer } = build();
    await agent.tick();
    renderer.hideCue();
    await agent.tick();
    expect(renderer.cueShown).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/companionAgent.test.ts`
Expected: FAIL — `CompanionAgent` module not found.

- [ ] **Step 3: Write `src/agent/companionAgent.ts`**

```ts
import type { AttentionBudget } from "./attentionBudget";
import type { Clock } from "./foundation/ports";
import type { Phraser, Voice } from "./phraser/phraser";
import { toPhraserInput } from "./phraser/phraser";
import type { SuggestionPresenter } from "./presenter/suggestionPresenter";
import type { InputState, QuietPolicy } from "./quietPolicy";
import { rankAndFilter } from "./ranking";
import type { AgentSettings } from "./settings";
import type { SourceRegistry } from "./sources/sourceRegistry";
import type { SuggestionStore } from "./store/suggestionStore";
import type { Suggestion } from "./types";

export interface CompanionAgentDeps {
  registry: SourceRegistry;
  settings: AgentSettings;
  store: SuggestionStore;
  budget: AttentionBudget;
  quiet: QuietPolicy;
  phraser: Phraser;
  presenter: SuggestionPresenter;
  voice: Voice;
  clock: Clock;
  inputState: () => InputState;
}

export class CompanionAgent {
  private phraseCache = new Map<string, string>();

  constructor(private readonly deps: CompanionAgentDeps) {}

  private enabledIds(): Set<string> {
    const ids = new Set<string>();
    for (const [id, s] of Object.entries(this.deps.settings.perSource)) {
      if (s.enabled) ids.add(id);
    }
    return ids;
  }

  private async collect(now: number): Promise<Suggestion[]> {
    const sources = this.deps.registry.enabledSources(this.enabledIds());
    const all: Suggestion[] = [];
    for (const src of sources) {
      const cfg = this.deps.settings.perSource[src.manifest.id]?.config ?? {};
      const out = await src.poll({ now, lastSeen: null, prefs: cfg });
      all.push(...out);
    }
    return all;
  }

  private async phraseFor(s: Suggestion): Promise<string> {
    const cached = this.phraseCache.get(s.dedupeKey);
    if (cached) return cached;
    const line = await this.deps.phraser.phrase(toPhraserInput(s), this.deps.voice);
    this.phraseCache.set(s.dedupeKey, line);
    return line;
  }

  async tick(): Promise<void> {
    const { settings, store, budget, quiet, presenter, clock } = this.deps;
    if (!settings.enabled) return;

    const now = clock.now();
    const candidates = await this.collect(now);
    for (const c of candidates) store.upsertPending(c);

    const ranked = rankAndFilter(candidates, {
      now,
      seenKeys: store.seenKeys(),
      learned: store.learnedSignal(),
    });
    const top = ranked[0];
    if (!top) return;

    // "only-when-asked" never surfaces proactively (dailyCap 0 also blocks below).
    if (settings.interruption === "only-when-asked") return;
    if (!quiet.ok(now, this.deps.inputState())) return;
    if (!budget.canSpend(now)) return;

    const line = await this.phraseFor(top);
    presenter.present(top, line, {
      onAccept: () => {
        const src = this.deps.registry.get(top.sourceId);
        void src?.executeAction(top.action);
        store.record({ dedupeKey: top.dedupeKey, sourceId: top.sourceId, kind: top.kind, outcome: "accepted", at: clock.now() });
      },
      onDismiss: () => {
        store.markDismissed(top);
        store.record({ dedupeKey: top.dedupeKey, sourceId: top.sourceId, kind: top.kind, outcome: "dismissed", at: clock.now() });
      },
      onSnooze: () => {
        store.markSnoozed(top);
        store.record({ dedupeKey: top.dedupeKey, sourceId: top.sourceId, kind: top.kind, outcome: "snoozed", at: clock.now() });
      },
    });
    store.markSeen(top);
    budget.spend(now);
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/companionAgent.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Run the whole suite + typecheck**

Run: `npm test && npm run typecheck`
Expected: all tests pass; `tsc --noEmit` reports no errors.

- [ ] **Step 6: Commit**

```bash
git add src/agent/companionAgent.ts tests/agent/companionAgent.test.ts
git commit -m "feat(agent): CompanionAgent loop wiring collect->gate->phrase->present"
```

---

## Task 15: Agent tray menu

**Files:**
- Create: `src/agent/tray/agentTrayMenu.ts`
- Test: `tests/agent/agentTrayMenu.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/agent/agentTrayMenu.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/agent/agentTrayMenu.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/agent/tray/agentTrayMenu.ts`**

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/agent/agentTrayMenu.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Run the full suite + typecheck a final time**

Run: `npm test && npm run typecheck`
Expected: all tests pass across every file; no type errors.

- [ ] **Step 6: Commit**

```bash
git add src/agent/tray/ tests/agent/agentTrayMenu.test.ts
git commit -m "feat(agent): Companion Agent tray submenu (snooze/mute/open/settings)"
```

---

## Done — what this delivers

A fully unit-tested Companion Agent v1: the loop, both anti-annoyance gates, dedupe/ranking with a learned signal, a local-model-first phraser with template fallback, the `local-reminders` source behind a pluggable MCP/agentskills-aligned `SuggestionSource` boundary, cue→bubble presentation logic, settings, and a tray submenu — all runnable with `npm test` and no native shell.

**Wiring left for the Tauri integration phase (out of scope here, depends on the unbuilt foundation):**
- Real implementations of the `Clock`, `InputObserver`, `Renderer`, and `Tray` ports against the PRD's input observer / animation state machine / renderer / tray.
- A real `ModelClient` over Ollama and a `PersistencePort` over the app's settings store.
- A real `ReminderRepo` + the reminder quick-add UX (see spec Open Questions).
- A tick scheduler driving `CompanionAgent.tick()` from the `activity-resume` event plus a slow timer.
- Manual overlay verification (cue rendering, bubble focus-stealing, click-through, auto-dismiss) added to the PRD's checklist.

## Spec coverage check

- Hybrid brain (rules pick / phraser writes) → Tasks 5, 7, 8, 14 ✓
- v1 `local-reminders` source only → Task 10 ✓
- Pluggable, MCP/agentskills-aligned boundary + registry → Task 9 ✓
- Attention Budget (caps/cooldown/snooze/mute) → Task 3 ✓
- Quiet Policy (typing/idle/DND) → Task 4 ✓
- Dedupe + ranking + learned signal → Tasks 5, 6 ✓
- Local-model-first phraser + guaranteed template fallback + safe-fields-only boundary → Tasks 7, 8 ✓
- Suggestion Store (versioned schema, invalid-data fallback, interaction log) → Task 6 ✓
- Default Gentle + configurable interruption spectrum → Tasks 12, 13, 14 ✓
- Ambient cue → bubble delivery via animation states → Task 13 ✓
- Tray submenu (snooze/mute/open/settings) → Task 15 ✓
- Foundation stubbed/mocked where unbuilt → Task 11 ✓
