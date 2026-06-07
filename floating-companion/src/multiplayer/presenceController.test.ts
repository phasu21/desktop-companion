import { describe, expect, it, vi } from 'vitest';
import { PresenceController } from './presenceController';
import type { MultiplayerTransport } from './types';
import type { LocalPresence, PresenceSettings, SharedPresence } from '../presence/types';

function createSettings(): PresenceSettings {
  return {
    shareAfk: true,
    shareFocusedApp: true,
    shareMusic: true,
    shareVideo: true,
    allowManualOverrides: true,
    allowEmotes: true,
  };
}

function createTransport(): MultiplayerTransport {
  return {
    connect: vi.fn(),
    reconnect: vi.fn(),
    disconnect: vi.fn(),
    createRoom: vi.fn(),
    joinRoom: vi.fn(),
    updateMemberProfile: vi.fn(),
    leaveRoom: vi.fn(),
    publishPresence: vi.fn(),
    publishCompanionTransform: vi.fn(),
    sendEmote: vi.fn(),
    subscribe: vi.fn(() => () => undefined),
  };
}

describe('PresenceController', () => {
  it('publishes sanitized presence immediately on meaningful changes', () => {
    const transport = createTransport();
    const controller = new PresenceController(transport, () => 1_000);

    controller.setRoomId(7);
    controller.setSettings(createSettings());
    vi.mocked(transport.publishPresence).mockClear();
    controller.setLocalPresence({
      isAfk: false,
      focusedApp: {
        appName: 'Safari',
        windowTitle: 'Private Page',
      },
    });

    expect(transport.publishPresence).toHaveBeenCalledWith(7, {
      isAfk: false,
      focusedApp: {
        appName: 'Safari',
      },
    } satisfies SharedPresence);
  });

  it('throttles identical presence updates', () => {
    const transport = createTransport();
    let now = 1_000;
    const controller = new PresenceController(transport, () => now);
    const localPresence: LocalPresence = { isAfk: false };

    controller.setRoomId(7);
    controller.setSettings(createSettings());
    vi.mocked(transport.publishPresence).mockClear();
    controller.setLocalPresence(localPresence);
    controller.setLocalPresence(localPresence);
    now = 1_500;
    controller.flush();

    expect(transport.publishPresence).toHaveBeenCalledTimes(1);
  });

  it('publishes again after throttle window', () => {
    const transport = createTransport();
    let now = 1_000;
    const controller = new PresenceController(transport, () => now);

    controller.setRoomId(7);
    controller.setSettings(createSettings());
    vi.mocked(transport.publishPresence).mockClear();
    controller.setLocalPresence({ isAfk: false });
    now = 4_500;
    controller.setLocalPresence({ isAfk: true });

    expect(transport.publishPresence).toHaveBeenCalledTimes(2);
  });

  it('does not publish without a room', () => {
    const transport = createTransport();
    const controller = new PresenceController(transport, () => 1_000);

    controller.setSettings(createSettings());
    controller.setLocalPresence({ isAfk: false });

    expect(transport.publishPresence).not.toHaveBeenCalled();
  });
});
