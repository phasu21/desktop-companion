import { describe, expect, it } from 'vitest';

import { deriveRemoteCompanions, deriveSelfTransform } from './remoteCompanions';
import type { MultiplayerSnapshot } from '../multiplayer/types';

function snapshot(): MultiplayerSnapshot {
  return {
    status: 'connected',
    selfIdentity: 'self',
    currentRoom: { roomId: 7, roomCode: 'ABC234' },
    members: [
      {
        memberId: 1,
        roomId: 7,
        identity: 'self',
        displayName: 'Desktop Friend',
        avatarColor: '#4f8cff',
        lastSeenAt: new Date(),
      },
      {
        memberId: 2,
        roomId: 7,
        identity: 'guest',
        displayName: 'Test Guest',
        avatarColor: '#f97316',
        avatarId: 'mage',
        lastSeenAt: new Date(),
      },
      {
        memberId: 3,
        roomId: 8,
        identity: 'other-room',
        displayName: 'Wrong Room',
        avatarColor: '#22c55e',
        avatarId: 'ranger',
        lastSeenAt: new Date(),
      },
      {
        memberId: 4,
        roomId: 7,
        identity: 'left',
        displayName: 'Left Guest',
        avatarColor: '#e11d48',
        avatarId: 'rogue',
        lastSeenAt: new Date(),
        leftAt: new Date(),
      },
    ],
    presence: [],
    emotes: [],
    transforms: [
      { roomId: 7, identity: 'guest', x: 0.2, y: 0.8, scale: 1.5, updatedAt: new Date() },
    ],
  };
}

describe('deriveRemoteCompanions', () => {
  it('returns active current-room members except self, joined to their transform', () => {
    expect(deriveRemoteCompanions(snapshot())).toEqual([
      {
        identity: 'guest',
        displayName: 'Test Guest',
        avatarColor: '#f97316',
        avatarId: 'mage',
        transform: { x: 0.2, y: 0.8, scale: 1.5 },
      },
    ]);
  });

  it('falls back to the default transform when a member has no transform row', () => {
    const base = snapshot();
    base.transforms = [];
    expect(deriveRemoteCompanions(base)[0].transform).toEqual({ x: 0.5, y: 0.5, scale: 1 });
  });
});

describe('deriveSelfTransform', () => {
  it('returns the local transform when present', () => {
    const base = snapshot();
    base.transforms.push({ roomId: 7, identity: 'self', x: 0.4, y: 0.6, scale: 2, updatedAt: new Date() });
    expect(deriveSelfTransform(base)).toEqual({ x: 0.4, y: 0.6, scale: 2 });
  });

  it('returns undefined when the local companion has no transform row', () => {
    expect(deriveSelfTransform(snapshot())).toBeUndefined();
  });
});
