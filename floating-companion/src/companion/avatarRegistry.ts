import barbarianUrl from '../assets/avatars/kaykit-adventurers/Barbarian.glb?url';
import knightUrl from '../assets/avatars/kaykit-adventurers/Knight.glb?url';
import mageUrl from '../assets/avatars/kaykit-adventurers/Mage.glb?url';
import rangerUrl from '../assets/avatars/kaykit-adventurers/Ranger.glb?url';
import rogueUrl from '../assets/avatars/kaykit-adventurers/Rogue.glb?url';
import rogueHoodedUrl from '../assets/avatars/kaykit-adventurers/Rogue_Hooded.glb?url';

export const DEFAULT_AVATAR_ID = 'knight';

export type AvatarId =
  | 'knight'
  | 'barbarian'
  | 'mage'
  | 'ranger'
  | 'rogue'
  | 'rogue_hooded';

export type AvatarDefinition = {
  id: AvatarId;
  label: string;
  modelUrl: string;
};

export const AVATARS: readonly AvatarDefinition[] = [
  { id: 'knight', label: 'Knight', modelUrl: knightUrl },
  { id: 'barbarian', label: 'Barbarian', modelUrl: barbarianUrl },
  { id: 'mage', label: 'Mage', modelUrl: mageUrl },
  { id: 'ranger', label: 'Ranger', modelUrl: rangerUrl },
  { id: 'rogue', label: 'Rogue', modelUrl: rogueUrl },
  { id: 'rogue_hooded', label: 'Rogue Hooded', modelUrl: rogueHoodedUrl },
] as const;

const AVATAR_IDS = new Set<string>(AVATARS.map((avatar) => avatar.id));

export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && AVATAR_IDS.has(value);
}

export function normalizeAvatarId(value: unknown): AvatarId {
  return isAvatarId(value) ? value : DEFAULT_AVATAR_ID;
}

export function avatarForId(value: unknown): AvatarDefinition {
  const id = normalizeAvatarId(value);
  return AVATARS.find((avatar) => avatar.id === id) ?? AVATARS[0];
}
