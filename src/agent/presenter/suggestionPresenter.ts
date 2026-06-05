import type { Renderer } from "../foundation/ports";
import type { InterruptionLevel } from "../settings";
import type { Suggestion } from "../types";

export interface PresentHandlers {
  onAccept(): void;
  onDismiss(): void;
  onSnooze(): void;
}

interface Active {
  suggestion: Suggestion;
  line: string;
  handlers: PresentHandlers;
}

export class SuggestionPresenter {
  private active: Active | null = null;

  constructor(
    private readonly renderer: Renderer,
    private readonly level: InterruptionLevel,
  ) {}

  present(suggestion: Suggestion, line: string, handlers: PresentHandlers): void {
    this.active = { suggestion, line, handlers };
    if (this.level === "chatty") {
      this.openBubble();
    } else {
      this.renderer.setAnimationState("has-suggestion");
      this.renderer.showCue();
    }
  }

  /** called by the UI when the user clicks the cued pet. */
  onCueClick(): void {
    if (this.active) this.openBubble();
  }

  /** open the most recent suggestion's bubble (used by the tray "open" action). */
  open(): void {
    if (this.active) this.openBubble();
  }

  dismiss(): void {
    if (!this.active) return;
    this.active.handlers.onDismiss();
    this.close();
  }

  private openBubble(): void {
    const a = this.active!;
    this.renderer.hideCue();
    this.renderer.setAnimationState("speaking");
    this.renderer.showBubble(a.line, {
      label: "Open",
      onInvoke: () => {
        a.handlers.onAccept();
        this.close();
      },
    });
  }

  private close(): void {
    this.renderer.hideBubble();
    this.renderer.setAnimationState("idle");
    this.active = null;
  }
}
