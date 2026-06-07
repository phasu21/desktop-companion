use spacetimedb::{
    client_visibility_filter, reducer, table, Filter, Identity, ReducerContext, SpacetimeType,
    Table, Timestamp,
};

const ROOM_CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH: usize = 6;
const MAX_DISPLAY_NAME_LEN: usize = 32;
const MAX_AVATAR_COLOR_LEN: usize = 16;
const MAX_AVATAR_ID_LEN: usize = 32;
const DEFAULT_AVATAR_ID: &str = "knight";
const MAX_APP_NAME_LEN: usize = 80;
const MAX_ICON_LEN: usize = 8192;
const MAX_MEDIA_TITLE_LEN: usize = 160;
const MAX_ARTIST_LEN: usize = 120;
const MAX_LINK_LEN: usize = 512;
const MAX_EMOTE_ID_LEN: usize = 40;
const MAX_EMOTES_PER_ROOM: usize = 50;
const MIN_COMPANION_SCALE: f32 = 0.1;
const MAX_COMPANION_SCALE: f32 = 5.0;
const DEFAULT_COMPANION_SCALE: f32 = 1.0;
// Irrational steps used only to scatter default spawn slots so freshly joined
// companions don't stack on the same point. Positions are otherwise free-form
// (any point in the stage) and fully user-editable.
const COMPANION_SPAWN_STEP_X: f32 = 0.618_034;
const COMPANION_SPAWN_STEP_Y: f32 = 0.754_877_7;

#[table(accessor = room, public)]
pub struct Room {
    #[primary_key]
    #[auto_inc]
    room_id: u64,
    #[unique]
    room_code: String,
    #[index(btree)]
    creator_identity: Identity,
    created_at: Timestamp,
}

#[table(
    accessor = room_member,
    public,
    index(accessor = active_by_identity, btree(columns = [identity, is_active])),
    index(accessor = active_room_by_identity, btree(columns = [identity, is_active, room_id]))
)]
pub struct RoomMember {
    #[primary_key]
    #[auto_inc]
    member_id: u64,
    #[index(btree)]
    room_id: u64,
    #[index(btree)]
    identity: Identity,
    display_name: String,
    avatar_color: String,
    is_active: bool,
    joined_at: Timestamp,
    last_seen_at: Timestamp,
    left_at: Option<Timestamp>,
    #[default(None::<String>)]
    avatar_id: Option<String>,
}

#[table(accessor = current_room, public)]
pub struct CurrentRoom {
    #[primary_key]
    identity: Identity,
    #[index(btree)]
    room_id: u64,
    room_code: String,
    updated_at: Timestamp,
}

#[table(accessor = current_room_member, public)]
pub struct CurrentRoomMember {
    #[primary_key]
    view_key: String,
    #[index(btree)]
    viewer_identity: Identity,
    #[index(btree)]
    room_id: u64,
    member_id: u64,
    identity: Identity,
    display_name: String,
    avatar_color: String,
    is_active: bool,
    last_seen_at: Timestamp,
    left_at: Option<Timestamp>,
    #[default(None::<String>)]
    avatar_id: Option<String>,
}

#[table(accessor = presence, public)]
pub struct Presence {
    #[primary_key]
    #[auto_inc]
    presence_id: u64,
    #[index(btree)]
    room_id: u64,
    #[index(btree)]
    identity: Identity,
    is_afk: Option<bool>,
    focused_app_name: Option<String>,
    focused_app_icon: Option<String>,
    music_title: Option<String>,
    music_artist: Option<String>,
    music_link: Option<String>,
    video_title: Option<String>,
    video_link: Option<String>,
    updated_at: Timestamp,
}

#[table(accessor = emote_event, public)]
pub struct EmoteEvent {
    #[primary_key]
    #[auto_inc]
    event_id: u64,
    #[index(btree)]
    room_id: u64,
    #[index(btree)]
    sender_identity: Identity,
    emote_id: String,
    target_identity: Option<Identity>,
    created_at: Timestamp,
}

/// Per-member companion transform shared across the room. Position is in
/// normalized stage coordinates (`0..1`, origin top-left) so every client maps
/// the same layout onto its own screen; `scale` is a size multiplier.
#[table(accessor = companion_transform, public)]
pub struct CompanionTransform {
    #[primary_key]
    #[auto_inc]
    transform_id: u64,
    #[index(btree)]
    room_id: u64,
    #[index(btree)]
    identity: Identity,
    pos_x: f32,
    pos_y: f32,
    scale: f32,
    updated_at: Timestamp,
}

#[derive(SpacetimeType, Clone)]
pub struct PresencePatch {
    is_afk: Option<bool>,
    focused_app_name: Option<String>,
    focused_app_icon: Option<String>,
    music_title: Option<String>,
    music_artist: Option<String>,
    music_link: Option<String>,
    video_title: Option<String>,
    video_link: Option<String>,
}

#[client_visibility_filter]
const ROOM_FILTER: Filter = Filter::Sql(
    "SELECT room.*
     FROM room_member self_member
     JOIN room ON room.room_id = self_member.room_id
     WHERE self_member.identity = :sender AND self_member.is_active = true",
);

#[client_visibility_filter]
const ROOM_MEMBER_FILTER: Filter = Filter::Sql(
    "SELECT visible_member.*
     FROM room_member self_member
     JOIN room_member visible_member ON visible_member.room_id = self_member.room_id
     WHERE self_member.identity = :sender AND self_member.is_active = true",
);

#[client_visibility_filter]
const CURRENT_ROOM_FILTER: Filter = Filter::Sql(
    "SELECT current_room.*
     FROM current_room
     WHERE current_room.identity = :sender",
);

#[client_visibility_filter]
const CURRENT_ROOM_MEMBER_FILTER: Filter = Filter::Sql(
    "SELECT current_room_member.*
     FROM current_room_member
     WHERE current_room_member.viewer_identity = :sender",
);

#[client_visibility_filter]
const PRESENCE_FILTER: Filter = Filter::Sql(
    "SELECT presence.*
     FROM room_member self_member
     JOIN presence ON presence.room_id = self_member.room_id
     WHERE self_member.identity = :sender AND self_member.is_active = true",
);

#[client_visibility_filter]
const EMOTE_EVENT_FILTER: Filter = Filter::Sql(
    "SELECT emote_event.*
     FROM room_member self_member
     JOIN emote_event ON emote_event.room_id = self_member.room_id
     WHERE self_member.identity = :sender AND self_member.is_active = true",
);

// Scope transforms through `current_room` (whose own RLS is single-table) rather
// than `room_member` (whose RLS self-joins). Joining a table whose filter adds
// another join would expand this subscription to 3 table scans, which
// SpacetimeDB rejects ("Invalid number of tables in subscription: 3").
#[client_visibility_filter]
const COMPANION_TRANSFORM_FILTER: Filter = Filter::Sql(
    "SELECT companion_transform.*
     FROM current_room self_room
     JOIN companion_transform ON companion_transform.room_id = self_room.room_id
     WHERE self_room.identity = :sender",
);

fn room_code_from_seed(mut seed: u64) -> String {
    let mut code = String::with_capacity(ROOM_CODE_LENGTH);
    for _ in 0..ROOM_CODE_LENGTH {
        let index = (seed % ROOM_CODE_ALPHABET.len() as u64) as usize;
        code.push(ROOM_CODE_ALPHABET[index] as char);
        seed /= ROOM_CODE_ALPHABET.len() as u64;
    }
    code
}

fn normalize_room_code(room_code: String) -> String {
    room_code
        .chars()
        .filter(|character| !character.is_whitespace() && *character != '-')
        .flat_map(char::to_uppercase)
        .collect()
}

fn is_valid_room_code(room_code: &str) -> bool {
    room_code.len() == ROOM_CODE_LENGTH
        && room_code
            .bytes()
            .all(|byte| ROOM_CODE_ALPHABET.contains(&byte))
}

fn trim_limited(value: String, max_len: usize) -> String {
    value.trim().chars().take(max_len).collect()
}

fn trim_optional_limited(value: Option<String>, max_len: usize) -> Option<String> {
    let trimmed = value?.trim().chars().take(max_len).collect::<String>();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

fn normalize_display_name(display_name: String, identity: Identity) -> String {
    let trimmed = trim_limited(display_name, MAX_DISPLAY_NAME_LEN);
    if trimmed.is_empty() {
        let identity_text = identity.to_string();
        format!("User {}", &identity_text[..8])
    } else {
        trimmed
    }
}

fn normalize_avatar_color(avatar_color: String) -> String {
    let trimmed = trim_limited(avatar_color, MAX_AVATAR_COLOR_LEN);
    if trimmed.starts_with('#') && (trimmed.len() == 4 || trimmed.len() == 7) {
        trimmed
    } else {
        "#4f8cff".to_string()
    }
}

fn normalize_avatar_id(avatar_id: String) -> String {
    let trimmed = trim_limited(avatar_id, MAX_AVATAR_ID_LEN);
    match trimmed.as_str() {
        "knight" | "barbarian" | "mage" | "ranger" | "rogue" | "rogue_hooded" => trimmed,
        _ => DEFAULT_AVATAR_ID.to_string(),
    }
}

fn active_member(ctx: &ReducerContext, room_id: u64, identity: Identity) -> Option<RoomMember> {
    ctx.db
        .room_member()
        .room_id()
        .filter(room_id)
        .find(|member| member.identity == identity && member.is_active)
}

fn any_member(ctx: &ReducerContext, room_id: u64, identity: Identity) -> Option<RoomMember> {
    ctx.db
        .room_member()
        .room_id()
        .filter(room_id)
        .find(|member| member.identity == identity)
}

fn require_active_member(ctx: &ReducerContext, room_id: u64) -> Result<RoomMember, String> {
    active_member(ctx, room_id, ctx.sender()).ok_or_else(|| "You are not an active member of this room".to_string())
}

fn allocate_room_code(ctx: &ReducerContext) -> Result<String, String> {
    for _ in 0..16 {
        let code = room_code_from_seed(ctx.random::<u64>());
        if ctx.db.room().room_code().find(code.clone()).is_none() {
            return Ok(code);
        }
    }

    Err("Could not allocate a room code".to_string())
}

fn upsert_member(
    ctx: &ReducerContext,
    room_id: u64,
    identity: Identity,
    display_name: String,
    avatar_color: String,
    avatar_id: String,
) {
    let display_name = normalize_display_name(display_name, identity);
    let avatar_color = normalize_avatar_color(avatar_color);
    let avatar_id = normalize_avatar_id(avatar_id);

    if let Some(mut member) = any_member(ctx, room_id, identity) {
        member.display_name = display_name;
        member.avatar_color = avatar_color;
        member.avatar_id = Some(avatar_id);
        member.is_active = true;
        member.last_seen_at = ctx.timestamp;
        member.left_at = None;
        ctx.db.room_member().member_id().update(member);
        return;
    }

    ctx.db.room_member().insert(RoomMember {
        member_id: 0,
        room_id,
        identity,
        display_name,
        avatar_color,
        avatar_id: Some(avatar_id),
        is_active: true,
        joined_at: ctx.timestamp,
        last_seen_at: ctx.timestamp,
        left_at: None,
    });
}

fn set_current_room(ctx: &ReducerContext, identity: Identity, room: &Room) {
    let current_room = CurrentRoom {
        identity,
        room_id: room.room_id,
        room_code: room.room_code.clone(),
        updated_at: ctx.timestamp,
    };

    if ctx.db.current_room().identity().find(identity).is_some() {
        ctx.db.current_room().identity().update(current_room);
    } else {
        ctx.db.current_room().insert(current_room);
    }
}

fn clear_current_room(ctx: &ReducerContext, identity: Identity, room_id: u64) {
    if let Some(current_room) = ctx.db.current_room().identity().find(identity) {
        if current_room.room_id == room_id {
            ctx.db.current_room().identity().delete(identity);
        }
    }
}

fn current_member_view_key(viewer_identity: Identity, member_id: u64) -> String {
    format!("{}:{}", viewer_identity, member_id)
}

fn rebuild_current_room_members(ctx: &ReducerContext, room_id: u64) {
    let existing = ctx
        .db
        .current_room_member()
        .room_id()
        .filter(room_id)
        .collect::<Vec<_>>();
    for row in existing {
        ctx.db
            .current_room_member()
            .view_key()
            .delete(row.view_key);
    }

    let viewers = ctx
        .db
        .current_room()
        .room_id()
        .filter(room_id)
        .collect::<Vec<_>>();
    let members = ctx
        .db
        .room_member()
        .room_id()
        .filter(room_id)
        .filter(|member| member.is_active)
        .collect::<Vec<_>>();

    for viewer in viewers {
        for member in &members {
            ctx.db.current_room_member().insert(CurrentRoomMember {
                view_key: current_member_view_key(viewer.identity, member.member_id),
                viewer_identity: viewer.identity,
                room_id,
                member_id: member.member_id,
                identity: member.identity,
                display_name: member.display_name.clone(),
                avatar_color: member.avatar_color.clone(),
                avatar_id: member.avatar_id.clone(),
                is_active: member.is_active,
                last_seen_at: member.last_seen_at,
                left_at: member.left_at,
            });
        }
    }
}

fn sanitize_patch(patch: PresencePatch) -> PresencePatch {
    PresencePatch {
        is_afk: patch.is_afk,
        focused_app_name: trim_optional_limited(patch.focused_app_name, MAX_APP_NAME_LEN),
        focused_app_icon: trim_optional_limited(patch.focused_app_icon, MAX_ICON_LEN),
        music_title: trim_optional_limited(patch.music_title, MAX_MEDIA_TITLE_LEN),
        music_artist: trim_optional_limited(patch.music_artist, MAX_ARTIST_LEN),
        music_link: trim_optional_limited(patch.music_link, MAX_LINK_LEN),
        video_title: trim_optional_limited(patch.video_title, MAX_MEDIA_TITLE_LEN),
        video_link: trim_optional_limited(patch.video_link, MAX_LINK_LEN),
    }
}

fn prune_emotes(ctx: &ReducerContext, room_id: u64) {
    let mut events = ctx
        .db
        .emote_event()
        .room_id()
        .filter(room_id)
        .collect::<Vec<_>>();
    events.sort_by_key(|event| event.event_id);

    let overflow = events.len().saturating_sub(MAX_EMOTES_PER_ROOM);
    for event in events.into_iter().take(overflow) {
        ctx.db.emote_event().event_id().delete(event.event_id);
    }
}

fn clamp_unit(value: f32) -> f32 {
    if value.is_nan() {
        0.5
    } else {
        value.clamp(0.0, 1.0)
    }
}

fn clamp_companion_scale(value: f32) -> f32 {
    if value.is_nan() {
        DEFAULT_COMPANION_SCALE
    } else {
        value.clamp(MIN_COMPANION_SCALE, MAX_COMPANION_SCALE)
    }
}

/// Give a freshly joined member a scattered default spawn point so companions
/// don't all stack on the same spot. The scatter is deterministic but not a
/// grid — positions are free-form and users can drag a companion anywhere.
/// Existing transforms are left untouched.
fn ensure_companion_transform(ctx: &ReducerContext, room_id: u64, identity: Identity) {
    let existing = ctx
        .db
        .companion_transform()
        .room_id()
        .filter(room_id)
        .collect::<Vec<_>>();

    if existing.iter().any(|transform| transform.identity == identity) {
        return;
    }

    let slot = existing.len() as f32;
    // Low-discrepancy scatter within stage margins so spawns spread out.
    let frac_x = (0.5 + slot * COMPANION_SPAWN_STEP_X).fract();
    let frac_y = (0.5 + slot * COMPANION_SPAWN_STEP_Y).fract();
    let pos_x = 0.12 + frac_x * 0.76;
    let pos_y = 0.15 + frac_y * 0.6;

    ctx.db.companion_transform().insert(CompanionTransform {
        transform_id: 0,
        room_id,
        identity,
        pos_x,
        pos_y,
        scale: DEFAULT_COMPANION_SCALE,
        updated_at: ctx.timestamp,
    });
}

#[reducer]
pub fn create_room(
    ctx: &ReducerContext,
    display_name: String,
    avatar_color: String,
    avatar_id: String,
) -> Result<(), String> {
    let room_code = allocate_room_code(ctx)?;
    let room = ctx.db.room().insert(Room {
        room_id: 0,
        room_code,
        creator_identity: ctx.sender(),
        created_at: ctx.timestamp,
    });

    upsert_member(ctx, room.room_id, ctx.sender(), display_name, avatar_color, avatar_id);
    set_current_room(ctx, ctx.sender(), &room);
    ensure_companion_transform(ctx, room.room_id, ctx.sender());
    rebuild_current_room_members(ctx, room.room_id);
    Ok(())
}

#[reducer]
pub fn join_room(
    ctx: &ReducerContext,
    room_code: String,
    display_name: String,
    avatar_color: String,
    avatar_id: String,
) -> Result<(), String> {
    let normalized_code = normalize_room_code(room_code);
    if !is_valid_room_code(&normalized_code) {
        return Err("Invalid room code".to_string());
    }

    let room = ctx
        .db
        .room()
        .room_code()
        .find(normalized_code)
        .ok_or_else(|| "Room not found".to_string())?;

    upsert_member(ctx, room.room_id, ctx.sender(), display_name, avatar_color, avatar_id);
    set_current_room(ctx, ctx.sender(), &room);
    ensure_companion_transform(ctx, room.room_id, ctx.sender());
    rebuild_current_room_members(ctx, room.room_id);
    Ok(())
}

#[reducer]
pub fn update_member_profile(
    ctx: &ReducerContext,
    room_id: u64,
    display_name: String,
    avatar_color: String,
    avatar_id: String,
) -> Result<(), String> {
    let member = require_active_member(ctx, room_id)?;
    upsert_member(ctx, room_id, member.identity, display_name, avatar_color, avatar_id);
    rebuild_current_room_members(ctx, room_id);
    Ok(())
}

#[reducer]
pub fn leave_room(ctx: &ReducerContext, room_id: u64) -> Result<(), String> {
    let mut member = require_active_member(ctx, room_id)?;
    member.is_active = false;
    member.left_at = Some(ctx.timestamp);
    member.last_seen_at = ctx.timestamp;
    ctx.db.room_member().member_id().update(member);
    clear_current_room(ctx, ctx.sender(), room_id);
    rebuild_current_room_members(ctx, room_id);
    Ok(())
}

#[reducer]
pub fn kick_member(
    ctx: &ReducerContext,
    room_id: u64,
    target_identity: Identity,
) -> Result<(), String> {
    let room = ctx
        .db
        .room()
        .room_id()
        .find(room_id)
        .ok_or_else(|| "Room not found".to_string())?;

    if room.creator_identity != ctx.sender() {
        return Err("Only the room creator can kick members".to_string());
    }

    if target_identity == ctx.sender() {
        return Err("Cannot kick yourself; use leave_room".to_string());
    }

    let mut member = active_member(ctx, room_id, target_identity)
        .ok_or_else(|| "Target member is not in this room".to_string())?;
    member.is_active = false;
    member.left_at = Some(ctx.timestamp);
    member.last_seen_at = ctx.timestamp;
    ctx.db.room_member().member_id().update(member);
    clear_current_room(ctx, target_identity, room_id);
    rebuild_current_room_members(ctx, room_id);
    Ok(())
}

#[reducer]
pub fn heartbeat(ctx: &ReducerContext, room_id: u64) -> Result<(), String> {
    let mut member = require_active_member(ctx, room_id)?;
    member.last_seen_at = ctx.timestamp;
    ctx.db.room_member().member_id().update(member);
    rebuild_current_room_members(ctx, room_id);
    Ok(())
}

#[reducer]
pub fn update_presence(
    ctx: &ReducerContext,
    room_id: u64,
    patch: PresencePatch,
) -> Result<(), String> {
    require_active_member(ctx, room_id)?;
    let patch = sanitize_patch(patch);

    let existing = ctx
        .db
        .presence()
        .room_id()
        .filter(room_id)
        .find(|presence| presence.identity == ctx.sender());

    if let Some(mut presence) = existing {
        presence.is_afk = patch.is_afk;
        presence.focused_app_name = patch.focused_app_name;
        presence.focused_app_icon = patch.focused_app_icon;
        presence.music_title = patch.music_title;
        presence.music_artist = patch.music_artist;
        presence.music_link = patch.music_link;
        presence.video_title = patch.video_title;
        presence.video_link = patch.video_link;
        presence.updated_at = ctx.timestamp;
        ctx.db.presence().presence_id().update(presence);
        return Ok(());
    }

    ctx.db.presence().insert(Presence {
        presence_id: 0,
        room_id,
        identity: ctx.sender(),
        is_afk: patch.is_afk,
        focused_app_name: patch.focused_app_name,
        focused_app_icon: patch.focused_app_icon,
        music_title: patch.music_title,
        music_artist: patch.music_artist,
        music_link: patch.music_link,
        video_title: patch.video_title,
        video_link: patch.video_link,
        updated_at: ctx.timestamp,
    });

    Ok(())
}

#[reducer]
pub fn update_companion_transform(
    ctx: &ReducerContext,
    room_id: u64,
    pos_x: f32,
    pos_y: f32,
    scale: f32,
) -> Result<(), String> {
    require_active_member(ctx, room_id)?;

    let pos_x = clamp_unit(pos_x);
    let pos_y = clamp_unit(pos_y);
    let scale = clamp_companion_scale(scale);

    let existing = ctx
        .db
        .companion_transform()
        .room_id()
        .filter(room_id)
        .find(|transform| transform.identity == ctx.sender());

    if let Some(mut transform) = existing {
        transform.pos_x = pos_x;
        transform.pos_y = pos_y;
        transform.scale = scale;
        transform.updated_at = ctx.timestamp;
        ctx.db.companion_transform().transform_id().update(transform);
        return Ok(());
    }

    ctx.db.companion_transform().insert(CompanionTransform {
        transform_id: 0,
        room_id,
        identity: ctx.sender(),
        pos_x,
        pos_y,
        scale,
        updated_at: ctx.timestamp,
    });

    Ok(())
}

#[reducer]
pub fn send_emote(
    ctx: &ReducerContext,
    room_id: u64,
    emote_id: String,
    target_identity: Option<Identity>,
) -> Result<(), String> {
    require_active_member(ctx, room_id)?;

    let emote_id = trim_limited(emote_id, MAX_EMOTE_ID_LEN);
    if emote_id.is_empty() {
        return Err("Emote id is required".to_string());
    }

    if let Some(target) = target_identity {
        if active_member(ctx, room_id, target).is_none() {
            return Err("Target member is not in this room".to_string());
        }
    }

    ctx.db.emote_event().insert(EmoteEvent {
        event_id: 0,
        room_id,
        sender_identity: ctx.sender(),
        emote_id,
        target_identity,
        created_at: ctx.timestamp,
    });
    prune_emotes(ctx, room_id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn room_code_from_seed_uses_safe_characters() {
        let code = room_code_from_seed(123_456_789);

        assert_eq!(code.len(), ROOM_CODE_LENGTH);
        assert!(is_valid_room_code(&code));
    }

    #[test]
    fn normalize_room_code_removes_spaces_and_dashes() {
        assert_eq!(normalize_room_code(" ab-c 23 ".to_string()), "ABC23");
    }

    #[test]
    fn room_code_validation_rejects_ambiguous_characters() {
        assert!(!is_valid_room_code("O0I1LL"));
        assert!(is_valid_room_code("ABC234"));
    }

    #[test]
    fn trim_limited_removes_outer_space_and_caps_length() {
        assert_eq!(trim_limited("  abcdef  ".to_string(), 3), "abc");
    }

    #[test]
    fn trim_optional_limited_turns_blank_into_none() {
        assert_eq!(trim_optional_limited(Some("   ".to_string()), 10), None);
        assert_eq!(
            trim_optional_limited(Some("  hello  ".to_string()), 10),
            Some("hello".to_string())
        );
    }
}
