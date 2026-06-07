export type Point = { x: number; y: number };

export type RectRegion = {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
};

export type CircleRegion = {
  kind: 'circle';
  x: number;
  y: number;
  radius: number;
};

export type HitRegion = RectRegion | CircleRegion;

export type HitboxConfig = {
  regions: HitRegion[];
  padding: number;
  leaveHysteresis: number;
};

export type HitboxInput = {
  pointer: Point;
  windowSize: { width: number; height: number };
  scale: number;
  devicePixelRatio: number;
  isDragging: boolean;
  forceClickThrough: boolean;
};
