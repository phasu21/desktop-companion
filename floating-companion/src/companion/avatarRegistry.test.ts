import { describe, expect, it } from 'vitest';

import { DEFAULT_AVATAR_ID, isAvatarId, normalizeAvatarId } from './avatarRegistry';

describe('avatarRegistry', () => {
  it('uses knight as the default avatar', () => {
    expect(DEFAULT_AVATAR_ID).toBe('knight');
  });

  it('accepts bundled KayKit avatar ids', () => {
    expect(isAvatarId('knight')).toBe(true);
    expect(isAvatarId('rogue_hooded')).toBe(true);
  });

  it('normalizes missing or invalid ids to knight', () => {
    expect(normalizeAvatarId(undefined)).toBe('knight');
    expect(normalizeAvatarId('unknown')).toBe('knight');
  });
});
