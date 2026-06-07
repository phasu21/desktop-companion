import { sanitizePresence } from '../presence/sanitize';
import type { LocalPresence, ManualPresenceOverrides, PresenceSettings, SharedPresence } from '../presence/types';
import type { MultiplayerTransport } from './types';

const PRESENCE_THROTTLE_MS = 3_000;

const defaultSettings: PresenceSettings = {
  shareAfk: true,
  shareFocusedApp: true,
  shareMusic: true,
  shareVideo: true,
  allowManualOverrides: true,
  allowEmotes: true,
};

function stableJson(value: unknown): string {
  return JSON.stringify(value, Object.keys(value as Record<string, unknown>).sort());
}

export class PresenceController {
  private roomId?: number;
  private localPresence: LocalPresence = {};
  private manualOverrides: ManualPresenceOverrides = {};
  private settings: PresenceSettings = defaultSettings;
  private lastPublishedAt = 0;
  private lastPublishedJson = '';
  private pendingPresence?: SharedPresence;

  constructor(
    private readonly transport: MultiplayerTransport,
    private readonly now: () => number = () => Date.now(),
  ) {}

  setRoomId(roomId: number | undefined): void {
    if (this.roomId === roomId) {
      return;
    }

    this.roomId = roomId;
    this.publish({ force: true });
  }

  setSettings(settings: PresenceSettings): void {
    if (stableJson(this.settings) === stableJson(settings)) {
      return;
    }

    this.settings = settings;
    this.publish({ force: true });
  }

  setLocalPresence(localPresence: LocalPresence): void {
    this.localPresence = localPresence;
    this.publish({ force: false });
  }

  setManualOverrides(manualOverrides: ManualPresenceOverrides): void {
    this.manualOverrides = manualOverrides;
    this.publish({ force: true });
  }

  flush(): void {
    if (!this.pendingPresence || !this.roomId) {
      return;
    }

    if (this.now() - this.lastPublishedAt >= PRESENCE_THROTTLE_MS) {
      this.publishPresence(this.pendingPresence);
      this.pendingPresence = undefined;
    }
  }

  private publish(options: { force: boolean }): void {
    if (!this.roomId) {
      return;
    }

    const shared = sanitizePresence(this.localPresence, this.settings, this.manualOverrides);
    const serialized = stableJson(shared);

    if (serialized === this.lastPublishedJson && !options.force) {
      return;
    }

    const changed = serialized !== this.lastPublishedJson;
    const canPublishNow = options.force || changed || this.now() - this.lastPublishedAt >= PRESENCE_THROTTLE_MS;
    if (!canPublishNow) {
      this.pendingPresence = shared;
      return;
    }

    this.publishPresence(shared);
  }

  private publishPresence(shared: SharedPresence): void {
    if (!this.roomId) {
      return;
    }

    this.lastPublishedAt = this.now();
    this.lastPublishedJson = stableJson(shared);
    void this.transport.publishPresence(this.roomId, shared);
  }
}
