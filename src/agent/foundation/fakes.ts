import type { InputState } from "../quietPolicy";
import type { Millis } from "../types";
import type {
  AnimationState,
  BubbleAction,
  Clock,
  InputObserver,
  Renderer,
  Tray,
  TrayItem,
} from "./ports";

export class FakeClock implements Clock {
  constructor(public t: Millis = 0) {}
  now(): Millis {
    return this.t;
  }
  advance(ms: Millis): void {
    this.t += ms;
  }
}

export class FakeInputObserver implements InputObserver {
  private resumeCbs: Array<() => void> = [];
  constructor(public state: InputState = { idleMs: 1000, isTyping: false }) {}
  getState(): InputState {
    return this.state;
  }
  onActivityResume(cb: () => void): void {
    this.resumeCbs.push(cb);
  }
  emitResume(): void {
    for (const cb of this.resumeCbs) cb();
  }
}

export class FakeRenderer implements Renderer {
  states: AnimationState[] = [];
  cueShown = false;
  bubble: { text: string; action: BubbleAction } | null = null;
  setAnimationState(state: AnimationState): void {
    this.states.push(state);
  }
  showCue(): void {
    this.cueShown = true;
  }
  hideCue(): void {
    this.cueShown = false;
  }
  showBubble(text: string, action: BubbleAction): void {
    this.bubble = { text, action };
  }
  hideBubble(): void {
    this.bubble = null;
  }
}

export class FakeTray implements Tray {
  items: TrayItem[] = [];
  setAgentMenu(items: TrayItem[]): void {
    this.items = items;
  }
  click(id: string): void {
    this.items.find((i) => i.id === id)?.onClick();
  }
}
