import type { ManualPresenceOverrides, PresenceSettings } from './types';
import { DEFAULT_AVATAR_ID, normalizeAvatarId, type AvatarId } from '../companion/avatarRegistry';

const SETTINGS_KEY = 'desktop-companion.presence-settings.v1';

export type LocalPresenceSettings = {
  displayName: string;
  avatarColor: string;
  avatarId: AvatarId;
  roomCode?: string;
  sharing: PresenceSettings;
  manualOverrides: ManualPresenceOverrides;
};

export const defaultLocalPresenceSettings: LocalPresenceSettings = {
  displayName: 'Desktop Friend',
  avatarColor: '#4f8cff',
  avatarId: DEFAULT_AVATAR_ID,
  sharing: {
    shareAfk: true,
    shareFocusedApp: true,
    shareMusic: true,
    shareVideo: true,
    allowManualOverrides: true,
    allowEmotes: true,
  },
  manualOverrides: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function loadLocalPresenceSettings(storage: Storage = window.localStorage): LocalPresenceSettings {
  const raw = storage.getItem(SETTINGS_KEY);
  if (!raw) {
    return defaultLocalPresenceSettings;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return defaultLocalPresenceSettings;
    }

    const sharing = isRecord(parsed.sharing) ? parsed.sharing : {};

    return {
      displayName: readString(parsed.displayName, defaultLocalPresenceSettings.displayName),
      avatarColor: readString(parsed.avatarColor, defaultLocalPresenceSettings.avatarColor),
      avatarId: normalizeAvatarId(parsed.avatarId),
      roomCode: typeof parsed.roomCode === 'string' ? parsed.roomCode : undefined,
      sharing: {
        shareAfk: readBoolean(sharing.shareAfk, defaultLocalPresenceSettings.sharing.shareAfk),
        shareFocusedApp: readBoolean(sharing.shareFocusedApp, defaultLocalPresenceSettings.sharing.shareFocusedApp),
        shareMusic: readBoolean(sharing.shareMusic, defaultLocalPresenceSettings.sharing.shareMusic),
        shareVideo: readBoolean(sharing.shareVideo, defaultLocalPresenceSettings.sharing.shareVideo),
        allowManualOverrides: readBoolean(
          sharing.allowManualOverrides,
          defaultLocalPresenceSettings.sharing.allowManualOverrides,
        ),
        allowEmotes: readBoolean(sharing.allowEmotes, defaultLocalPresenceSettings.sharing.allowEmotes),
      },
      manualOverrides: isRecord(parsed.manualOverrides) ? parsed.manualOverrides : {},
    };
  } catch {
    return defaultLocalPresenceSettings;
  }
}

export function saveLocalPresenceSettings(
  settings: LocalPresenceSettings,
  storage: Storage = window.localStorage,
): void {
  storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
