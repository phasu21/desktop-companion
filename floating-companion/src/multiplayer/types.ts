import type { SharedPresence } from '../presence/types';

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error';

export type RoomSummary = {
  roomId: number;
  roomCode: string;
};

export type RoomMemberView = {
  memberId: number;
  roomId: number;
  identity: string;
  displayName: string;
  avatarColor: string;
  avatarId?: string;
  lastSeenAt: Date;
  leftAt?: Date;
};

export type PresenceView = SharedPresence & {
  roomId: number;
  identity: string;
  updatedAt: Date;
};

export type EmoteEventView = {
  eventId: number;
  roomId: number;
  senderIdentity: string;
  emoteId: string;
  targetIdentity?: string;
  createdAt: Date;
};

/** A companion's transform in normalized stage coordinates (0..1, origin top-left). */
export type StageTransform = {
  x: number;
  y: number;
  scale: number;
};

export type CompanionTransformView = StageTransform & {
  roomId: number;
  identity: string;
  updatedAt: Date;
};

export type MultiplayerSnapshot = {
  status: ConnectionStatus;
  selfIdentity?: string;
  currentRoom?: RoomSummary;
  members: RoomMemberView[];
  presence: PresenceView[];
  emotes: EmoteEventView[];
  transforms: CompanionTransformView[];
  error?: string;
};

export type MultiplayerListener = (snapshot: MultiplayerSnapshot) => void;

export type MultiplayerTransport = {
  connect(): Promise<void>;
  reconnect(): Promise<void>;
  disconnect(): void;
  createRoom(displayName: string, avatarColor: string, avatarId: string): Promise<void>;
  joinRoom(roomCode: string, displayName: string, avatarColor: string, avatarId: string): Promise<void>;
  updateMemberProfile(roomId: number, displayName: string, avatarColor: string, avatarId: string): Promise<void>;
  leaveRoom(roomId: number): Promise<void>;
  publishPresence(roomId: number, presence: SharedPresence): Promise<void>;
  publishCompanionTransform(roomId: number, transform: StageTransform): Promise<void>;
  sendEmote(roomId: number, emoteId: string, targetIdentity?: string): Promise<void>;
  subscribe(listener: MultiplayerListener): () => void;
};

export function createEmptySnapshot(): MultiplayerSnapshot {
  return {
    status: 'idle',
    members: [],
    presence: [],
    emotes: [],
    transforms: [],
  };
}
