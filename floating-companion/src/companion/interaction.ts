import type { StageTransform } from '../multiplayer/types';

export const SCALE_MIN = 0.1;
export const SCALE_MAX = 5;
const WHEEL_SCALE_STEP = 0.12;

export type DragMoveInput = {
  deltaX: number;
  deltaY: number;
  viewportWidth: number;
  viewportHeight: number;
};

export type WheelScaleInput = {
  deltaY: number;
  ctrlKey: boolean;
  metaKey: boolean;
};

export function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function clampScale(value: number): number {
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, value));
}

export function applyDragMove(transform: StageTransform, input: DragMoveInput): StageTransform {
  const viewportWidth = Math.max(1, input.viewportWidth);
  const viewportHeight = Math.max(1, input.viewportHeight);

  return {
    x: clampUnit(transform.x + input.deltaX / viewportWidth),
    y: clampUnit(transform.y + input.deltaY / viewportHeight),
    scale: transform.scale,
  };
}

export function shouldScaleFromWheelEvent(input: Pick<WheelScaleInput, 'ctrlKey' | 'metaKey'>): boolean {
  return input.ctrlKey || input.metaKey;
}

export function applyModifiedWheelScale(
  transform: StageTransform,
  input: WheelScaleInput,
): StageTransform {
  if (!shouldScaleFromWheelEvent(input)) {
    return transform;
  }

  const direction = Math.sign(input.deltaY);
  if (direction === 0) {
    return transform;
  }

  const nextScale = clampScale(transform.scale * (1 - direction * WHEEL_SCALE_STEP));
  return { ...transform, scale: nextScale };
}
