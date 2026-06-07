# SpacetimeDB 2.0 Reference

Companion to [SKILL.md](SKILL.md). All snippets are 2.0. Official docs: https://spacetimedb.com/docs/ · LLM index: https://spacetimedb.com/docs/llms.txt · Migration: https://spacetimedb.com/docs/upgrade/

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

const conn = DbConnection.builder()
  .withUri('ws://localhost:3000')
  .withDatabaseName('desktop-companion-presence')
  .withToken(localStorage.getItem('stdb_token') ?? undefined)
  .onConnect((ctx, identity, token) => {
    localStorage.setItem('stdb_token', token);
  })
  .onConnectError((ctx, err) => { /* ... */ })
  .onDisconnect((ctx, err) => { /* ... */ })
  .build();

// Subscriptions use the query builder, not raw SQL strings:
conn.subscriptionBuilder().subscribe([
  tables.room,
  tables.presence,
  tables.companionTransform,
]);

// Row callbacks (onUpdate needs a primary key):
conn.db.presence.onInsert((ctx, row) => { /* ... */ });
conn.db.presence.onUpdate((ctx, oldRow, newRow) => { /* ... */ });
conn.db.emoteEvent.onInsert((ctx, row) => { /* event-table broadcast */ });

// Read the client cache synchronously:
for (const m of conn.db.currentRoomMember.iter()) { /* ... */ }

// Call reducers (camelCased) + per-call status callback:
conn.reducers.updatePresence(roomId, patch);
conn.reducers.onUpdatePresence((ctx, ...args) => {
  // ctx.event.status.tag is 'Committed' | 'Failed' | 'OutOfEnergy'
});
```

Notes:
- Reducer/table accessors are camelCased from the Rust `accessor` (`companion_transform` → `companionTransform`).
- `ctx.event` discriminates cause: `.tag === 'Reducer'` for your own calls vs `'Transaction'` for others' (which carry no reducer detail in 2.0).
- The WebSocket protocol is **v2**; an old (1.0) SDK will not connect to a 2.0 module.

## Gotcha index

- `Invalid number of tables in subscription: 3` → an RLS filter or subscription touches 3 tables. Add a view table or re-scope (see RLS §1, §4, §5).
- Build error about `.update()` on a unique index → only the PK accessor updates; delete+insert to change a PK.
- TS client connects but receives no rows → missing/over-broad `#[client_visibility_filter]`, or subscribing before `onConnect` resolves.
- Stale generated types after a schema change → rerun `spacetime generate` and commit.
