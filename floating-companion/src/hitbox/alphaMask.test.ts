import { describe, expect, it } from 'vitest';
import {
  containsAlphaPixel,
  createAlphaHitMaskFromRgba,
  splitSpriteSheetAlphaMasks,
} from './alphaMask';

describe('alpha hit masks', () => {
  it('marks only pixels at or above the alpha threshold as hittable', () => {
    const rgba = new Uint8Array([
      0, 0, 0, 0,
      0, 0, 0, 15,
      0, 0, 0, 16,
      0, 0, 0, 255,
    ]);

    const mask = createAlphaHitMaskFromRgba(rgba, 2, 2, 16);

    expect(containsAlphaPixel(mask, 0, 0)).toBe(false);
    expect(containsAlphaPixel(mask, 1, 0)).toBe(false);
    expect(containsAlphaPixel(mask, 0, 1)).toBe(true);
    expect(containsAlphaPixel(mask, 1, 1)).toBe(true);
  });

  it('treats out-of-bounds coordinates as transparent', () => {
    const mask = createAlphaHitMaskFromRgba(new Uint8Array([0, 0, 0, 255]), 1, 1, 1);

    expect(containsAlphaPixel(mask, -1, 0)).toBe(false);
    expect(containsAlphaPixel(mask, 0, -1)).toBe(false);
    expect(containsAlphaPixel(mask, 1, 0)).toBe(false);
    expect(containsAlphaPixel(mask, 0, 1)).toBe(false);
  });

  it('splits a horizontal sprite sheet into per-frame masks', () => {
    const transparent = [0, 0, 0, 0] as const;
    const opaque = [0, 0, 0, 255] as const;
    const rgba = new Uint8Array([
      ...transparent,
      ...opaque,
      ...opaque,
      ...transparent,
    ]);

    const [first, second] = splitSpriteSheetAlphaMasks(rgba, 4, 1, 2, 1, 2, 1);

    expect(containsAlphaPixel(first, 0, 0)).toBe(false);
    expect(containsAlphaPixel(first, 1, 0)).toBe(true);
    expect(containsAlphaPixel(second, 0, 0)).toBe(true);
    expect(containsAlphaPixel(second, 1, 0)).toBe(false);
  });
});
