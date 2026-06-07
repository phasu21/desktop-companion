# Platform Verification Checklist

Manual checks for OS-level overlay behavior. Automated tests cannot fully validate these.

## Environment

| Field | Value |
|-------|-------|
| Platform | |
| OS version | |
| Display setup (monitors, DPI) | |
| Tester | |
| Date | |
| Build / commit | |

## Checklist

| # | Check | Pass | Notes |
|---|-------|------|-------|
| 1 | Window background is transparent; only pet is visible | | |
| 2 | No window frame / decorations | | |
| 3 | Window stays above normal apps | | |
| 4 | Hidden from dock/taskbar where supported | | |
| 5 | Clicks on transparent area pass through to app behind | | |
| 6 | Clicks on pet body are captured (drag works) | | |
| 7 | Hitbox edge does not flicker rapidly | | |
| 8 | Drag keeps capture from mousedown through mouseup | | |
| 9 | Position persists after quit and relaunch | | |
| 10 | Scale persists after relaunch (when changed) | | |
| 11 | Tray: Hide / Show works | | |
| 12 | Tray: Reset Counters works | | |
| 13 | Tray: Enable Interaction recovers from full click-through | | |
| 14 | Tray: Quit exits cleanly | | |
| 15 | Global typing triggers typing animation | | |
| 16 | Global mouse click triggers click animation | | |
| 17 | Idle → sleep → wake cycle works | | |
| 18 | Multi-monitor: drag across displays | | |
| 19 | High-DPI: hitbox aligns with visible pet | | |
| 20 | Accessibility permission prompt / degraded behavior documented | | |

## Result

- [ ] All critical checks passed on primary platform
- [ ] Known limitations recorded below

### Known limitations

-
