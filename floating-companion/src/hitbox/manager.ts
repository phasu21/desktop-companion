import type { CircleRegion, HitboxConfig, HitboxInput, Point, RectRegion } from './types';

function distance(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function pointInRect(point: Point, region: RectRegion, padding: number): boolean {
  return (
    point.x >= region.x - padding &&
    point.x <= region.x + region.width + padding &&
    point.y >= region.y - padding &&
    point.y <= region.y + region.height + padding
  );
}

function pointInCircle(point: Point, region: CircleRegion, padding: number): boolean {
  return distance(point, { x: region.x, y: region.y }) <= region.radius + padding;
}

export class HitboxManager {
  private wasCapturing = false;

  constructor(private config: HitboxConfig) {}

  updateRegions(regions: HitboxConfig['regions']): void {
    this.config = { ...this.config, regions };
  }

  shouldCapture(input: HitboxInput): boolean {
    if (input.forceClickThrough && !input.isDragging) {
      this.wasCapturing = false;
      return false;
    }

    if (input.isDragging) {
      this.wasCapturing = true;
      return true;
    }

    const inside = this.isInside(input);
    if (inside) {
      this.wasCapturing = true;
      return true;
    }

    if (this.wasCapturing) {
      const insideWithHysteresis = this.isInside(input, this.config.leaveHysteresis);
      if (insideWithHysteresis) {
        return true;
      }
    }

    this.wasCapturing = false;
    return false;
  }

  private isInside(input: HitboxInput, extraPadding = 0): boolean {
    const padding = this.config.padding + extraPadding;
    const pointer = this.toLogicalPointer(input);

    return this.config.regions.some((region) => {
      const scaled =
        region.kind === 'circle'
          ? {
              kind: 'circle' as const,
              x: region.x,
              y: region.y,
              radius: region.radius * input.scale,
            }
          : {
              kind: 'rect' as const,
              x: region.x,
              y: region.y,
              width: region.width * input.scale,
              height: region.height * input.scale,
            };

      return scaled.kind === 'circle'
        ? pointInCircle(pointer, scaled, padding)
        : pointInRect(pointer, scaled, padding);
    });
  }

  private toLogicalPointer(input: HitboxInput): Point {
    const scaleFactor = input.devicePixelRatio || 1;
    return {
      x: input.pointer.x / scaleFactor,
      y: input.pointer.y / scaleFactor,
    };
  }
}
