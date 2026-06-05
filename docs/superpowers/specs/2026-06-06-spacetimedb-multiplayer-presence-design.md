# SpacetimeDB Multiplayer Presence Design

## Purpose

Add private-room multiplayer presence to the floating companion app so invited users can see each other's AFK state, focused app, music/video activity, and emoji/emote reactions in real time.

This design targets a v1 that is useful with manual or mocked presence first, then adds macOS and Windows activity collectors behind the same normalized API.

## Current App Context

The app is currently a small Tauri 2 + Vite + TypeScript desktop companion.

- `floating-companion/src/main.ts` draws and animates the companion on a transparent canvas.
- `floating-companion/src-tauri/src/lib.rs` exposes basic Tauri commands for show, hide, and toggle behavior.
- There is no existing multiplayer, local presence model, settings storage, activity collection, or backend module.

## Product Behavior

V1 uses private rooms.

A user can create a room, receive a short room code, and share that code with another user. Joining the room makes each member visible only to other members of that room.

Each room member can share:

- AFK or active state.
- Focused app name and icon.
- Music title, artist, and link.
- Video title and link.
- Recent emoji or emote bursts.

Presence detection is hybrid. After the user joins a room, approved categories are auto-detected by default where macOS or Windows APIs allow it. The user can hide or manually override each category before or after presence is published. If detection fails or a permission is missing, the affected category is disabled or manual-only while the rest of the app keeps working.

## Architecture

The feature has three main layers.

### Activity Collectors

Activity collectors run on the Tauri/Rust side because focused app, media metadata, and permission checks depend on native OS APIs.

There will be separate implementations for macOS and Windows. Both expose the same app-facing shape so frontend code does not branch on platform for ordinary presence behavior.

Collectors may observe raw local details, but they must not publish those directly. In particular, raw focused window titles stay local and are never sent to SpacetimeDB.

### Presence Controller

The frontend owns the presence controller.

It merges native collector output with:

- privacy settings,
- manual overrides,
- current room state,
- connection state,
- throttling rules.

The controller produces a sanitized `SharedPresence` payload and sends it through SpacetimeDB reducers only when the user is in a room.

### SpacetimeDB Module

SpacetimeDB is the room authority.

Clients do not mutate tables directly. They call reducers such as:

- `create_room`
- `join_room`
- `leave_room`
- `update_presence`
- `send_emote`
- `heartbeat`

Clients subscribe only to the rows relevant to their current room. SpacetimeDB reducers validate room membership before accepting presence or emote writes.

This matches SpacetimeDB's reducer and subscription model: reducers are the mutation boundary, and subscriptions replicate matching rows to clients in real time.

## Data Model

SpacetimeDB stores shared room state only.

### `Room`

- `room_id`
- `room_code`
- `creator_identity`
- `created_at`

### `RoomMember`

- `room_id`
- `identity`
- `display_name`
- `avatar_color`
- `joined_at`
- `last_seen_at`
- `left_at`

### `Presence`

- `room_id`
- `identity`
- `is_afk`
- `focused_app_name`
- `focused_app_icon`
- `music_title`
- `music_artist`
- `music_link`
- `video_title`
- `video_link`
- `updated_at`

### `EmoteEvent`

- `event_id`
- `room_id`
- `sender_identity`
- `emote_id`
- `target_identity`
- `created_at`

Emote events are short-lived from the user's point of view. The server may retain a small recent window for reconnects, but the UI renders them as ephemeral animations and ignores old events.

## Local State

The local Tauri app stores private user-specific state:

- SpacetimeDB identity token.
- Current room code.
- Display name.
- Avatar color.
- Privacy toggles by category.
- Manual presence overrides.
- Platform permission status.

Local state must be enough to reconnect and restore the user's selected sharing policy without leaking unapproved activity.

## Sharing Rules

The focused-app category shares only app name and icon. It does not share focused document names, browser page titles, editor file names, or other window titles.

Music sharing can include title, artist, and link.

Video sharing can include title and link.

Each category can be hidden. A hidden category is represented as absent data, not an empty string that could be confused with a detection failure.

If icon extraction is unreliable on either platform, the app falls back to a generated app initial/color badge. Icon problems must not block presence publishing.

## Sync Flow

On launch, the app restores a saved SpacetimeDB identity token if present and connects to the configured database.

If the user has a saved room, the app attempts to rejoin it. If no room is saved, the app shows a compact create/join control.

After create or join succeeds:

1. The client subscribes to members, presence, and recent emotes for the room.
2. Native collectors emit local observations.
3. The presence controller applies privacy settings and manual overrides.
4. The controller sends sanitized presence updates through `update_presence`.
5. The controller sends `heartbeat` periodically while connected.

Presence updates are throttled to avoid noisy writes. A reasonable v1 target is every 2-5 seconds, with immediate sends for meaningful changes such as AFK state changes, room joins, manual overrides, or media item changes.

If the connection drops, local companion behavior continues. The UI marks remote presence as stale or reconnecting. When the connection returns, the app resumes subscriptions and sends a fresh presence update.

If a room member stops heartbeating, other clients mark them stale/offline after a timeout.

## Privacy And Permissions

The UI should make sharing explicit.

Settings include separate toggles for:

- share AFK/active state,
- share focused app name/icon,
- share music title/artist/link,
- share video title/link,
- allow manual overrides,
- send emotes.

The macOS focused-app collector must report unavailable until the app has the required Accessibility permission. Media metadata availability is source-dependent and is represented as collector capability status. Windows uses platform APIs for foreground app and available media/session metadata, with the same normalized capability reporting.

Permission failures are non-fatal. The affected collector reports unavailable status, and the app offers a settings or permission affordance.

Server-side reducers enforce room membership before accepting `update_presence`, `send_emote`, or `heartbeat`.

## UI Shape

The companion remains the primary surface.

V1 adds a compact multiplayer control surface for:

- create room,
- join room by code,
- leave room,
- view connection state,
- edit display name/color,
- adjust privacy toggles,
- set manual overrides,
- send emotes.

Remote members can be rendered as compact presence chips or small companion-adjacent indicators. Emotes animate near the relevant companion/member indicator and then disappear.

The UI should avoid making the floating companion feel like a full dashboard. Detailed settings can live in a small secondary panel or window.

## Error Handling

Expected failure cases:

- invalid room code,
- room no longer exists,
- duplicate or expired room join,
- SpacetimeDB connection unavailable,
- reducer rejected because the user is not a room member,
- permission missing for a collector,
- collector unavailable on the current platform,
- media metadata source unavailable,
- icon extraction failed.

Invalid room and permission failures should show actionable UI messages. Network and reducer failures should preserve local companion behavior and allow retry.

## Implementation Phases

### Phase 1: SpacetimeDB Room Presence Foundation

Create the SpacetimeDB module with rooms, membership, presence, emotes, reducers, and generated TypeScript bindings.

Add a frontend multiplayer client that can create, join, and leave rooms. Render fake or manual presence so the network layer can be tested before OS collectors exist.

### Phase 2: Local Presence Settings And Manual Overrides

Add local settings storage, display name/color, privacy toggles, manual status controls, throttled presence publishing, reconnect behavior, and stale member handling.

### Phase 3: macOS And Windows Collectors

Add native Tauri commands or events for activity detection.

Implement focused app name/icon first. Add music and video metadata after the normalized collector API is stable.

### Phase 4: Companion UI And Emotes

Render room members and their shared presence in a compact companion-friendly UI. Add incoming emote animations and outgoing emote controls.

## Testing Strategy

Reducer tests should cover:

- creating rooms,
- joining rooms,
- rejecting invalid room codes,
- rejecting presence updates from non-members,
- accepting presence updates from members,
- sending emotes from members,
- rejecting emotes from non-members,
- heartbeat and stale/offline behavior.

Frontend tests should cover:

- sanitizing collector output according to privacy toggles,
- never publishing focused window titles,
- manual overrides taking precedence over collector output,
- throttling presence updates,
- reconnect resubscription behavior,
- rendering stale/offline states.

Native collector tests should focus on normalization and permission-state behavior. Platform API integration can be covered with manual QA scripts because OS media and accessibility APIs are environment-dependent.

## Open Decisions For Implementation Planning

- Exact SpacetimeDB module location inside the repo.
- Whether frontend SpacetimeDB bindings are committed or generated during build.
- Exact local settings storage mechanism for Tauri.
- Exact UI location for room controls and privacy settings.
- Exact retention period for recent emote events.

These are implementation choices, not unresolved product requirements.

## Sources

- SpacetimeDB reducers documentation: https://spacetimedb.com/docs/functions/reducers/
- SpacetimeDB subscriptions documentation: https://spacetimedb.com/docs/clients/subscriptions/
- SpacetimeDB connection identity documentation: https://spacetimedb.com/docs/clients/connection/
