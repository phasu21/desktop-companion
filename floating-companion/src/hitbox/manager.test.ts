import { describe, expect, it } from 'vitest';
import { HitboxManager } from './manager';

const baseConfig = {
  regions: [{ kind: 'circle' as const, x: 150, y: 150, radius: 70 }],
  padding: 8,
  leaveHysteresis: 12,
};

function input(
  x: number,
  y: number,
  overrides: Partial<Parameters<typeof HitboxManager.prototype.shouldCapture>[0]> = {},
) {
  return {
    pointer: { x, y },
    windowSize: { width: 300, height: 300 },
    scale: 1,
    devicePixelRatio: 1,
    isDragging: false,
    forceClickThrough: false,
    ...overrides,
  };
}

describe('HitboxManager', () => {
  it('captures pointer inside the region', () => {
    const manager = new HitboxManager(baseConfig);
    expect(manager.shouldCapture(input(150, 150))).toBe(true);
  });

  it('passes through pointer outside the region', () => {
    const manager = new HitboxManager(baseConfig);
    expect(manager.shouldCapture(input(10, 10))).toBe(false);
  });

  it('applies padding at the edge', () => {
    const manager = new HitboxManager(baseConfig);
    // Just outside raw radius (70) but inside padded radius (78)
    expect(manager.shouldCapture(input(150 + 75, 150))).toBe(true);
  });

  it('applies leave hysteresis after capture', () => {
    const manager = new HitboxManager(baseConfig);
    manager.shouldCapture(input(150, 150));
    // Outside padded radius but within hysteresis band
    expect(manager.shouldCapture(input(150 + 85, 150))).toBe(true);
    // Far outside should release
    expect(manager.shouldCapture(input(10, 10))).toBe(false);
  });

  it('forces capture while dragging', () => {
    const manager = new HitboxManager(baseConfig);
    expect(manager.shouldCapture(input(10, 10, { isDragging: true }))).toBe(true);
  });

  it('forces pass-through when click-through mode is enabled', () => {
    const manager = new HitboxManager(baseConfig);
    expect(manager.shouldCapture(input(150, 150, { forceClickThrough: true }))).toBe(false);
  });

  it('scales regions with companion scale', () => {
    const inside = new HitboxManager(baseConfig);
    expect(inside.shouldCapture(input(150, 150, { scale: 2 }))).toBe(true);

    const outside = new HitboxManager(baseConfig);
    // radius 70 * scale 2 = 140; well outside padded + hysteresis band
    expect(outside.shouldCapture(input(150 + 200, 150, { scale: 2 }))).toBe(false);
  });

  it('handles high-DPI physical coordinates', () => {
    const manager = new HitboxManager(baseConfig);
    expect(
      manager.shouldCapture(
        input(300, 300, { devicePixelRatio: 2, windowSize: { width: 600, height: 600 } }),
      ),
    ).toBe(true);
  });

  it('supports rectangular regions', () => {
    const manager = new HitboxManager({
      regions: [{ kind: 'rect', x: 100, y: 100, width: 40, height: 40 }],
      padding: 0,
      leaveHysteresis: 0,
    });
    expect(manager.shouldCapture(input(120, 120))).toBe(true);
    expect(manager.shouldCapture(input(90, 90))).toBe(false);
  });
});
