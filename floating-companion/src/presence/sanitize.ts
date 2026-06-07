import type {
  FocusedAppPresence,
  LocalPresence,
  ManualPresenceOverrides,
  PresenceSettings,
  SharedPresence,
} from './types';

function cleanText(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function sanitizeFocusedApp(app: LocalPresence['focusedApp']): FocusedAppPresence | undefined {
  const appName = cleanText(app?.appName);
  if (!appName) {
    return undefined;
  }

  const appIcon = cleanText(app?.appIcon);
  return appIcon ? { appName, appIcon } : { appName };
}

function sanitizeMusic(music: LocalPresence['music']): SharedPresence['music'] {
  const title = cleanText(music?.title);
  if (!title) {
    return undefined;
  }

  return {
    title,
    artist: cleanText(music?.artist),
    link: cleanText(music?.link),
  };
}

function sanitizeVideo(video: LocalPresence['video']): SharedPresence['video'] {
  const title = cleanText(video?.title);
  if (!title) {
    return undefined;
  }

  return {
    title,
    link: cleanText(video?.link),
  };
}

function mergeOverrides(
  localPresence: LocalPresence,
  settings: PresenceSettings,
  manualOverrides: ManualPresenceOverrides,
): LocalPresence {
  if (!settings.allowManualOverrides) {
    return localPresence;
  }

  return {
    ...localPresence,
    ...manualOverrides,
    focusedApp: manualOverrides.focusedApp ?? localPresence.focusedApp,
    music: manualOverrides.music ?? localPresence.music,
    video: manualOverrides.video ?? localPresence.video,
  };
}

export function sanitizePresence(
  localPresence: LocalPresence,
  settings: PresenceSettings,
  manualOverrides: ManualPresenceOverrides,
): SharedPresence {
  const merged = mergeOverrides(localPresence, settings, manualOverrides);
  const shared: SharedPresence = {};

  if (settings.shareAfk && typeof merged.isAfk === 'boolean') {
    shared.isAfk = merged.isAfk;
  }

  if (settings.shareFocusedApp) {
    shared.focusedApp = sanitizeFocusedApp(merged.focusedApp);
  }

  if (settings.shareMusic) {
    shared.music = sanitizeMusic(merged.music);
  }

  if (settings.shareVideo) {
    shared.video = sanitizeVideo(merged.video);
  }

  return shared;
}
