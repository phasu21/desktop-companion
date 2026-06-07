import { DbConnection, tables } from '../module_bindings';
import type { PresencePatch } from '../module_bindings/types';
import type { Identity } from 'spacetimedb';
import { loadLocalPresenceSettings } from '../presence/settings';
import type { SharedPresence } from '../presence/types';
import type {
  CompanionTransformView,
  EmoteEventView,
  MultiplayerListener,
  MultiplayerSnapshot,
  MultiplayerTransport,
  PresenceView,
  RoomMemberView,
  RoomSummary,
  StageTransform,
} from './types';
import { createEmptySnapshot } from './types';

const PRESENCE_SUBSCRIPTIONS = [
  tables.current_room,
  tables.current_room_member,
  tables.companion_transform,
] as const;

const CONNECT_TIMEOUT_MS = 8_000;
const RECONNECT_DELAY_MS = 1_000;

export const SPACETIME_TOKEN_STORAGE_KEY = 'desktop-companion.spacetime-token.v1';

export type SpacetimeConfig = {
  uri: string;
  databaseName: string;
  token?: string;
};

export function clearStoredSpacetimeToken(): void {
  window.localStorage.removeItem(SPACETIME_TOKEN_STORAGE_KEY);
}

function isStaleTokenError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('verify token') ||
    normalized.includes('invalid token') ||
    (normalized.includes('token') && normalized.includes('not found'))
  );
}

function isNonFatalSubscriptionWarning(message: string): boolean {
  return message.toLowerCase().includes('subscriptions require indexes on join columns');
}

function identityToString(identity: Identity | string | undefined): string {
  if (!identity) {
    return '';
  }

  return typeof identity === 'string' ? identity : identity.toHexString();
}

function timestampToDate(timestamp: { microsSinceUnixEpoch?: bigint } | Date | undefined): Date {
  if (timestamp instanceof Date) {
    return timestamp;
  }

  if (timestamp?.microsSinceUnixEpoch !== undefined) {
    return new Date(Number(timestamp.microsSinceUnixEpoch / 1_000n));
  }

  return new Date(0);
}

function mapRoom(row: {
  room_id?: bigint | number;
  roomId?: bigint | number;
  room_code?: string;
  roomCode?: string;
}): RoomSummary {
  const roomId = row.roomId ?? row.room_id ?? 0;
  return {
    roomId: Number(roomId),
    roomCode: row.roomCode ?? row.room_code ?? '',
  };
}

function mapMember(row: any): RoomMemberView {
  const isActive = row.isActive ?? row.is_active ?? true;
  const leftAtRaw = row.leftAt ?? row.left_at;

  return {
    memberId: Number(row.memberId ?? row.member_id),
    roomId: Number(row.roomId ?? row.room_id),
    identity: identityToString(row.identity),
    displayName: row.displayName ?? row.display_name,
    avatarColor: row.avatarColor ?? row.avatar_color,
    avatarId: row.avatarId ?? row.avatar_id,
    lastSeenAt: timestampToDate(row.lastSeenAt ?? row.last_seen_at),
    leftAt: !isActive ? timestampToDate(leftAtRaw) ?? new Date() : undefined,
  };
}

function pickCurrentRoom(rooms: RoomSummary[]): RoomSummary | undefined {
  if (rooms.length === 0) {
    return undefined;
  }

  const preferredCode = loadLocalPresenceSettings().roomCode?.trim();
  if (preferredCode) {
    const normalized = preferredCode.toUpperCase();
    const preferred = rooms.find((room) => room.roomCode.toUpperCase() === normalized);
    if (preferred) {
      return preferred;
    }
  }

  return [...rooms].sort((a, b) => b.roomId - a.roomId)[0];
}

function mapPresence(row: any): PresenceView {
  return {
    roomId: Number(row.roomId ?? row.room_id),
    identity: identityToString(row.identity),
    isAfk: row.isAfk ?? row.is_afk,
    focusedApp:
      row.focusedAppName || row.focused_app_name
        ? {
            appName: row.focusedAppName ?? row.focused_app_name,
            appIcon: row.focusedAppIcon ?? row.focused_app_icon ?? undefined,
          }
        : undefined,
    music:
      row.musicTitle || row.music_title
        ? {
            title: row.musicTitle ?? row.music_title,
            artist: row.musicArtist ?? row.music_artist ?? undefined,
            link: row.musicLink ?? row.music_link ?? undefined,
          }
        : undefined,
    video:
      row.videoTitle || row.video_title
        ? {
            title: row.videoTitle ?? row.video_title,
            link: row.videoLink ?? row.video_link ?? undefined,
          }
        : undefined,
    updatedAt: timestampToDate(row.updatedAt ?? row.updated_at),
  };
}

function mapEmote(row: any): EmoteEventView {
  return {
    eventId: Number(row.eventId ?? row.event_id),
    roomId: Number(row.roomId ?? row.room_id),
    senderIdentity: identityToString(row.senderIdentity ?? row.sender_identity),
    emoteId: row.emoteId ?? row.emote_id,
    targetIdentity: row.targetIdentity || row.target_identity
      ? identityToString(row.targetIdentity ?? row.target_identity)
      : undefined,
    createdAt: timestampToDate(row.createdAt ?? row.created_at),
  };
}

function mapTransform(row: any): CompanionTransformView {
  return {
    roomId: Number(row.roomId ?? row.room_id),
    identity: identityToString(row.identity),
    x: Number(row.posX ?? row.pos_x ?? 0.5),
    y: Number(row.posY ?? row.pos_y ?? 0.5),
    scale: Number(row.scale ?? 1),
    updatedAt: timestampToDate(row.updatedAt ?? row.updated_at),
  };
}

function toPresencePatch(presence: SharedPresence): PresencePatch {
  return {
    isAfk: presence.isAfk,
    focusedAppName: presence.focusedApp?.appName,
    focusedAppIcon: presence.focusedApp?.appIcon,
    musicTitle: presence.music?.title,
    musicArtist: presence.music?.artist,
    musicLink: presence.music?.link,
    videoTitle: presence.video?.title,
    videoLink: presence.video?.link,
  };
}

export class SpacetimeMultiplayerTransport implements MultiplayerTransport {
  private conn?: any;
  private snapshot: MultiplayerSnapshot = createEmptySnapshot();
  private readonly listeners = new Set<MultiplayerListener>();
  private roomSubscription?: { unsubscribe(): void };
  private heartbeatId?: ReturnType<typeof setInterval>;
  private authToken?: string;
  private retriedWithoutToken = false;
  private connectionGeneration = 0;
  private connectTimeoutId?: ReturnType<typeof setTimeout>;
  private reconnectTimeoutId?: ReturnType<typeof setTimeout>;
  private manuallyDisconnected = false;

  constructor(private readonly config: SpacetimeConfig) {
    this.authToken = config.token;
  }

  async connect(): Promise<void> {
    this.manuallyDisconnected = false;
    this.retriedWithoutToken = false;
    await this.openConnection();
  }

  async reconnect(): Promise<void> {
    this.disconnect();
    clearStoredSpacetimeToken();
    this.authToken = undefined;
    this.manuallyDisconnected = false;
    this.retriedWithoutToken = false;
    await this.openConnection();
  }

  private async openConnection(): Promise<void> {
    const generation = ++this.connectionGeneration;
    const isCurrentConnection = () => generation === this.connectionGeneration;

    this.setSnapshot({ ...this.snapshot, status: 'connecting', error: undefined });
    this.clearConnectTimeout();
    this.clearReconnectTimeout();
    this.stopHeartbeat();
    this.roomSubscription?.unsubscribe();
    this.conn?.disconnect();
    this.conn = undefined;
    this.connectTimeoutId = setTimeout(() => {
      if (!isCurrentConnection() || this.snapshot.status !== 'connecting') {
        return;
      }

      const conn = this.conn;
      this.conn = undefined;
      conn?.disconnect();
      this.setSnapshot({
        ...this.snapshot,
        status: 'error',
        error: 'Timed out connecting to SpacetimeDB',
      });
    }, CONNECT_TIMEOUT_MS);

    const builder = DbConnection.builder()
      .withUri(this.config.uri)
      .withDatabaseName(this.config.databaseName)
      .onConnect((ctx: any, identity?: Identity, token?: string) => {
        if (!isCurrentConnection()) {
          ctx.disconnect?.();
          return;
        }

        this.clearConnectTimeout();
        this.conn = ctx;
        this.setSnapshot({
          ...this.snapshot,
          status: 'connected',
          selfIdentity: identityToString(identity ?? ctx.identity),
          error: undefined,
        });

        if (token) {
          this.authToken = token;
          window.localStorage.setItem(SPACETIME_TOKEN_STORAGE_KEY, token);
        }

        this.subscribeToVisibleRows(ctx, generation);
      })
      .onDisconnect(() => {
        if (!isCurrentConnection()) {
          return;
        }

        this.clearConnectTimeout();
        this.stopHeartbeat();
        this.setSnapshot({ ...this.snapshot, status: 'disconnected' });
        this.scheduleReconnect();
      })
      .onConnectError((_ctx: any, error: Error) => {
        if (!isCurrentConnection()) {
          return;
        }

        this.clearConnectTimeout();
        if (!this.retriedWithoutToken && this.authToken && isStaleTokenError(error.message)) {
          this.retriedWithoutToken = true;
          clearStoredSpacetimeToken();
          this.authToken = undefined;
          void this.openConnection();
          return;
        }

        this.setSnapshot({ ...this.snapshot, status: 'error', error: error.message });
      });

    this.conn = this.authToken ? builder.withToken(this.authToken).build() : builder.build();
  }

  disconnect(): void {
    this.manuallyDisconnected = true;
    this.connectionGeneration++;
    this.clearConnectTimeout();
    this.clearReconnectTimeout();
    this.stopHeartbeat();
    this.roomSubscription?.unsubscribe();
    const conn = this.conn;
    this.conn = undefined;
    conn?.disconnect();
    this.setSnapshot(createEmptySnapshot());
  }

  async createRoom(displayName: string, avatarColor: string, avatarId: string): Promise<void> {
    const conn = this.requireConnection();
    await conn.reducers.createRoom({ displayName, avatarColor, avatarId });
    this.refreshSnapshotFromCache(conn);
  }

  async joinRoom(roomCode: string, displayName: string, avatarColor: string, avatarId: string): Promise<void> {
    const conn = this.requireConnection();
    await conn.reducers.joinRoom({ roomCode, displayName, avatarColor, avatarId });
    this.refreshSnapshotFromCache(conn);
  }

  async updateMemberProfile(
    roomId: number,
    displayName: string,
    avatarColor: string,
    avatarId: string,
  ): Promise<void> {
    const conn = this.requireConnection();
    await conn.reducers.updateMemberProfile({
      roomId: BigInt(roomId),
      displayName,
      avatarColor,
      avatarId,
    });
    this.refreshSnapshotFromCache(conn);
  }

  async leaveRoom(roomId: number): Promise<void> {
    const conn = this.requireConnection();
    await conn.reducers.leaveRoom({ roomId: BigInt(roomId) });
    this.stopHeartbeat();
    this.refreshSnapshotFromCache(conn);
  }

  async publishPresence(roomId: number, presence: SharedPresence): Promise<void> {
    await this.requireConnection().reducers.updatePresence({
      roomId: BigInt(roomId),
      patch: toPresencePatch(presence),
    });
  }

  async publishCompanionTransform(roomId: number, transform: StageTransform): Promise<void> {
    await this.requireConnection().reducers.updateCompanionTransform({
      roomId: BigInt(roomId),
      posX: transform.x,
      posY: transform.y,
      scale: transform.scale,
    });
  }

  async sendEmote(roomId: number, emoteId: string, targetIdentity?: string): Promise<void> {
    await this.requireConnection().reducers.sendEmote({
      roomId: BigInt(roomId),
      emoteId,
      targetIdentity,
    });
  }

  subscribe(listener: MultiplayerListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private requireConnection(): any {
    if (!this.conn) {
      throw new Error('SpacetimeDB is not connected');
    }
    return this.conn;
  }

  private subscribeToVisibleRows(ctx: any, generation: number): void {
    const isCurrentConnection = () => generation === this.connectionGeneration;

    this.roomSubscription = ctx
      .subscriptionBuilder()
      .onApplied(() => {
        if (isCurrentConnection()) {
          this.refreshSnapshotFromCache(ctx);
        }
      })
      .onError((_errorCtx: any, error: Error) => {
        if (!isCurrentConnection()) {
          return;
        }

        if (isNonFatalSubscriptionWarning(error.message)) {
          return;
        }

        this.setSnapshot({ ...this.snapshot, error: error.message });
      })
      .subscribe([...PRESENCE_SUBSCRIPTIONS]);

    const refreshIfCurrent = () => {
      if (isCurrentConnection()) {
        this.refreshSnapshotFromCache(ctx);
      }
    };

    ctx.db.room.onInsert(refreshIfCurrent);
    ctx.db.room.onUpdate(refreshIfCurrent);
    ctx.db.current_room.onInsert(refreshIfCurrent);
    ctx.db.current_room.onUpdate(refreshIfCurrent);
    ctx.db.current_room.onDelete(refreshIfCurrent);
    ctx.db.current_room_member.onInsert(refreshIfCurrent);
    ctx.db.current_room_member.onUpdate(refreshIfCurrent);
    ctx.db.current_room_member.onDelete(refreshIfCurrent);
    ctx.db.room_member.onInsert(refreshIfCurrent);
    ctx.db.room_member.onUpdate(refreshIfCurrent);
    ctx.db.presence.onInsert(refreshIfCurrent);
    ctx.db.presence.onUpdate(refreshIfCurrent);
    ctx.db.emote_event.onInsert(refreshIfCurrent);
    ctx.db.companion_transform.onInsert(refreshIfCurrent);
    ctx.db.companion_transform.onUpdate(refreshIfCurrent);
    ctx.db.companion_transform.onDelete(refreshIfCurrent);
  }

  private refreshSnapshotFromCache(ctx: any): void {
    const rooms = Array.from(ctx.db.room.iter() as Iterable<Parameters<typeof mapRoom>[0]>).map(mapRoom);
    const currentRooms = Array.from(ctx.db.current_room.iter() as Iterable<Parameters<typeof mapRoom>[0]>).map(mapRoom);
    const currentRoomMembers = Array.from(
      ctx.db.current_room_member.iter() as Iterable<Parameters<typeof mapMember>[0]>,
    ).map(mapMember);
    const legacyMembers = Array.from(ctx.db.room_member.iter() as Iterable<Parameters<typeof mapMember>[0]>).map(mapMember);
    const members = currentRoomMembers.length > 0 ? currentRoomMembers : legacyMembers;
    const presence = Array.from(ctx.db.presence.iter() as Iterable<Parameters<typeof mapPresence>[0]>).map(mapPresence);
    const emotes = Array.from(ctx.db.emote_event.iter() as Iterable<Parameters<typeof mapEmote>[0]>).map(mapEmote);
    const transforms = Array.from(
      ctx.db.companion_transform.iter() as Iterable<Parameters<typeof mapTransform>[0]>,
    ).map(mapTransform);
    const currentRoom = currentRooms[0] ?? pickCurrentRoom(rooms);

    this.setSnapshot({
      ...this.snapshot,
      currentRoom,
      members,
      presence,
      emotes,
      transforms,
    });

    if (currentRoom) {
      this.startHeartbeat(currentRoom.roomId);
    }
  }

  private startHeartbeat(roomId: number): void {
    if (this.heartbeatId !== undefined) {
      return;
    }

    this.heartbeatId = setInterval(() => {
      void this.conn?.reducers.heartbeat({ roomId: BigInt(roomId) });
    }, 10_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatId === undefined) {
      return;
    }

    clearInterval(this.heartbeatId);
    this.heartbeatId = undefined;
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeoutId === undefined) {
      return;
    }

    clearTimeout(this.connectTimeoutId);
    this.connectTimeoutId = undefined;
  }

  private clearReconnectTimeout(): void {
    if (this.reconnectTimeoutId === undefined) {
      return;
    }

    clearTimeout(this.reconnectTimeoutId);
    this.reconnectTimeoutId = undefined;
  }

  private scheduleReconnect(): void {
    if (this.manuallyDisconnected || this.reconnectTimeoutId !== undefined) {
      return;
    }

    this.reconnectTimeoutId = setTimeout(() => {
      this.reconnectTimeoutId = undefined;
      if (!this.manuallyDisconnected) {
        void this.openConnection();
      }
    }, RECONNECT_DELAY_MS);
  }

  private setSnapshot(snapshot: MultiplayerSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
