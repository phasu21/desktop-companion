import { invoke } from '@tauri-apps/api/core';

export type CompanionSettings = {
  x: number;
  y: number;
  scale: number;
  opacity: number;
  forceClickThrough: boolean;
  keyboardCount: number;
  mouseCount: number;
  // Local fallback for the companion's stage transform (normalized 0..1,
  // origin top-left) used in single-player / before the room transform syncs.
  stageX: number;
  stageY: number;
  stageScale: number;
};

export const DEFAULT_SETTINGS: CompanionSettings = {
  x: 100,
  y: 100,
  scale: 1,
  opacity: 1,
  forceClickThrough: false,
  keyboardCount: 0,
  mouseCount: 0,
  stageX: 0.5,
  stageY: 0.5,
  stageScale: 1,
};

export async function loadSettings(): Promise<CompanionSettings> {
  try {
    return await invoke<CompanionSettings>('load_settings');
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings: CompanionSettings): Promise<void> {
  await invoke('save_settings', { settings });
}
