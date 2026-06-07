export type PresenceSettings = {
  shareAfk: boolean;
  shareFocusedApp: boolean;
  shareMusic: boolean;
  shareVideo: boolean;
  allowManualOverrides: boolean;
  allowEmotes: boolean;
};

export type FocusedAppPresence = {
  appName: string;
  appIcon?: string;
};

export type LocalFocusedAppPresence = FocusedAppPresence & {
  windowTitle?: string;
};

export type MediaPresence = {
  title: string;
  artist?: string;
  link?: string;
};

export type VideoPresence = {
  title: string;
  link?: string;
};

export type LocalPresence = {
  isAfk?: boolean;
  focusedApp?: LocalFocusedAppPresence;
  music?: MediaPresence;
  video?: VideoPresence;
};

export type ManualPresenceOverrides = Partial<LocalPresence>;

export type SharedPresence = {
  isAfk?: boolean;
  focusedApp?: FocusedAppPresence;
  music?: MediaPresence;
  video?: VideoPresence;
};
