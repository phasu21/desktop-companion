import type { MultiplayerSnapshot, StageTransform } from '../multiplayer/types';
import { normalizeAvatarId, type AvatarId } from './avatarRegistry';

export type RemoteCompanion = {
  identity: string;
  displayName: string;
  avatarColor: string;
  avatarId: AvatarId;
  transform: StageTransform;
};

/** Used when a member has no shared transform row yet (centered, full size). */
export const DEFAULT_STAGE_TRANSFORM: StageTransform = { x: 0.5, y: 0.5, scale: 1 };

function findTransform(
  snapshot: MultiplayerSnapshot,
  roomId: number,
  identity: string,
): StageTransform | undefined {
  const row = snapshot.transforms.find(
    (transform) => transform.roomId === roomId && transform.identity === identity,
  );
  return row ? { x: row.x, y: row.y, scale: row.scale } : undefined;
}

export function deriveRemoteCompanions(snapshot: MultiplayerSnapshot): RemoteCompanion[] {
  const roomId = snapshot.currentRoom?.roomId;
  if (roomId === undefined) {
    return [];
  }

  return snapshot.members
    .filter((member) => member.roomId === roomId)
    .filter((member) => !member.leftAt)
    .filter((member) => member.identity !== snapshot.selfIdentity)
    .map((member) => ({
      identity: member.identity,
      displayName: member.displayName,
      avatarColor: member.avatarColor,
      avatarId: normalizeAvatarId(member.avatarId),
      transform: findTransform(snapshot, roomId, member.identity) ?? { ...DEFAULT_STAGE_TRANSFORM },
    }));
}

/**
 * The local companion's shared transform, or `undefined` when not in a room or
 * no transform row exists yet (callers fall back to local settings).
 */
export function deriveSelfTransform(snapshot: MultiplayerSnapshot): StageTransform | undefined {
  const roomId = snapshot.currentRoom?.roomId;
  if (roomId === undefined || !snapshot.selfIdentity) {
    return undefined;
  }

  return findTransform(snapshot, roomId, snapshot.selfIdentity);
}
