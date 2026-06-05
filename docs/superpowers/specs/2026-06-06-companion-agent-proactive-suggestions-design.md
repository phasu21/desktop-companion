Status: approved-design

# Design: Companion Agent — Proactive Suggestions

## Problem Statement

The Floating Desktop Companion (see `.scratch/floating-desktop-companion/PRD.md`) renders a
playful pet that *reacts* to input. This feature makes the pet *initiate*: a "Companion Agent"
that occasionally surfaces a useful suggestion — play a Spotify playlist, watch a new upload from
a favorite YouTube channel, revisit a bookmarked article, or handle a pending reminder/task.

The hard product problem is **not** fetching content. It is doing this without becoming Clippy.
A proactive overlay that interrupts mid-typing, fires too often, or leaks private activity to a
cloud model would violate the PRD's core promises: low annoyance, minimal data collection, and
modest all-day resource use. The interesting engineering is therefore the *decision layer*
("should the pet speak right now, and about what?") and a *privacy boundary* around phrasing —
not the integrations themselves.

## Relationship to Prior Art (Hermes Agent)

This feature is deliberately Hermes-Agent-*shaped* (Nous Research): a local-first agent with a
proactivity loop, pluggable skills, and lightweight user modeling. We diverge on the two points
where Hermes is weakest for an ambient desktop pet:

1. **Decision layer.** Hermes "remembers and executes but doesn't opinionate on whether to act,
   ask, or wait." Our Attention Budget + Quiet Policy *are* that opinion — tasteful interruption
   is the product, not an afterthought.
2. **Ambient interface.** Hermes routes notifications to chat channels (Telegram/Discord/etc.).
   Our channel is the pet itself — proactivity you feel in peripheral vision, not another ping.

**Chosen relationship: inspired-by + plugin-compatible (not embedding Hermes).** We build our own
small loop but make the `SuggestionSource` boundary MCP- and `agentskills.io`-aligned, so Hermes
skills and the wider MCP ecosystem can plug in later *without* bundling Hermes' heavy runtime
(gateway, serverless hibernation, FTS5 recall, Honcho modeling) into an always-on overlay. Hermes
stays as option value reachable through the plugin boundary.

## Key Decisions

- **Hybrid brain.** Deterministic rules/triggers decide *when* and *which source*; a phraser
  writes the one-line message in the cat's voice. Logic stays cheap and unit-testable; personality
  is a thin, swappable layer on top.
- **v1 source = `local-reminders` only.** User-entered tasks / "remind me" notes plus idle-return
  nudges. Fully local, no OAuth, no external API. It exists to prove the whole loop end-to-end.
- **Build order: loop first, one source, extensibility first-class.** Spotify, YouTube, bookmarks,
  and social (X/Instagram) are *not* built in v1. The plugin interface + registry that they will
  use **is** built in v1.
- **Default interruption stance: Gentle & rare**, on a configurable spectrum
  (Only-when-asked → Gentle → Moderate → Chatty). Ambient cue first; full suggestion only on click
  at the gentle end. Quiet during typing/focus; hard daily cap.
- **Phraser: local-model-first.** On-device model (e.g. Ollama) when available; a deterministic
  `TemplatePhraser` is the guaranteed fallback so the feature works with no model installed. Claude
  API / richer-context phrasers are later, swappable implementations.
- **No new global-input surface.** The agent consumes the PRD's existing privacy-preserving
  normalized events (idle / activity-resume); it never reads keystrokes, screen, or text.

## Architecture

The Companion Agent is a subsystem layered on the planned foundation (input observer, animation
state machine, renderer, settings persistence, tray menu, hitbox manager). It adds no new input
listeners and reuses the renderer/hitbox for its UI.

### Domain Vocabulary (new terms)

- **Suggestion** — structured item a source wants to surface:
  `{ id, sourceId, kind, title, detail?, action, priority, dedupeKey, createdAt }`.
  Metadata only; the phraser turns it into words.
- **Suggestion Source** — a pluggable producer of Suggestions (v1: `local-reminders`).
- **Companion Agent (the loop)** — orchestrator: collect → dedupe → rank → gate → phrase → present.
- **Attention Budget** — pure module: daily caps, cooldowns, snoozes, per-source fairness.
- **Quiet Policy** — pure module: "is now an OK moment?" from idle/activity state + DND/focus.
- **Phraser** — turns a Suggestion into the cat's one-liner; the sole data→words boundary.
- **Suggestion Presenter** — UI: ambient cue → speech bubble + one action button.
- **Suggestion Store** — local, versioned persistence of pending/seen/snoozed/dismissed +
  interaction log.

### Modules and Boundaries

Each module has one purpose, a narrow interface, and is testable in isolation.

```
SourceRegistry
  - register(source), enabledSources()
  - the single entry point built-in sources AND a future MCP adapter use

SuggestionSource (interface; manifest = source.json, agentskills.io-aligned)
  manifest: { id, displayName, version, pollIntervalSec, permissions[], configSchema }
  poll(ctx) -> Suggestion[]            // pull model; ctx: { now, lastSeen, prefs }
  executeAction(action) -> result      // e.g. open spotify: URI / open URL / complete task
  validateConfig(cfg) -> ok | errors

CompanionAgent (the loop)
  tick(trigger)  // trigger = timer OR "activity-resume" event
    1. candidates = flatten(enabledSources.poll(ctx))
    2. fresh = dedupe(candidates, store)           // drop seen/snoozed/dismissed
    3. ranked = rank(fresh, interactionLog)        // priority · recency · fairness · learned prefs
    4. if !QuietPolicy.ok(now, inputState, settings): stash(ranked); return
    5. if !AttentionBudget.canSpend(now): stash(ranked); return
    6. top = ranked[0]; line = Phraser.phrase(top, voice)
    7. Presenter.cue(top, line)                    // ambient; opens bubble on click / auto if Chatty

AttentionBudget (pure)   canSpend(now), spend(now), snooze(...), state from Store
QuietPolicy (pure)       ok(now, inputState, settings)  // idle/DND/focus gating
Phraser (interface)      TemplatePhraser | LocalModelPhraser | [later] ApiPhraser
SuggestionPresenter      drives has-suggestion / speaking animation states + bubble UI
SuggestionStore          versioned schema; pending/seen/snoozed/dismissed + interaction log
```

### Data Flow (one tick)

```
timer OR "activity-resume" event
  -> CompanionAgent.tick()
  -> each enabled Source.poll(ctx) -> candidate Suggestions
  -> dedupe vs Suggestion Store
  -> rank (priority · recency · per-source fairness · learned accept/dismiss signal)
  -> QuietPolicy.ok()?        no  -> stash & return (silent)
  -> AttentionBudget.canSpend()? no -> stash & return (silent)
  -> Phraser.phrase(top)      -> cat's line (cached by dedupeKey)
  -> Presenter: ambient cue -> (click, or auto if Chatty) -> bubble + action button
  -> user: accept -> Source.executeAction | dismiss | snooze
  -> Suggestion Store + interaction log + AttentionBudget.spend()
```

Nudges are triggered by a low-frequency timer **and** by the input observer's `activity-resume`
event, so the natural moment to speak is when the user returns from idle — never mid-typing.

## Plugin / Extension Boundary

The extensibility goal ("easy to extend like extensions/plugins") is met by the
`SuggestionSource` interface + `SourceRegistry`, not by a bespoke plugin format:

- v1 registers exactly one built-in source (`local-reminders`) through the registry.
- The same registry is the entry point a future **MCP adapter** uses: an MCP server becomes a
  source by mapping its tools onto `poll` / `executeAction`; its declared capabilities map to
  manifest `permissions`.
- Manifests are aligned with the `agentskills.io` standard so Hermes-style skills can map cleanly.
- **Out of scope for v1:** runtime loading of untrusted third-party plugins, a sandbox, and a
  marketplace. v1 delivers only the interface, manifest shape, and registry — the seams.

## Phraser & Privacy Boundary

- The Phraser is the **only** component that converts data into words. It receives strictly the
  Suggestion's safe fields (`kind`, `title`, sanitized `detail`) — never keystrokes, screen
  contents, focused-app identity, or reconstructed text.
- `LocalModelPhraser` (on-device, e.g. Ollama) is the default *when a model is detected*; otherwise
  `TemplatePhraser` is used silently. With local-model-first, default phrasing never leaves the
  machine, preserving the PRD's "no keylogger / minimum necessary data" guarantee even with an LLM
  in the loop.
- Phrased output is cached per `dedupeKey` to avoid repeat inference.
- Cloud phrasers (`ApiPhraser`, richer-context variants) are later implementations behind the same
  interface and, if ever added, must be explicit opt-in.

## Delivery UX

- Two new animation states extend the planned state machine:
  - **`has-suggestion`** — ambient cue: the cat glances up + a small thought-bubble dot.
    No words, no sound.
  - **`speaking`** — a speech bubble showing the phrased line + exactly one action button
    (e.g. ▶ Open / ✓ Done / 💤 Snooze).
- Default ("Gentle & rare"): cue appears → user clicks the cat → bubble opens. The "Chatty" end of
  the slider auto-opens the bubble. The bubble auto-dismisses on a timer, never steals focus, and
  plays no sound by default.
- The bubble reuses the hitbox manager: clicking it captures pointer input while transparent areas
  remain click-through, consistent with the PRD's click-through rules.

## Persistence & Settings

- **Suggestion Store** — local, versioned schema (same discipline as the PRD's settings store):
  `pending`, `seen`, `snoozed`, `dismissed`, plus an **interaction log** (accepted/dismissed/
  snoozed per suggestion). The interaction log is the lightweight "grows with you" signal that
  feeds ranking — no heavy memory stack (no Honcho/FTS5) in v1.
- **Agent settings** (extend the existing settings schema): master on/off; interruption level
  (Only-when-asked → Gentle → Moderate → Chatty); DND hours; per-source enable + config; daily cap.
- **Tray menu** — a "Companion Agent" submenu: Snooze 1h, Mute today, Open suggestions, Settings.

## Testing Strategy

Mirrors the PRD's testable-core philosophy — all decision logic is pure and unit-tested without
launching the app:

- **Attention Budget** — daily caps, cooldowns, snooze expiry, per-source fairness.
- **Quiet Policy** — idle gating, DND-hours gating, focus/typing suppression, activity-resume OK.
- **Ranking & dedupe** — priority/recency/fairness ordering; seen/snoozed/dismissed exclusion;
  learned accept/dismiss signal influencing order.
- **TemplatePhraser** — deterministic output; safe-fields-only contract (asserts no forbidden
  fields reachable).
- **Source contract test** — a reusable suite every `SuggestionSource` must pass (manifest
  validity, `poll` shape, `executeAction` round-trip, `validateConfig`).
- **`local-reminders` source** — scheduling/“remind me” parsing, due detection, completion.
- **Suggestion Store** — defaults, save/load, invalid-data fallback, schema-version upgrade.
- **UI/overlay** — added to the PRD's manual verification checklist (cue rendering, bubble
  focus-stealing check, click-through around the bubble, auto-dismiss, snooze/mute from tray).

## Out of Scope (v1)

- Any source other than `local-reminders` (Spotify, YouTube, bookmarks, X/Instagram) — these are
  follow-on source specs against the v1 plugin boundary.
- Embedding the Hermes Agent runtime; the gateway / off-desktop notification handoff.
- Runtime loading of untrusted third-party plugins; a plugin sandbox or marketplace.
- Cloud phrasers as a default; richer-context phrasing that sees activity/app/screen.
- Heavy user-modeling (Honcho-style) or cross-session FTS5 recall.
- Autonomous multi-step task *execution* (the "pet as a doer"); v1 only *suggests* and hands off
  via `executeAction` (open a URL / app, complete a reminder).

## Open Questions (resolve during planning)

- Concrete `local-reminders` UX for entering a reminder (tray quick-add vs. bubble input vs. config
  file) — pick the smallest that proves the loop.
- Exact default numbers for the Attention Budget (daily cap, cooldown, snooze length) per
  interruption level.
- Whether `activity-resume` alone is a frequent-enough trigger or a slow timer is also needed.
