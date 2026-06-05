import type { Suggestion } from "../types";

/** The ONLY data the phraser may see — enforces the privacy boundary at the type level. */
export type PhraserInput = Pick<Suggestion, "kind" | "title" | "detail">;

export interface Voice {
  name: string;
}

export interface Phraser {
  phrase(input: PhraserInput, voice: Voice): Promise<string>;
}

export function toPhraserInput(s: Suggestion): PhraserInput {
  return { kind: s.kind, title: s.title, detail: s.detail };
}
