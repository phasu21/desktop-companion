import type { Phraser, PhraserInput, Voice } from "./phraser";

const TEMPLATES: Record<string, string[]> = {
  reminder: ["Don't forget: {title}", "Psst — {title}?", "Still on your list: {title}"],
  playlist: ["Feel like some music? {title}", "Maybe play {title}?"],
  video: ["New from a favorite: {title}", "Fresh upload: {title}"],
  _default: ["Hey — {title}", "Thought you'd want: {title}"],
};

/** Deterministic template selection so output is stable per input (no randomness). */
function pick(list: string[], seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return list[h % list.length]!;
}

export class TemplatePhraser implements Phraser {
  async phrase(input: PhraserInput, _voice: Voice): Promise<string> {
    const list = TEMPLATES[input.kind] ?? TEMPLATES._default!;
    return pick(list, input.kind + "|" + input.title).replace("{title}", input.title);
  }
}
