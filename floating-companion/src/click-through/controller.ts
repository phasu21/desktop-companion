import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';

export class ClickThroughController {
  private currentIgnored: boolean | null = null;

  async apply(shouldCapture: boolean): Promise<void> {
    const shouldIgnore = !shouldCapture;
    if (this.currentIgnored === shouldIgnore) {
      return;
    }

    const window = getCurrentWebviewWindow();
    await window.setIgnoreCursorEvents(shouldIgnore);
    this.currentIgnored = shouldIgnore;
  }

  reset(): void {
    this.currentIgnored = null;
  }
}
