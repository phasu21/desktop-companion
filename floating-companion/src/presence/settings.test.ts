import { describe, expect, it } from 'vitest';

import { defaultLocalPresenceSettings, loadLocalPresenceSettings } from './settings';

function storageWith(value: unknown): Storage {
  const data = new Map<string, string>([
    ['desktop-companion.presence-settings.v1', JSON.stringify(value)],
  ]);

  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, next: string) => {
      data.set(key, next);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
}

describe('loadLocalPresenceSettings', () => {
  it('defaults missing avatarId to knight', () => {
    expect(loadLocalPresenceSettings(storageWith({ displayName: 'Ada' })).avatarId).toBe('knight');
  });

  it('normalizes invalid avatarId to knight', () => {
    expect(loadLocalPresenceSettings(storageWith({ avatarId: 'invalid' })).avatarId).toBe('knight');
  });

  it('preserves a bundled avatarId', () => {
    expect(loadLocalPresenceSettings(storageWith({ avatarId: 'mage' })).avatarId).toBe('mage');
  });

  it('uses knight in default settings', () => {
    expect(defaultLocalPresenceSettings.avatarId).toBe('knight');
  });
});
