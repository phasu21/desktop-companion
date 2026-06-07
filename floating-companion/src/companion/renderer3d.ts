import { invoke } from '@tauri-apps/api/core';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CompanionState } from '../animation/state';
import type { StageTransform } from '../multiplayer/types';
import { DEFAULT_AVATAR_ID, avatarForId, normalizeAvatarId, type AvatarId } from './avatarRegistry';
import {
  applyDragMove,
  applyModifiedWheelScale,
  clampScale,
  clampUnit,
  shouldScaleFromWheelEvent,
} from './interaction';
import {
  KAYKIT_ANIMATION_URLS,
  findClipForCompanionState,
} from './kaykitAnimations';
import { DEFAULT_STAGE_TRANSFORM, type RemoteCompanion } from './remoteCompanions';

export type RendererOptions = {
  scale: number;
  opacity: number;
};

export type TransformChangeListener = (transform: StageTransform) => void;

// Dynamic hitbox tuning. The mask now spans the whole fullscreen stage and
// covers every companion (self + remotes), so click-through is accurate across
// the screen. 192 trades a little edge crispness for IPC volume at fullscreen.
const MASK_LONG_EDGE = 192;
const ALPHA_HIT_THRESHOLD = 16;
const MASK_UPDATE_EVERY = 4; // sync the mask every N rendered frames (~15Hz)

// Stage world units: the orthographic frustum frames a world of height 2
// (top=+1, bottom=-1) and width 2*aspect, so normalized [0,1] maps linearly.
const STAGE_HALF_HEIGHT = 1;
// Intrinsic height of a built companion is ~1.85 world units; this base scale
// makes a companion at transform.scale=1 occupy ~1/4 of the stage height.
const COMPANION_BASE_SCALE = 0.28;
// Half the intrinsic (centered) companion height in local units, used to anchor
// the name label just above each companion.
const COMPANION_HALF_HEIGHT = 0.95;

const SELF_LABEL_COLOR = '#4f8cff';

const TRANSFORM_PUBLISH_INTERVAL_MS = 60;

type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLES: ReadonlyArray<{ id: HandleId; nx: number; ny: number; cursor: string }> = [
  { id: 'nw', nx: 0, ny: 0, cursor: 'nwse-resize' },
  { id: 'n', nx: 0.5, ny: 0, cursor: 'ns-resize' },
  { id: 'ne', nx: 1, ny: 0, cursor: 'nesw-resize' },
  { id: 'e', nx: 1, ny: 0.5, cursor: 'ew-resize' },
  { id: 'se', nx: 1, ny: 1, cursor: 'nwse-resize' },
  { id: 's', nx: 0.5, ny: 1, cursor: 'ns-resize' },
  { id: 'sw', nx: 0, ny: 1, cursor: 'nesw-resize' },
  { id: 'w', nx: 0, ny: 0.5, cursor: 'ew-resize' },
];

/**
 * Stage renderer: three.js drawing to a transparent fullscreen overlay. Every
 * room companion (self + remotes) is placed at its shared normalized transform
 * so the layout is identical for the whole room. The local companion can be
 * moved/scaled in an edit mode via Photoshop-style handles, broadcasting live.
 *
 * Click hitbox is pixel-accurate: each frame the whole stage is rendered to a
 * small offscreen target, its alpha read back, thresholded into a mask, and
 * pushed to the Rust `update_hit_mask` pipeline.
 */
export class CompanionRenderer {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.OrthographicCamera | null = null;
  private subject: THREE.Object3D | null = null; // inner self avatar (animated)
  private selfHolder: THREE.Group | null = null; // positions/scales the self avatar
  private remoteGroup: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private animationClips: THREE.AnimationClip[] = [];
  private actions = new Map<string, THREE.AnimationAction>();
  private activeActionName: string | undefined;
  private lastAnimationState: CompanionState | undefined;
  private subjectUsesPrimitive = false;
  private selfAvatarId: AvatarId = DEFAULT_AVATAR_ID;
  private remoteCompanions: RemoteCompanion[] = [];
  private selfTransform: StageTransform = { ...DEFAULT_STAGE_TRANSFORM };

  // Name labels (DOM, projected above each companion every frame).
  private labelsContainer: HTMLDivElement | null = null;
  private selfLabelEl: HTMLDivElement | null = null;
  private selfName = '';
  private remoteLabels: Array<{ el: HTMLDivElement; holder: THREE.Object3D }> = [];
  private readonly projectVec = new THREE.Vector3();

  /** Notified when the local companion's transform changes via editing. */
  onTransformChange: TransformChangeListener | null = null;

  // Offscreen target + buffers for the dynamic alpha-mask hitbox.
  private maskTarget: THREE.WebGLRenderTarget | null = null;
  private maskWidth = 0;
  private maskHeight = 0;
  private rgbaBuffer = new Uint8Array(0); // raw readback (bottom-up RGBA)
  private maskData = new Uint8Array(0); // thresholded 0/1, top-down
  private frameCount = 0;

  // Edit-mode DOM overlay (bounding box + handles).
  private editMode = false;
  private overlay: HTMLDivElement | null = null;
  private boxEl: HTMLDivElement | null = null;
  private handleEls = new Map<HandleId, HTMLDivElement>();
  private drag: {
    mode: 'move' | 'scale';
    startPointerX: number;
    startPointerY: number;
    startTransform: StageTransform;
    startCenterX: number; // screen px, for scale
    startCenterY: number;
    startDist: number;
  } | null = null;
  private lastPublish = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private options: RendererOptions,
  ) {}

  async init(): Promise<void> {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
    });
    this.renderer.setClearColor(0x000000, 0); // fully transparent window
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);

    this.scene = new THREE.Scene();

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    this.camera.position.set(0, 0, 10);
    this.camera.lookAt(0, 0, 0);

    const ambient = new THREE.AmbientLight(0xffffff, 0.9);
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(2, 4, 5);
    const rim = new THREE.DirectionalLight(0x99ccff, 0.6);
    rim.position.set(-3, 1, -2);
    this.scene.add(ambient, key, rim);

    this.animationClips = await this.loadKayKitAnimationClips();
    this.subject = await this.loadSelfAvatar(this.selfAvatarId);
    this.selfHolder = new THREE.Group();
    this.selfHolder.add(this.subject);
    this.scene.add(this.selfHolder);

    this.remoteGroup = new THREE.Group();
    this.scene.add(this.remoteGroup);

    this.createLabels();
    this.createEditOverlay();
    this.setupDirectManipulation();
    this.resize();
    this.applySelfTransform();
  }

  setOptions(options: Partial<RendererOptions>): void {
    this.options = { ...this.options, ...options };
    this.applyOpacity();
    this.resize();
  }

  setRemoteCompanions(companions: RemoteCompanion[]): void {
    this.remoteCompanions = companions;
    void this.rebuildRemoteCompanions();
  }

  async setSelfAvatarId(avatarId: string | undefined): Promise<void> {
    const nextAvatarId = normalizeAvatarId(avatarId);
    if (nextAvatarId === this.selfAvatarId) {
      return;
    }

    this.selfAvatarId = nextAvatarId;
    if (!this.selfHolder) {
      return;
    }

    const nextSubject = await this.loadSelfAvatar(nextAvatarId);
    if (this.subject) {
      this.selfHolder.remove(this.subject);
    }
    this.subject = nextSubject;
    this.selfHolder.add(nextSubject);
    this.applySelfTransform();
  }

  /** Set the local companion's transform (from the room sync or local settings). */
  setSelfTransform(transform: StageTransform): void {
    this.selfTransform = {
      x: clampUnit(transform.x),
      y: clampUnit(transform.y),
      scale: clampScale(transform.scale),
    };
    this.applySelfTransform();
  }

  getSelfTransform(): StageTransform {
    return { ...this.selfTransform };
  }

  /** Set the local companion's display name shown on its stage label. */
  setSelfName(name: string): void {
    this.selfName = name;
    if (this.selfLabelEl) {
      this.selfLabelEl.textContent = name;
      this.selfLabelEl.style.display = name ? 'block' : 'none';
    }
  }

  setEditMode(enabled: boolean): void {
    this.editMode = enabled;
    if (this.overlay) {
      this.overlay.style.display = enabled ? 'block' : 'none';
    }
    if (!enabled) {
      this.drag = null;
    }
  }

  isEditMode(): boolean {
    return this.editMode;
  }

  draw(state: CompanionState, time: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.subject) {
      return;
    }

    this.mixer?.update(1 / 60);
    this.applyAnimationState(state);

    const spin = this.editMode ? 0 : time * 0.6;

    if (this.subjectUsesPrimitive) {
      this.subject.rotation.y = spin;
      this.subject.rotation.z = state === 'clicking' ? Math.sin(time * 12) * 0.08 : 0;
      this.subject.rotation.x = state === 'dragging' && !this.editMode ? 0.2 : 0;

      const tint = state === 'typing' ? 0xb9e7ff : 0xffffff;
      this.tintSubject(this.subject, tint, state === 'typing' ? 0x16323f : 0x000000);
    } else {
      this.subject.rotation.y = this.editMode ? 0 : Math.sin(time * 0.8) * 0.12;
      this.subject.rotation.z = state === 'clicking' ? Math.sin(time * 12) * 0.08 : 0;
      this.subject.rotation.x = state === 'dragging' && !this.editMode ? 0.18 : 0;
      const baseY = typeof this.subject.userData.baseY === 'number' ? this.subject.userData.baseY : 0;
      const typingBounce = state === 'typing' ? Math.sin(time * 18) * 0.035 : 0;
      const sleepOffset = state === 'sleeping' ? -0.08 : 0;
      this.subject.position.y = baseY + typingBounce + sleepOffset;
    }

    this.remoteGroup?.children.forEach((remote, index) => {
      remote.rotation.y = -spin * 0.55 + index * 0.45;
      remote.rotation.z = Math.sin(time * 1.8 + index) * 0.03;
    });

    this.renderer.render(this.scene, this.camera);

    this.updateLabels();
    if (this.editMode) {
      this.updateEditHandles();
    }

    this.frameCount += 1;
    if (this.frameCount % MASK_UPDATE_EVERY === 0) {
      this.syncHitMask();
    }
  }

  private tintSubject(subject: THREE.Object3D, color: number, emissive: number): void {
    subject.traverse((obj: THREE.Object3D) => {
      const mesh = obj as THREE.Mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (mat && 'emissive' in mat) {
        mat.emissive = new THREE.Color(emissive);
        mat.color = new THREE.Color(color);
      }
    });
  }

  resize(): void {
    if (!this.renderer || !this.camera) {
      return;
    }

    const width = this.canvas.clientWidth || window.innerWidth || 300;
    const height = this.canvas.clientHeight || window.innerHeight || 300;
    this.renderer.setSize(width, height, false);

    // Frame the full stage: world height 2, width scales with aspect so the
    // normalized [0,1] mapping is uniform. No global zoom — scale is per
    // companion via its transform.
    const aspect = width / height;
    this.camera.left = -STAGE_HALF_HEIGHT * aspect;
    this.camera.right = STAGE_HALF_HEIGHT * aspect;
    this.camera.top = STAGE_HALF_HEIGHT;
    this.camera.bottom = -STAGE_HALF_HEIGHT;
    this.camera.updateProjectionMatrix();

    this.resizeMaskTarget(width, height);
    this.applySelfTransform();
    this.rebuildRemoteCompanions();
  }

  /** Map a normalized stage position (0..1, origin top-left) to world coords. */
  private stageToWorld(nx: number, ny: number): { x: number; y: number } {
    const aspect = this.camera ? (this.camera.right - this.camera.left) / 2 : 1;
    return {
      x: (nx - 0.5) * 2 * aspect,
      y: (0.5 - ny) * 2 * STAGE_HALF_HEIGHT,
    };
  }

  private applyTransformToHolder(holder: THREE.Object3D, transform: StageTransform): void {
    const world = this.stageToWorld(transform.x, transform.y);
    // Nudge z by vertical position so lower (closer) companions draw in front.
    holder.position.set(world.x, world.y, transform.y * 0.1);
    holder.scale.setScalar(COMPANION_BASE_SCALE * transform.scale);
  }

  private applySelfTransform(): void {
    if (this.selfHolder) {
      this.applyTransformToHolder(this.selfHolder, this.selfTransform);
    }
  }

  private resizeMaskTarget(canvasWidth: number, canvasHeight: number): void {
    const aspect = canvasWidth / canvasHeight;
    const maskWidth =
      aspect >= 1 ? MASK_LONG_EDGE : Math.max(1, Math.round(MASK_LONG_EDGE * aspect));
    const maskHeight =
      aspect >= 1 ? Math.max(1, Math.round(MASK_LONG_EDGE / aspect)) : MASK_LONG_EDGE;

    if (maskWidth === this.maskWidth && maskHeight === this.maskHeight && this.maskTarget) {
      return;
    }

    this.maskTarget?.dispose();
    this.maskTarget = new THREE.WebGLRenderTarget(maskWidth, maskHeight, {
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.maskWidth = maskWidth;
    this.maskHeight = maskHeight;
    this.rgbaBuffer = new Uint8Array(maskWidth * maskHeight * 4);
    this.maskData = new Uint8Array(maskWidth * maskHeight);
  }

  /**
   * Render the whole stage (every companion) to the offscreen target, read back
   * its alpha, threshold it, and push it to the Rust hit-mask state so clicks
   * land on any companion's silhouette and pass through empty desktop.
   */
  private syncHitMask(): void {
    if (!this.renderer || !this.scene || !this.camera || !this.maskTarget) {
      return;
    }

    const mw = this.maskWidth;
    const mh = this.maskHeight;

    this.renderer.setRenderTarget(this.maskTarget);
    this.renderer.render(this.scene, this.camera);
    this.renderer.readRenderTargetPixels(this.maskTarget, 0, 0, mw, mh, this.rgbaBuffer);
    this.renderer.setRenderTarget(null);

    // readRenderTargetPixels returns rows bottom-up; flip Y so mask row 0 is the
    // top of the screen, matching the cursor's top-down logical coordinates.
    for (let y = 0; y < mh; y += 1) {
      const srcRow = (mh - 1 - y) * mw;
      const dstRow = y * mw;
      for (let x = 0; x < mw; x += 1) {
        const alpha = this.rgbaBuffer[(srcRow + x) * 4 + 3];
        this.maskData[dstRow + x] = alpha >= ALPHA_HIT_THRESHOLD ? 1 : 0;
      }
    }

    void invoke('update_hit_mask', {
      mask: {
        frameWidth: mw,
        frameHeight: mh,
        frames: [Array.from(this.maskData)],
        currentFrame: 0,
        display: {
          x: 0,
          y: 0,
          width: this.canvas.clientWidth || window.innerWidth || 300,
          height: this.canvas.clientHeight || window.innerHeight || 300,
        },
      },
    }).catch(console.error);
  }

  private async buildSubject(): Promise<THREE.Object3D> {
    this.subjectUsesPrimitive = true;
    return this.buildCompanionPrimitive(0xffffff);
  }

  private buildCompanionPrimitive(color: THREE.ColorRepresentation): THREE.Object3D {
    const group = new THREE.Group();

    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.1 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 0.7, 8, 24), bodyMat);
    body.position.y = -0.1;

    const headMat = new THREE.MeshStandardMaterial({ color: 0xffd9b3, roughness: 0.5 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 32, 32), headMat);
    head.position.y = 0.75;

    group.add(body, head);

    // Center geometry at the group origin so rotation spins the companion in
    // place and placement/handles use the visual center.
    const box = new THREE.Box3().setFromObject(group);
    const center = new THREE.Vector3();
    box.getCenter(center);
    group.children.forEach((child) => child.position.sub(center));

    return group;
  }

  private async rebuildRemoteCompanions(): Promise<void> {
    if (!this.remoteGroup) {
      return;
    }

    this.remoteGroup.clear();
    this.clearRemoteLabels();

    for (const companion of this.remoteCompanions) {
      const holder = new THREE.Group();
      holder.add(await this.loadRemoteAvatar(companion));
      this.applyTransformToHolder(holder, companion.transform);
      holder.userData.identity = companion.identity;
      holder.userData.displayName = companion.displayName;
      this.remoteGroup?.add(holder);

      const label = this.createLabelEl(companion.displayName, companion.avatarColor);
      this.labelsContainer?.appendChild(label);
      this.remoteLabels.push({ el: label, holder });
    }
  }

  private async loadSelfAvatar(avatarId: AvatarId): Promise<THREE.Object3D> {
    this.mixer = null;
    this.actions.clear();
    this.activeActionName = undefined;
    this.lastAnimationState = undefined;
    this.subjectUsesPrimitive = false;

    try {
      const root = await this.loadGlb(avatarForId(avatarId).modelUrl);
      this.mixer = new THREE.AnimationMixer(root);
      this.createActionsForSubject(root);
      return root;
    } catch (error) {
      console.error('Failed to load self avatar GLB, falling back to primitive', error);
      return this.buildSubject();
    }
  }

  private async loadRemoteAvatar(companion: RemoteCompanion): Promise<THREE.Object3D> {
    try {
      return await this.loadGlb(avatarForId(companion.avatarId).modelUrl);
    } catch (error) {
      console.error('Failed to load remote avatar GLB, falling back to primitive', error);
      return this.buildCompanionPrimitive(companion.avatarColor);
    }
  }

  private async loadGlb(url: string): Promise<THREE.Object3D> {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene;

    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const targetHeight = STAGE_HALF_HEIGHT * 1.8;
    const scale = targetHeight / (size.y || 1);
    root.scale.setScalar(scale);
    root.position.sub(center.multiplyScalar(scale));
    root.userData.baseY = root.position.y;

    return root;
  }

  private async loadKayKitAnimationClips(): Promise<THREE.AnimationClip[]> {
    const loader = new GLTFLoader();
    const clips: THREE.AnimationClip[] = [];

    for (const url of KAYKIT_ANIMATION_URLS) {
      try {
        const gltf = await loader.loadAsync(url);
        clips.push(...gltf.animations);
      } catch (error) {
        console.error('Failed to load KayKit animation pack', url, error);
      }
    }

    return clips;
  }

  private createActionsForSubject(root: THREE.Object3D): void {
    if (!this.mixer) {
      return;
    }

    for (const clip of this.animationClips) {
      const action = this.mixer.clipAction(clip, root);
      action.enabled = true;
      this.actions.set(clip.name, action);
    }
  }

  private applyAnimationState(state: CompanionState): void {
    if (!this.mixer || this.actions.size === 0 || state === this.lastAnimationState) {
      this.lastAnimationState = state;
      return;
    }

    const clip = findClipForCompanionState(this.animationClips, state);
    const nextAction = clip ? this.actions.get(clip.name) : undefined;
    if (!clip || !nextAction || clip.name === this.activeActionName) {
      this.lastAnimationState = state;
      return;
    }

    const previousAction = this.activeActionName ? this.actions.get(this.activeActionName) : undefined;
    nextAction.reset().fadeIn(previousAction ? 0.18 : 0).play();
    previousAction?.fadeOut(0.18);
    this.activeActionName = clip.name;
    this.lastAnimationState = state;
  }

  private applyOpacity(): void {
    this.canvas.style.opacity = String(this.options.opacity);
  }

  // ---- Name labels ---------------------------------------------------------

  private createLabels(): void {
    const container = document.createElement('div');
    container.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9998;';
    document.body.appendChild(container);
    this.labelsContainer = container;

    this.selfLabelEl = this.createLabelEl(this.selfName, SELF_LABEL_COLOR);
    this.selfLabelEl.style.display = this.selfName ? 'block' : 'none';
    container.appendChild(this.selfLabelEl);
  }

  private createLabelEl(text: string, accent: string): HTMLDivElement {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText =
      'position:absolute;transform:translate(-50%,-100%);padding:2px 7px;border-radius:7px;' +
      'font:600 12px/1.2 system-ui,-apple-system,sans-serif;color:#fff;white-space:nowrap;' +
      'background:rgba(15,20,30,0.62);pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,0.6);' +
      `border-bottom:2px solid ${accent};box-sizing:border-box;`;
    return el;
  }

  private clearRemoteLabels(): void {
    for (const { el } of this.remoteLabels) {
      el.remove();
    }
    this.remoteLabels = [];
  }

  private updateLabels(): void {
    if (!this.labelsContainer || !this.camera) {
      return;
    }

    if (this.selfHolder && this.selfLabelEl && this.selfName) {
      this.positionLabel(this.selfLabelEl, this.selfHolder);
    }

    for (const { el, holder } of this.remoteLabels) {
      this.positionLabel(el, holder);
    }
  }

  private positionLabel(el: HTMLDivElement, holder: THREE.Object3D): void {
    if (!this.camera) {
      return;
    }

    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const topY = holder.position.y + COMPANION_HALF_HEIGHT * holder.scale.y;
    this.projectVec.set(holder.position.x, topY, holder.position.z).project(this.camera);

    const sx = (this.projectVec.x * 0.5 + 0.5) * width;
    const sy = (-this.projectVec.y * 0.5 + 0.5) * height;
    el.style.left = `${sx}px`;
    el.style.top = `${sy - 6}px`;
  }

  // ---- Edit-mode handles (Photoshop-style bounding box) --------------------

  private createEditOverlay(): void {
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:9999;display:none;';

    const box = document.createElement('div');
    box.style.cssText =
      'position:absolute;border:1.5px solid #4f8cff;box-shadow:0 0 0 1px rgba(0,0,0,0.4);' +
      'pointer-events:auto;cursor:move;box-sizing:border-box;';
    box.addEventListener('pointerdown', (event) => this.beginDrag(event, 'move'));
    overlay.appendChild(box);

    for (const handle of HANDLES) {
      const el = document.createElement('div');
      el.style.cssText =
        'position:absolute;width:11px;height:11px;margin:-6px 0 0 -6px;background:#fff;' +
        `border:1.5px solid #4f8cff;border-radius:2px;pointer-events:auto;cursor:${handle.cursor};` +
        'box-sizing:border-box;';
      el.addEventListener('pointerdown', (event) => this.beginDrag(event, 'scale'));
      this.handleEls.set(handle.id, el);
      overlay.appendChild(el);
    }

    document.body.appendChild(overlay);
    this.overlay = overlay;
    this.boxEl = box;

    window.addEventListener('pointermove', (event) => this.onDragMove(event));
    window.addEventListener('pointerup', () => this.endDrag());
  }

  private setupDirectManipulation(): void {
    this.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.isPointerOverSelf(event.clientX, event.clientY)) {
        return;
      }
      this.beginDrag(event, 'move', true);
    });

    this.canvas.addEventListener(
      'wheel',
      (event) => {
        if (
          !shouldScaleFromWheelEvent(event) ||
          !this.isPointerOverSelf(event.clientX, event.clientY)
        ) {
          return;
        }

        event.preventDefault();
        this.selfTransform = applyModifiedWheelScale(this.selfTransform, event);
        this.applySelfTransform();
        this.publishTransform(true);
      },
      { passive: false },
    );
  }

  /** Screen-space (CSS px) bounding rect of the self companion. */
  private selfScreenRect(): { left: number; top: number; right: number; bottom: number } | null {
    if (!this.selfHolder || !this.camera) {
      return null;
    }

    const box = new THREE.Box3().setFromObject(this.selfHolder);
    if (box.isEmpty()) {
      return null;
    }

    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const corners = [
      new THREE.Vector3(box.min.x, box.min.y, box.min.z),
      new THREE.Vector3(box.max.x, box.min.y, box.min.z),
      new THREE.Vector3(box.min.x, box.max.y, box.min.z),
      new THREE.Vector3(box.max.x, box.max.y, box.min.z),
    ];

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const corner of corners) {
      const ndc = corner.project(this.camera);
      const sx = (ndc.x * 0.5 + 0.5) * width;
      const sy = (-ndc.y * 0.5 + 0.5) * height;
      left = Math.min(left, sx);
      right = Math.max(right, sx);
      top = Math.min(top, sy);
      bottom = Math.max(bottom, sy);
    }

    return { left, top, right, bottom };
  }

  private updateEditHandles(): void {
    if (!this.boxEl || !this.overlay) {
      return;
    }

    const rect = this.selfScreenRect();
    if (!rect) {
      return;
    }

    const w = rect.right - rect.left;
    const h = rect.bottom - rect.top;
    this.boxEl.style.left = `${rect.left}px`;
    this.boxEl.style.top = `${rect.top}px`;
    this.boxEl.style.width = `${w}px`;
    this.boxEl.style.height = `${h}px`;

    for (const handle of HANDLES) {
      const el = this.handleEls.get(handle.id);
      if (!el) {
        continue;
      }
      el.style.left = `${rect.left + handle.nx * w}px`;
      el.style.top = `${rect.top + handle.ny * h}px`;
    }
  }

  private isPointerOverSelf(clientX: number, clientY: number): boolean {
    const rect = this.selfScreenRect();
    if (!rect) {
      return false;
    }

    return (
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    );
  }

  private beginDrag(event: PointerEvent, mode: 'move' | 'scale', direct = false): void {
    if (!direct && !this.editMode) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    const rect = this.selfScreenRect();
    const centerX = rect ? (rect.left + rect.right) / 2 : event.clientX;
    const centerY = rect ? (rect.top + rect.bottom) / 2 : event.clientY;
    const dx = event.clientX - centerX;
    const dy = event.clientY - centerY;

    this.drag = {
      mode,
      startPointerX: event.clientX,
      startPointerY: event.clientY,
      startTransform: { ...this.selfTransform },
      startCenterX: centerX,
      startCenterY: centerY,
      startDist: Math.max(1, Math.hypot(dx, dy)),
    };
  }

  private onDragMove(event: PointerEvent): void {
    if (!this.drag) {
      return;
    }

    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const start = this.drag.startTransform;

    if (this.drag.mode === 'move') {
      this.selfTransform = applyDragMove(start, {
        deltaX: event.clientX - this.drag.startPointerX,
        deltaY: event.clientY - this.drag.startPointerY,
        viewportWidth: width,
        viewportHeight: height,
      });
    } else {
      const dx = event.clientX - this.drag.startCenterX;
      const dy = event.clientY - this.drag.startCenterY;
      const dist = Math.hypot(dx, dy);
      this.selfTransform = {
        x: start.x,
        y: start.y,
        scale: clampScale(start.scale * (dist / this.drag.startDist)),
      };
    }

    this.applySelfTransform();
    this.publishTransform(false);
  }

  private endDrag(): void {
    if (!this.drag) {
      return;
    }
    this.drag = null;
    this.publishTransform(true);
  }

  private publishTransform(force: boolean): void {
    if (!this.onTransformChange) {
      return;
    }
    const now = Date.now();
    if (!force && now - this.lastPublish < TRANSFORM_PUBLISH_INTERVAL_MS) {
      return;
    }
    this.lastPublish = now;
    this.onTransformChange({ ...this.selfTransform });
  }
}
