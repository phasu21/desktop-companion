import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { AnimationStateMachine } from './animation/state';
import { deriveRemoteCompanions, deriveSelfTransform } from './companion/remoteCompanions';
import { CompanionRenderer } from './companion/renderer3d';
import { SPACETIME_TOKEN_STORAGE_KEY, SpacetimeMultiplayerTransport } from './multiplayer/spacetimeClient';
import type { StageTransform } from './multiplayer/types';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type CompanionSettings,
} from './persistence/settings';
import {
  loadLocalPresenceSettings,
} from './presence/settings';

const canvas = document.getElementById('companion-canvas') as HTMLCanvasElement;

let settings: CompanionSettings = { ...DEFAULT_SETTINGS };
let time = 0;
let currentRoomId: number | undefined;
let editMode = false;

const animation = new AnimationStateMachine();
const renderer = new CompanionRenderer(canvas, {
  scale: settings.scale,
  opacity: settings.opacity,
});
const multiplayerTransport = new SpacetimeMultiplayerTransport({
  uri: import.meta.env.VITE_SPACETIME_URI ?? 'http://127.0.0.1:3000',
  databaseName: import.meta.env.VITE_SPACETIME_DATABASE ?? 'desktop-companion-presence',
  token: window.localStorage.getItem(SPACETIME_TOKEN_STORAGE_KEY) ?? undefined,
});

function toPersistedSettings(): CompanionSettings {
  return { ...settings };
}

async function persistSettings(): Promise<void> {
  await saveSettings(toPersistedSettings());
}

function animate(): void {
  const delta = 1 / 60;
  time += delta;
  animation.tick(delta);
  renderer.draw(animation.state, time);
  requestAnimationFrame(animate);
}

async function setupDragEvents(): Promise<void> {
  await listen<string>('companion-drag', async (event) => {
    if (event.payload === 'drag-start') {
      animation.handle({ type: 'drag_start' });
      return;
    }

    if (event.payload === 'drag-end') {
      animation.handle({ type: 'drag_end' });
      settings = await loadSettings();
    }
  });
}

async function setupInputActivity(): Promise<void> {
  await listen<{ kind: 'key_press' | 'mouse_click' }>('input-activity', async (event) => {
    if (event.payload.kind === 'key_press') {
      animation.handle({ type: 'key_press' });
      settings.keyboardCount += 1;
    } else {
      animation.handle({ type: 'mouse_click' });
      settings.mouseCount += 1;
    }
    animation.handle({ type: 'activity_resume' });
    await persistSettings();
  });
}

async function setupTrayEvents(): Promise<void> {
  await listen('counters-reset', async () => {
    settings.keyboardCount = 0;
    settings.mouseCount = 0;
    await persistSettings();
  });

  await listen<CompanionSettings>('settings-updated', async (event) => {
    settings.forceClickThrough = event.payload.forceClickThrough;
    settings.keyboardCount = event.payload.keyboardCount;
    settings.mouseCount = event.payload.mouseCount;
    settings.scale = event.payload.scale;
    settings.opacity = event.payload.opacity;
    renderer.setOptions({ scale: settings.scale, opacity: settings.opacity });
    await persistSettings();
  });
}

function syncLocalAppearanceFromPresenceSettings(): void {
  const presenceSettings = loadLocalPresenceSettings();
  renderer.setSelfName(presenceSettings.displayName);
  void renderer.setSelfAvatarId(presenceSettings.avatarId);
}

function localSelfTransform(): StageTransform {
  return { x: settings.stageX, y: settings.stageY, scale: settings.stageScale };
}

async function handleSelfTransformChange(transform: StageTransform): Promise<void> {
  settings.stageX = transform.x;
  settings.stageY = transform.y;
  settings.stageScale = transform.scale;
  await persistSettings();

  if (currentRoomId !== undefined) {
    await multiplayerTransport
      .publishCompanionTransform(currentRoomId, transform)
      .catch((error) => console.error('Failed to publish companion transform', error));
  }
}

function setupMultiplayerCompanions(): void {
  multiplayerTransport.subscribe((snapshot) => {
    currentRoomId = snapshot.currentRoom?.roomId;
    renderer.setRemoteCompanions(deriveRemoteCompanions(snapshot));

    // The room's shared transform wins when present; otherwise keep the local
    // fallback so single-player still positions the companion. While editing,
    // the local user is authoritative — ignore echoes so they don't fight the
    // active drag.
    const shared = deriveSelfTransform(snapshot);
    if (shared && !renderer.isEditMode()) {
      renderer.setSelfTransform(shared);
    }
  });

  void multiplayerTransport.connect().catch((error) => {
    console.error('Failed to connect companion multiplayer transport', error);
  });
}

async function setupEditMode(): Promise<void> {
  await listen('toggle-edit-mode', async () => {
    editMode = !editMode;
    renderer.setEditMode(editMode);
    await invoke('set_edit_mode', { enabled: editMode }).catch((error) =>
      console.error('Failed to set edit mode', error),
    );
  });
}

async function bootstrap(): Promise<void> {
  settings = await loadSettings();
  renderer.setOptions({ scale: settings.scale, opacity: settings.opacity });
  renderer.onTransformChange = (transform) => {
    void handleSelfTransformChange(transform);
  };
  await renderer.init();
  renderer.resize();
  renderer.setSelfTransform(localSelfTransform());

  await invoke('show_companion');

  await setupDragEvents();
  await setupInputActivity();
  await setupTrayEvents();
  await setupEditMode();
  setupMultiplayerCompanions();
  syncLocalAppearanceFromPresenceSettings();

  window.addEventListener('storage', (event) => {
    if (event.key === 'desktop-companion.presence-settings.v1') {
      syncLocalAppearanceFromPresenceSettings();
    }
  });

  window.addEventListener('resize', () => {
    renderer.resize();
  });

  animate();
}

window.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch(console.error);
});
