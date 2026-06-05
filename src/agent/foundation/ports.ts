import type { Millis } from "../types";
import type { InputState } from "../quietPolicy";

export interface Clock {
  now(): Millis;
}

/** Normalized, privacy-preserving events from the PRD's input observer. */
export type NormalizedEventType =
  | "key-press"
  | "mouse-click"
  | "pointer-move"
  | "idle"
  | "activity-resume";

export interface InputObserver {
  getState(): InputState;
  /** fires when the user returns from idle — the natural moment to speak. */
  onActivityResume(cb: () => void): void;
}

export type AnimationState =
  | "idle"
  | "typing"
  | "clicking"
  | "dragging"
  | "sleeping"
  | "waking"
  | "has-suggestion"
  | "speaking";

export interface BubbleAction {
  label: string;
  onInvoke(): void;
}

export interface Renderer {
  setAnimationState(state: AnimationState): void;
  showCue(): void;
  hideCue(): void;
  showBubble(text: string, action: BubbleAction): void;
  hideBubble(): void;
}

export interface TrayItem {
  id: string;
  label: string;
  onClick(): void;
}

export interface Tray {
  setAgentMenu(items: TrayItem[]): void;
}
