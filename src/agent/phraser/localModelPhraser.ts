import type { Phraser, PhraserInput, Voice } from "./phraser";

/** Port over an on-device model runner (e.g. Ollama). Implementations live in the Tauri layer. */
export interface ModelClient {
  isAvailable(): Promise<boolean>;
  complete(prompt: string): Promise<string>;
}

function buildPrompt(input: PhraserInput, voice: Voice): string {
  // Only safe fields are interpolated. No activity/screen/keystroke data is available here.
  const detail = input.detail ? `\nDetail: ${input.detail}` : "";
  return [
    `You are ${voice.name}, a cute desktop pet. Write ONE short, friendly line (max 12 words)`,
    `suggesting the following to the user. No quotes, no emoji spam.`,
    `Kind: ${input.kind}\nTitle: ${input.title}${detail}`,
  ].join("\n");
}

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/)[0]!.trim();
}

export class LocalModelPhraser implements Phraser {
  constructor(
    private readonly client: ModelClient,
    private readonly fallback: Phraser,
  ) {}

  async phrase(input: PhraserInput, voice: Voice): Promise<string> {
    try {
      if (!(await this.client.isAvailable())) return this.fallback.phrase(input, voice);
      const out = await this.client.complete(buildPrompt(input, voice));
      const line = firstLine(out);
      return line.length > 0 ? line : this.fallback.phrase(input, voice);
    } catch {
      return this.fallback.phrase(input, voice);
    }
  }
}
