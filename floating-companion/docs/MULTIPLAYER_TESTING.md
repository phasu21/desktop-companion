# Multiplayer presence testing

Phase 1 multiplayer: private SpacetimeDB rooms, shared manual presence, and emote events. The UI lives in the **Presence** window (`presence.html`), built with React + shadcn/ui + Tailwind v4, separate from the companion overlay.

## Prerequisites

- [SpacetimeDB CLI](https://spacetimedb.com/install) (`spacetime --version`)
- Node + pnpm (`cd floating-companion && pnpm install`)

## CLI test harness (`pnpm mp:test`)

Headless multiplayer smoke tests using persistent test personas (`host`, `guest`, `guest2`). State is saved under `.scratch/mp-test/personas/`.

**Prerequisites:** local SpacetimeDB running and module published (`pnpm spacetime:start` + `pnpm spacetime:publish:local`, or `pnpm dev:all`).

```bash
cd floating-companion
pnpm mp:test:help          # command reference
pnpm mp:test:demo          # full scripted flow
pnpm mp:test create --as host
pnpm mp:test join <CODE> --as guest
pnpm mp:test members --as host
pnpm mp:test presence --as host --app Cursor --music "Track One"
pnpm mp:test emote wave --as guest
pnpm mp:test kick --as host --target guest
pnpm mp:test leave --as guest
pnpm mp:test personas      # show saved persona tokens/rooms
```

`kick` requires the room creator (`host`) and resolves `--target` as a persona name (`guest`), display name, or identity hex.

## Automated tests

No server required:

```bash
cd floating-companion
pnpm test
```

Backend helper tests:

```bash
cargo test --manifest-path spacetimedb/Cargo.toml
```

| Test file | Covers |
|-----------|--------|
| `src/presence/sanitize.test.ts` | Privacy (no window titles), sharing toggles, manual overrides |
| `src/multiplayer/presenceController.test.ts` | Publish throttling, room gating |

## Local smoke test

### One command (recommended)

```bash
cd floating-companion
pnpm dev:all
```

Starts SpacetimeDB, publishes `desktop-companion-presence`, and launches Tauri dev. Expect:

1. Companion overlay (cat)
2. **Presence** panel window — status should reach `connected`
3. Tray menu can show/hide the presence panel

### Manual startup

**Terminal 1** — database:

```bash
cd floating-companion
pnpm spacetime:start
```

**Terminal 2** — publish module:

```bash
cd floating-companion
pnpm spacetime:publish:local
```

**Terminal 3** — app:

```bash
cd floating-companion
pnpm tauri dev
```

### Browser-only (no Tauri)

After SpacetimeDB is running and the module is published:

```bash
cd floating-companion
pnpm dev
```

Open `http://localhost:1420/presence.html`.

## Two-client end-to-end test

You need **two separate SpacetimeDB identities**. Each client stores a token in `localStorage` (`desktop-companion.spacetime-token.v1`). Two tabs in the same browser profile share one identity and will not behave as two users.

**Reliable setups:**

| Client A | Client B |
|----------|----------|
| Tauri (`pnpm dev:all`) | Browser at `http://localhost:1420/presence.html` |
| Chrome | Firefox, or Chrome Incognito (fresh session) |

To force a new identity in one client:

```js
localStorage.removeItem('desktop-companion.spacetime-token.v1');
// reload the page
```

### Checklist

**Host (client A)**

1. Open the Presence panel.
2. Set display name and avatar color.
3. Click **Create**.
4. Note the room code in the title (e.g. `Room ABC234`).

**Joiner (client B)**

1. Open a second client (see table above).
2. Set a different display name.
3. Enter the room code, click **Join**.

**Verify**

- Both clients list two active members.
- Editing presence on one client (AFK, focused app, music, video) updates the other client's member list.
- Emote buttons (`wave`, `thumbs-up`, `sparkle`) appear in the **Recent emotes** list on the other client.
- **Leave** on one client removes that member from the other's list.

## Environment

Defaults (see `src/presence-main.ts`):

| Variable | Default |
|----------|---------|
| `VITE_SPACETIME_URI` | `ws://localhost:3000` |
| `VITE_SPACETIME_DATABASE` | `desktop-companion-presence` |

Optional `.env` in `floating-companion/` to override.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Status `connecting` / `error` | Ensure SpacetimeDB is running on port 3000 |
| Publish fails | Run `pnpm spacetime:publish:local` after the server is up |
| Both clients look like one user | Use Tauri + browser, or separate browser profiles; clear the stored token |
| Presence panel missing | Tray → **Show Presence Panel** |

## Inspecting server state

```bash
spacetime sql desktop-companion-presence "SELECT * FROM room_member"
spacetime sql desktop-companion-presence "SELECT * FROM presence"
spacetime sql desktop-companion-presence "SELECT * FROM emote_event"
```

## Phase 1 done when

- Automated tests pass.
- Two clients join the same room by code and see each other's presence.
- Emotes sync between clients.
- Focused-app sharing publishes app name only (no window title).
