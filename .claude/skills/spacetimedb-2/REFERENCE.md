# SpacetimeDB 2.0 Reference

Companion to [SKILL.md](SKILL.md). This repo runs the 2.x line; generated bindings are from CLI **2.4.1** (see the header in `module_bindings/index.ts`). Official docs: https://spacetimedb.com/docs/ · LLM index: https://spacetimedb.com/docs/llms.txt · Migration: https://spacetimedb.com/docs/upgrade/

> The TS snippets below are verified against this repo's actual generated bindings, not just the docs. Where the public docs differ (e.g. `tables.user` / positional reducer args), trust this file.

## 1.0 → 2.0 breaking changes (Rust module)

| Concern | 1.0 (do not use) | 2.0 (use this) |
|---|---|---|
| Table attr | `#[table(name = my_table)]` | `#[table(accessor = my_table)]` (`name =` only overrides SQL name) |
| Index attr | `index(name = ...)` | `index(accessor = ...)` |
| Caller identity | `ctx.sender` (field) | `ctx.sender()` (method) — also on `ProcedureContext`, `ViewContext` |
| Row update | `.update()` on any unique index | only `pk_col().update(row)`; change PK = delete + insert |
| Suppress notif | `CallReducerFlags`, `set_reducer_flags` | removed — success notifications are already lightweight |
| Lite events | `light_mode` | removed — reducer args are no longer broadcast |
| Connection name | `with_module_name(...)` | `with_database_name(...)` |

`ctx.timestamp` and `ctx.random::<T>()` remain fields/methods on `ReducerContext` (this module uses both).

### Event tables (replacing global reducer callbacks)

To notify *other* clients of something, do not rely on reducer-arg broadcast. Insert into an event table:

```rust
#[spacetimedb::table(accessor = damage_event, public, event)]
pub struct DamageEvent { pub target: Identity, pub amount: u32 }

#[reducer]
fn deal_damage(ctx: &ReducerContext, target: Identity, amount: u32) {
    ctx.db.damage_event().insert(DamageEvent { target, amount });
}
```

This repo's `EmoteEvent` table is exactly this pattern (an append-only broadcast log, pruned to `MAX_EMOTES_PER_ROOM`). Clients react via the generated `on_insert` / `onInsert` callback for that table.

### Confirmed reads

2.0 defaults subscription updates to wait for durability confirmation. Opt out per-subscription only if you accept reading unconfirmed state: `.with_confirmed_reads(false)`.

## Row-Level Security (`#[client_visibility_filter]`)

RLS is **experimental/unstable** (hence `features = ["unstable"]`). Rules that bite, all enforced in `lib.rs`:

1. **≤ 2 tables per filter.** A 3-table scan fails at runtime with `Invalid number of tables in subscription: 3`.
2. **Bind the caller with `:sender`.**
3. **Self-join pattern** for "rows in my room": join the table to `room_member self_member WHERE self_member.identity = :sender AND self_member.is_active = true`. That already uses 2 tables — you cannot add a third.
4. **Per-viewer projections** that would need 3 tables: precompute a view table in a reducer and give it a single-table filter. See `CurrentRoomMember` + `rebuild_current_room_members` (keyed by `view_key = "{viewer_identity}:{member_id}"`, filtered by `viewer_identity = :sender`).
5. **Pick the cheaper scoping table.** `companion_transform`'s filter joins `current_room` (single-table RLS) instead of `room_member` (self-joining RLS) so the whole filter stays at 2 tables.

```rust
#[client_visibility_filter]
const PRESENCE_FILTER: Filter = Filter::Sql(
    "SELECT presence.*
     FROM room_member self_member
     JOIN presence ON presence.room_id = self_member.room_id
     WHERE self_member.identity = :sender AND self_member.is_active = true",
);
```

## CLI workflow

```bash
# from repo root; spacetime.json points module-path -> ./spacetimedb
spacetime build                                  # compile the Rust module to wasm
spacetime publish desktop-companion-presence     # deploy (local or maincloud)
spacetime generate --lang typescript \
  --out-dir floating-companion/src/module_bindings   # regenerate TS bindings (commit them)
spacetime logs desktop-companion-presence        # tail module logs
spacetime call desktop-companion-presence create_room '["Alice","#4f8cff"]'  # invoke a reducer
spacetime sql  desktop-companion-presence "SELECT * FROM room"               # ad-hoc query
```

Bindings are committed so the frontend builds without a live generate step. Regenerate and commit whenever a `public` table or reducer signature changes.

## TypeScript client (2.0)

The only file that may import `module_bindings` is `floating-companion/src/multiplayer/spacetimeClient.ts`.

```typescript
import { DbConnection, tables } from './module_bindings';

const builder = DbConnection.builder()
  .withUri('ws://localhost:3000')
  .withDatabaseName('desktop-companion-presence')
  .onConnect((ctx, identity, token) => {
    localStorage.setItem('stdb_token', token);   // ctx is the connection
    subscribe(ctx);
  })
  .onConnectError((ctx, err) => { /* stale-token? clear + rebuild */ })
  .onDisconnect((ctx, err) => { /* schedule reconnect */ });
const conn = token ? builder.withToken(token).build() : builder.build();

// Subscriptions use the query-builder table refs, not raw SQL strings.
// Build off the connection ctx; chain onApplied/onError before subscribe([...]):
function subscribe(ctx) {
  ctx.subscriptionBuilder()
    .onApplied(() => refreshFromCache(ctx))
    .onError((_ctx, err) => { /* may be a non-fatal index warning */ })
    .subscribe([tables.current_room, tables.current_room_member, tables.companion_transform]);

  // Row callbacks live on ctx.db.<snake_case_table>; onUpdate needs a PK:
  ctx.db.presence.onInsert((c, row) => { /* row.roomId, row.isAfk ... */ });
  ctx.db.presence.onUpdate((c, oldRow, newRow) => { /* ... */ });
  ctx.db.emote_event.onInsert((c, row) => { /* event-table broadcast */ });

  for (const m of ctx.db.current_room_member.iter()) { /* sync cache read */ }
}

// Reducers are camelCased and take a SINGLE OBJECT arg. u64 -> bigint.
conn.reducers.createRoom({ displayName, avatarColor });
conn.reducers.updatePresence({ roomId: BigInt(roomId), patch });
conn.reducers.updateCompanionTransform({ roomId: BigInt(roomId), posX, posY, scale });
conn.reducers.sendEmote({ roomId: BigInt(roomId), emoteId, targetIdentity });
```

Naming/typing rules confirmed against this repo's generated bindings:
- **Table accessors stay snake_case** — `tables.current_room`, `ctx.db.current_room_member`, `ctx.db.companion_transform`. (The public docs' `tables.user` examples are misleading; tables are NOT camelCased.)
- **Reducers are camelCased** from the Rust name (`update_presence` → `updatePresence`) and take **one object argument** keyed by camelCased params — not positional args.
- **Row columns are camelCased** (`room_id` → `roomId`, `is_active` → `isActive`, `pos_x` → `posX`). Timestamps arrive as `{ microsSinceUnixEpoch: bigint }`.
- `u64`/`u32` fields map to **`bigint`** at the boundary — wrap with `BigInt(...)` when calling reducers, `Number(...)` when reading into app types.
- `ctx.event` discriminates cause: `.tag === 'Reducer'` for your own calls vs `'Transaction'` for others' (which carry no reducer detail in 2.0).
- WebSocket protocol is **v2**; a 1.0 SDK will not connect to a 2.x module.

## Gotcha index

- `Invalid number of tables in subscription: 3` → an RLS filter or subscription touches 3 tables. Add a view table or re-scope (see RLS §1, §4, §5).
- Build error about `.update()` on a unique index → only the PK accessor updates; delete+insert to change a PK.
- TS client connects but receives no rows → missing/over-broad `#[client_visibility_filter]`, or subscribing before `onConnect` resolves.
- `conn.reducers.foo is not a function` / wrong args → reducers are camelCased and take a single object (`foo({ roomId: BigInt(id) })`), not positional.
- `conn.db.someTable is undefined` → tables are snake_case (`conn.db.current_room_member`), not camelCased.
- `Cannot mix BigInt and other types` → a `u64`/`u32` column came back as `bigint`; `Number(...)` it before arithmetic, `BigInt(...)` it before sending.
- Stale generated types after a schema change → rerun `spacetime generate` and commit.
