import type { AnimationClip } from 'three';
import type { CompanionState } from '../animation/state';
import generalAnimationsUrl from '../assets/avatars/kaykit-adventurers/animations/Rig_Medium_General.glb?url';
import movementAnimationsUrl from '../assets/avatars/kaykit-adventurers/animations/Rig_Medium_MovementBasic.glb?url';

export const KAYKIT_ANIMATION_URLS = [generalAnimationsUrl, movementAnimationsUrl] as const;

const STATE_CLIP_NAMES: Record<CompanionState, string> = {
  idle: 'Idle_A',
  typing: 'Interact',
  clicking: 'Hit_A',
  dragging: 'Walking_A',
  sleeping: 'Idle_B',
  waking: 'Spawn_Ground',
};

export function clipNameForCompanionState(state: CompanionState): string {
  return STATE_CLIP_NAMES[state];
}

export function findClipForCompanionState(
  clips: readonly AnimationClip[],
  state: CompanionState,
): AnimationClip | undefined {
  const preferredName = clipNameForCompanionState(state);
  return clips.find((clip) => clip.name === preferredName) ?? clips.find((clip) => clip.name === 'Idle_A');
}
