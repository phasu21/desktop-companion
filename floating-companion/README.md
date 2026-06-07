# Floating Desktop Companion

A lightweight Tauri desktop pet: transparent, borderless, always-on-top overlay with accurate hitbox click-through.

## Stack

- **Shell:** Tauri 2 (Rust)
- **UI:** Vanilla TypeScript + Canvas
- **Primary target:** macOS (Windows secondary; Linux best-effort)

## Architecture

| Module | Location | Responsibility |
|--------|----------|------------------|
| Window adapter | `src-tauri/src/window_adapter.rs` | Show/hide/position; isolates Tauri window APIs |
| Cursor poll | `src-tauri/src/cursor_poll.rs` | Global cursor → window-relative coords for click-through |
| Input observer | `src-tauri/src/input_observer.rs` | Privacy-preserving key/mouse activity (no typed text) |
| Settings | `src-tauri/src/settings.rs` | JSON persistence in app config dir |
| Hitbox manager | `src/hitbox/alphaMask.ts` | PNG alpha-mask hit testing for visible sprite pixels |
| Click-through | `src/click-through/controller.ts` | Toggles `setIgnoreCursorEvents` only on state change |
| Animation FSM | `src/animation/state.ts` | Deterministic pet states from normalized input |
| Renderer | `src/companion/renderer.ts` | PIXI animated sprite + per-frame hit mask sync |

## Development

```bash
cd floating-companion
pnpm install
pnpm tauri dev
```

## Tests

```bash
pnpm test          # hitbox unit tests
cargo test         # Rust tests (when added)
```

## Manual verification

See [docs/VERIFICATION.md](docs/VERIFICATION.md) for the OS-level checklist (transparency, click-through, drag, tray, permissions).

See [docs/MULTIPLAYER_TESTING.md](docs/MULTIPLAYER_TESTING.md) for multiplayer presence smoke tests, `pnpm mp:test` CLI commands, and two-client setup.

### Quick smoke test (macOS)

1. Run `pnpm tauri dev`.
2. Confirm a small cat appears over the desktop with transparent surround.
3. Open another app behind the companion; clicks outside the cat should pass through.
4. Drag the cat by clicking on its body; release and restart — position should persist.
5. Type or click globally; cat should react and counters increment (inspect `settings.json` in app config).
6. Use tray menu: Hide, Show, Reset Counters, Enable Interaction, Quit.

## Permissions (macOS)

Global input observation uses `device_query`. macOS may require **Accessibility** permission for the app (or Terminal during dev). If input reactions do not work, check System Settings → Privacy & Security → Accessibility.

## Platform assumptions

- Transparent window + `decorations: false` + `alwaysOnTop: true` + `skipTaskbar: true`
- Click-through uses dynamic `setIgnoreCursorEvents` toggling with per-frame PNG alpha masks
- Transparent sprite pixels pass through; visible sprite pixels capture for click/drag
