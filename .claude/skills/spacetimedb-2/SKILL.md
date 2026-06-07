---
name: spacetimedb-2
description: Write and review SpacetimeDB 2.0 Rust modules and TypeScript clients for the desktop-companion presence backend. Use when editing spacetimedb/src/lib.rs, adding tables/reducers/RLS filters, regenerating or consuming the generated TypeScript module_bindings, debugging subscriptions, or migrating any SpacetimeDB code from 1.0 patterns to 2.0.
---

# SpacetimeDB 2.0 (Rust module + TypeScript client)

This project is on **SpacetimeDB 2.0** (`spacetimedb = { version = "2", features = ["unstable"] }`). The authoritative backend is the Rust module in `spacetimedb/src/lib.rs`; the frontend consumes generated TypeScript bindings in `floating-companion/src/module_bindings/`, isolated behind `floating-companion/src/multiplayer/spacetimeClient.ts`.

For the full breaking-change list, RLS rules, and CLI commands, see **[REFERENCE.md](REFERENCE.md)**.

## Always use 2.0 syntax (never 1.0)

The single most common error is emitting 1.0 patterns. Hard rules:

- **`accessor =`, not `name =`** in `#[table(...)]` and `#[index(...)]`. Use `name =` only to override the SQL name.
- **`ctx.sender()` (method), not `ctx.sender` (field).** Same for `ctx.timestamp` (still a field) — match the existing module.
- **Updates only via the primary-key accessor:** `ctx.db.tbl().pk_col().update(row)`. To change a PK value, delete + insert. There is no `.update()` on unique non-PK indexes.
- **No `CallReducerFlags`, no `set_reducer_flags`, no `light_mode`** — all removed.
- **No global reducer callbacks** on the client. Broadcast to other clients with an **event table** (`#[table(..., event)]`); react to your own calls with the generated `onMyReducer`/`_then`-style callback. See REFERENCE.

## Subscription / RLS guardrails (already learned in this repo)

These are encoded in `lib.rs` — preserve them:

- A `#[client_visibility_filter]` `Filter::Sql` query may reference **at most 2 tables**. A 3-table scan is rejected at runtime: `Invalid number of tables in subscription: 3`.
- When a per-viewer projection would need a 3-table join, materialize a **view table** in a reducer (see `current_room_member` + `rebuild_current_room_members`) and give it a single-table RLS filter.
- Scope through a single-table-filtered table (e.g. `current_room`) instead of a self-joining one (`room_member`) to keep the filter at 2 tables — see the `companion_transform` filter comment.
- Filters bind the caller via `:sender`.

## Workflows

**Add a table/reducer:** edit `spacetimedb/src/lib.rs` → add a matching `#[client_visibility_filter]` if the table is `public` and per-room → `spacetime build` → `spacetime generate --lang typescript --out-dir floating-companion/src/module_bindings` → commit regenerated bindings → wire through `spacetimeClient.ts` only.

**Before claiming done:** `cargo test` in `spacetimedb/` (pure helpers have unit tests), `cargo check`, and the frontend Vitest suite. Generated bindings are committed, so the app must build without a live `spacetime generate`.

## TypeScript client naming (verified against generated bindings)

- **Tables stay snake_case:** `tables.current_room`, `ctx.db.current_room_member`. Not camelCased (docs mislead here).
- **Reducers are camelCased + take ONE object arg:** `conn.reducers.updatePresence({ roomId: BigInt(id), patch })` — never positional.
- **Row columns are camelCased; `u64`/`u32` → `bigint`.** Wrap with `BigInt(...)` outbound, `Number(...)` inbound.

See [REFERENCE.md](REFERENCE.md) for CLI syntax, the full TS client example (`DbConnection` builder, `subscriptionBuilder().onApplied().onError().subscribe([...])`, row callbacks), and the complete 1.0→2.0 diff.
