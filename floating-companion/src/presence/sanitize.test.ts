import { describe, expect, it } from 'vitest';
import { sanitizePresence } from './sanitize';
import type { LocalPresence, PresenceSettings } from './types';

const fullSettings: PresenceSettings = {
  shareAfk: true,
  shareFocusedApp: true,
  shareMusic: true,
  shareVideo: true,
  allowManualOverrides: true,
  allowEmotes: true,
};

const localPresence: LocalPresence = {
  isAfk: false,
  focusedApp: {
    appName: 'Cursor',
    appIcon: 'data:image/png;base64,cursor',
    windowTitle: 'secret-roadmap.md',
  },
  music: {
    title: 'Track One',
    artist: 'The Artists',
    link: 'https://music.example/track-one',
  },
  video: {
    title: 'Launch Review',
    link: 'https://video.example/watch/launch-review',
  },
};

describe('sanitizePresence', () => {
  it('never publishes the focused window title', () => {
    const shared = sanitizePresence(localPresence, fullSettings, {});

    expect(shared.focusedApp).toEqual({
      appName: 'Cursor',
      appIcon: 'data:image/png;base64,cursor',
    });
    expect(JSON.stringify(shared)).not.toContain('secret-roadmap.md');
  });

  it('omits hidden categories', () => {
    const shared = sanitizePresence(
      localPresence,
      {
        ...fullSettings,
        shareFocusedApp: false,
        shareMusic: false,
      },
      {},
    );

    expect(shared.focusedApp).toBeUndefined();
    expect(shared.music).toBeUndefined();
    expect(shared.video?.title).toBe('Launch Review');
  });

  it('applies manual overrides when they are allowed', () => {
    const shared = sanitizePresence(localPresence, fullSettings, {
      isAfk: true,
      music: {
        title: 'Manual Song',
        artist: 'Manual Artist',
        link: 'https://music.example/manual',
      },
    });

    expect(shared.isAfk).toBe(true);
    expect(shared.music).toEqual({
      title: 'Manual Song',
      artist: 'Manual Artist',
      link: 'https://music.example/manual',
    });
  });

  it('ignores manual overrides when overrides are disabled', () => {
    const shared = sanitizePresence(
      localPresence,
      {
        ...fullSettings,
        allowManualOverrides: false,
      },
      {
        isAfk: true,
        video: {
          title: 'Manual Video',
          link: 'https://video.example/manual',
        },
      },
    );

    expect(shared.isAfk).toBe(false);
    expect(shared.video).toEqual({
      title: 'Launch Review',
      link: 'https://video.example/watch/launch-review',
    });
  });
});
