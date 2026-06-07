import { invoke } from '@tauri-apps/api/core';
import { AnimatedSprite, Application, Assets, Rectangle, Texture } from 'pixi.js';
import type { CompanionState } from '../animation/state';
import warriorIdleUrl from '../assets/warrior_idle.png';
import {
  type AlphaHitMask,
  containsAlphaPixel,
  splitSpriteSheetAlphaMasks,
} from '../hitbox/alphaMask';

export type RendererOptions = {
  scale: number;
  opacity: number;
};

type HitMaskDisplay = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const WARRIOR_IDLE_FRAME_WIDTH = 192;
const WARRIOR_IDLE_FRAME_HEIGHT = 192;
const WARRIOR_IDLE_FRAME_COUNT = 8;
const ALPHA_HIT_THRESHOLD = 16;
const BASE_FRAME_SCALE = 0.78;

export class CompanionRenderer {
  private app: Application | null = null;
  private sprite: AnimatedSprite | null = null;
  private masks: AlphaHitMask[] = [];
  private currentFrame = 0;
  private lastDisplay: HitMaskDisplay | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private options: RendererOptions,
  ) {}

  async init(): Promise<void> {
    this.app = new Application();
    await this.app.init({
      canvas: this.canvas,
      backgroundAlpha: 0,
      antialias: false,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      resizeTo: window,
    });

    const sheetTexture = await Assets.load<Texture>(warriorIdleUrl);
    const frameTextures = this.createFrameTextures(sheetTexture);
    this.masks = await this.loadAlphaMasks();

    this.sprite = new AnimatedSprite({
      textures: frameTextures,
      autoPlay: true,
      animationSpeed: 0.12,
      loop: true,
      onFrameChange: (frame) => {
        this.currentFrame = frame;
        this.updatePixiHitArea();
        this.syncHitMaskFrame(frame);
      },
    });

    this.sprite.anchor.set(0.5);
    this.sprite.eventMode = 'dynamic';
    this.updatePixiHitArea();
    this.app.stage.addChild(this.sprite);
    this.layoutSprite();
    this.syncHitMask();
  }

  setOptions(options: Partial<RendererOptions>): void {
    this.options = { ...this.options, ...options };
    this.layoutSprite();
    this.syncHitMask();
  }

  draw(state: CompanionState, time: number): void {
    if (!this.sprite) {
      return;
    }

    this.sprite.alpha = this.options.opacity;
    this.sprite.rotation = state === 'clicking' ? Math.sin(time * 12) * 0.04 : 0;
    this.sprite.tint = state === 'typing' ? 0xb9e7ff : 0xffffff;
  }

  resize(): void {
    this.app?.resize();
    this.layoutSprite();
    this.syncHitMask();
  }

  private createFrameTextures(sheetTexture: Texture): Texture[] {
    return Array.from({ length: WARRIOR_IDLE_FRAME_COUNT }, (_, frame) => {
      return new Texture({
        source: sheetTexture.source,
        frame: new Rectangle(
          frame * WARRIOR_IDLE_FRAME_WIDTH,
          0,
          WARRIOR_IDLE_FRAME_WIDTH,
          WARRIOR_IDLE_FRAME_HEIGHT,
        ),
      });
    });
  }

  private async loadAlphaMasks(): Promise<AlphaHitMask[]> {
    const imageData = await loadImageData(warriorIdleUrl);

    return splitSpriteSheetAlphaMasks(
      imageData.data,
      imageData.width,
      imageData.height,
      WARRIOR_IDLE_FRAME_WIDTH,
      WARRIOR_IDLE_FRAME_HEIGHT,
      WARRIOR_IDLE_FRAME_COUNT,
      ALPHA_HIT_THRESHOLD,
    );
  }

  private layoutSprite(): void {
    if (!this.sprite) {
      return;
    }

    const width = this.canvas.clientWidth || WARRIOR_IDLE_FRAME_WIDTH;
    const height = this.canvas.clientHeight || WARRIOR_IDLE_FRAME_HEIGHT;
    const displaySize = Math.min(width, height) * BASE_FRAME_SCALE * this.options.scale;

    this.sprite.position.set(width / 2, height / 2);
    this.sprite.width = displaySize;
    this.sprite.height = displaySize;
    this.lastDisplay = {
      x: this.sprite.position.x - displaySize / 2,
      y: this.sprite.position.y - displaySize / 2,
      width: displaySize,
      height: displaySize,
    };
  }

  private updatePixiHitArea(): void {
    if (!this.sprite || this.masks.length === 0) {
      return;
    }

    const mask = this.masks[this.currentFrame] ?? this.masks[0];
    this.sprite.hitArea = {
      contains: (x: number, y: number) => containsAlphaPixel(mask, x, y),
    };
  }

  private syncHitMask(): void {
    if (!this.lastDisplay || this.masks.length === 0) {
      return;
    }

    void invoke('update_hit_mask', {
      mask: {
        frameWidth: WARRIOR_IDLE_FRAME_WIDTH,
        frameHeight: WARRIOR_IDLE_FRAME_HEIGHT,
        frames: this.masks.map((mask) => Array.from(mask.data)),
        currentFrame: this.currentFrame,
        display: this.lastDisplay,
      },
    }).catch(console.error);
  }

  private syncHitMaskFrame(frame: number): void {
    void invoke('set_hit_mask_frame', { frame }).catch(console.error);
  }
}

async function loadImageData(url: string): Promise<ImageData> {
  const image = new Image();
  image.src = url;
  await image.decode();

  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create canvas context for sprite hit mask');
  }

  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
