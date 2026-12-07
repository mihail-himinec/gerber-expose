import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import type { EngraveChain } from "../../cam/serpentine";
import type { SourceUnits } from "../../gerber/sourceUnits";
import type { BoardScene } from "../boardScene";
import {
  createBoardMeshGroup,
  disposeObject3D,
  type ExplodeLayerUserData,
} from "./createBoardMesh";
import { createCamLinesRig, type CamLinesRig } from "./createCamLines";
import { createMachineRig, type MachineRig } from "./createMachineRig";
import { createSceneScale, type SceneScale } from "./layerHeights";
import { viewBoxToPlotAabb } from "./plotBounds";
import { ViewCubeHud, type ViewCubeLabels } from "./viewCubeHud";

export type BoardScene3DOptions = {
  canvas: HTMLCanvasElement;
  boardScene: BoardScene | null;
  workArea: [number, number, number, number] | null;
  flipHorizontal: boolean;
  viewModeBottom: boolean;
  sourceUnits?: SourceUnits;
  viewCubeLabels?: ViewCubeLabels;
};

/**
 * Fusion-style view cube target: home fit, or a camera pose from the cube
 * (face / edge / corner) in Z-up world space.
 */
export type CanonicalView =
  | { kind: "home" }
  | { kind: "pose"; position: [number, number, number]; up: [number, number, number] };

type ViewAnim = {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromUp: THREE.Vector3;
  toUp: THREE.Vector3;
  t0: number;
  dur: number;
};

export class BoardScene3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly root = new THREE.Group();
  private readonly grid: THREE.GridHelper;
  private boardGroup: THREE.Group | null = null;
  private readonly machine: MachineRig;
  private readonly cam: CamLinesRig;
  private scale: SceneScale;
  private lastBoardScene: BoardScene | null = null;
  private raf = 0;
  private running = false;
  private disposed = false;
  private lastW = 0;
  private lastH = 0;
  private viewAnim: ViewAnim | null = null;
  private flipHorizontal = false;
  private viewModeBottom = false;
  /** +1 / -1 — same XOR as 2D bottom/flip (physical board flip about Y). */
  private boardMirror = 1;
  private mirrorCenterX = 0;
  /** Stable board centre X in plot space (from viewBox AABB). */
  private boardPlotCenterX = 0;
  private readonly viewCube: ViewCubeHud;
  private readonly _tmpUp = new THREE.Vector3();
  private readonly _viewDir = new THREE.Vector3();
  private readonly _viewUp = new THREE.Vector3();
  private readonly lights = {
    hemi: null as THREE.HemisphereLight | null,
    key: null as THREE.DirectionalLight | null,
    fill: null as THREE.DirectionalLight | null,
    rim: null as THREE.DirectionalLight | null,
  };
  private pmrem: THREE.PMREMGenerator | null = null;
  private envMap: THREE.Texture | null = null;
  /** Target explode 0…1 (ribbon slider). */
  private explodeTarget = 0;
  /** Smoothed explode applied to layer groups. */
  private explodeCurrent = 0;

  constructor(opts: BoardScene3DOptions) {
    this.renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas,
      antialias: true,
      alpha: true,
      powerPreference: "low-power",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Soft filmic response — copper metalness reads cleaner than linear.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.2, 8000);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(40, -55, 45);

    // Image-based lighting for even specular — keep intensity modest so copper
    // albedo stays saturated (high env washes metal to pale beige).
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = 0.45;

    this.controls = new OrbitControls(this.camera, opts.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;
    this.controls.screenSpacePanning = true;
    // Allow top→bottom so the view cube can snap under the board.
    this.controls.minPolarAngle = 0;
    this.controls.maxPolarAngle = Math.PI;
    this.controls.zoomToCursor = true;
    this.controls.rotateSpeed = 0.85;
    this.controls.panSpeed = 0.9;
    this.controls.zoomSpeed = 1.15;
    // CAD-style: LMB orbit, MMB orbit, RMB pan (scroll = zoom). Ctrl/Shift+LMB = pan.
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.ROTATE,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    opts.canvas.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });

    this.scale = createSceneScale(opts.sourceUnits ?? "mm");
    this.installLights();
    this.scene.add(this.root);

    this.grid = new THREE.GridHelper(200, 20, 0x444444, 0x2a2a2a);
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.z = -this.scale.deckHeight - this.scale.mm(0.2);
    this.root.add(this.grid);

    this.machine = createMachineRig(opts.workArea, this.scale);
    this.cam = createCamLinesRig(this.scale);
    this.root.add(this.machine.group, this.cam.group);

    const labels = opts.viewCubeLabels ?? {
      top: "Top",
      bottom: "Bottom",
      front: "Front",
      back: "Back",
      left: "Left",
      right: "Right",
    };
    this.viewCube = new ViewCubeHud(
      opts.canvas,
      labels,
      (view) => this.setCanonicalView(view),
      (dx, dy) => this.orbitDrag(dx, dy),
      (active) => {
        this.controls.enabled = !active;
      },
    );

    this.flipHorizontal = opts.flipHorizontal;
    this.viewModeBottom = opts.viewModeBottom;
    this.setBoardScene(opts.boardScene);
    this.applyBoardMirror();
    this.fit();
  }

  setSize(width: number, height: number): void {
    if (width < 1 || height < 1) {
      return;
    }
    if (width === this.lastW && height === this.lastH) {
      return;
    }
    const first = this.lastW === 0 || this.lastH === 0;
    this.lastW = width;
    this.lastH = height;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (first) {
      this.fit();
    }
  }

  setSourceUnits(units: SourceUnits): void {
    if (units === this.scale.units) {
      return;
    }
    this.scale = createSceneScale(units, this.scale.boardSpan);
    this.machine.setScale(this.scale);
    this.cam.setScale(this.scale);
    if (this.lastBoardScene) {
      this.setBoardScene(this.lastBoardScene);
    }
  }

  setBoardScene(boardScene: BoardScene | null): void {
    this.lastBoardScene = boardScene;
    if (this.boardGroup) {
      this.root.remove(this.boardGroup);
      disposeObject3D(this.boardGroup);
      this.boardGroup = null;
    }
    if (!boardScene) {
      this.machine.setBoardBounds(null);
      return;
    }
    // Drive bottom-mirror from the scene itself — don't wait on a later setFlip
    // effect (that race left the bottom side unmirrored after rebuild).
    this.viewModeBottom = boardScene.viewMode === "bottom";

    // viewBox is SVG Y-down; copper islands are plot Y-up — convert before placing.
    const plotAabb = viewBoxToPlotAabb(boardScene.viewBox);
    this.boardPlotCenterX = (plotAabb[0] + plotAabb[2]) / 2;
    const span = Math.max(plotAabb[2] - plotAabb[0], plotAabb[3] - plotAabb[1]);
    // Size FR4 + laser head from this board before meshing.
    this.scale = createSceneScale(this.scale.units, span);
    this.machine.setScale(this.scale);
    this.cam.setScale(this.scale);
    this.placeLights();
    this.grid.position.z = -this.scale.deckHeight - this.scale.mm(0.2);

    this.boardGroup = createBoardMeshGroup(boardScene, this.scale);
    this.root.add(this.boardGroup);
    this.machine.setBoardBounds(plotAabb);
    // Mirror bottom artwork in place (same as 2D flip-over).
    this.applyBoardMirror();
    // Keep the current explode after rebuild (layer toggles / side flip).
    this.applyExplode(this.explodeCurrent);
  }

  /** 0 = assembled stack, 1 = fully exploded shelves. */
  setExplode(factor: number): void {
    this.explodeTarget = Math.max(0, Math.min(1, factor));
  }

  /** New project / viewBox only — not on top↔bottom. */
  clearStickyMachineBed(): void {
    this.machine.clearStickyBed();
  }

  setWorkArea(area: [number, number, number, number] | null): void {
    // Work-area overlay arrives in display XY (`y = -yPlot`), same as camChains.
    // Convert to plot Y-up and pin the bed to work-zero + size (sticky inside the rig).
    if (!area) {
      // Keep last sticky bed — null overlay on side/CAM flicker must not resize the table.
      this.machine.setMachineBed(null);
      return;
    }
    const [minX, minY, maxX, maxY] = area;
    const width = maxX - minX;
    const height = maxY - minY;
    if (!(width > 0) || !(height > 0)) {
      this.machine.setMachineBed(null);
      return;
    }
    // Display AABB [minX, minY, maxX, maxY] → plot: Y flips, so BL work-zero is (minX, -maxY).
    this.machine.setMachineBed({
      zeroPlot: [minX, -maxY],
      width,
      height,
    });
  }

  setCam(chains: EngraveChain[], visible: boolean): void {
    this.cam.setChains(chains, visible);
  }

  setBurnProgress(traveledMm: number): void {
    this.cam.setBurnProgress(traveledMm);
  }

  setHeadXY(x: number | null, y: number | null): void {
    // Stylus looks wrong through exploded shelves — hide until assembled again.
    if (this.explodeCurrent > 0.02 || this.explodeTarget > 0.02) {
      this.machine.head.visible = false;
      if (x != null && y != null && Number.isFinite(x) && Number.isFinite(y)) {
        this.machine.setHeadXY(this.toMachineX(x), y);
      }
      return;
    }
    // Keep the assembled head on the gantry when idle; only move it when driven.
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) {
      this.machine.head.visible = true;
      return;
    }
    this.machine.head.visible = true;
    // CAM paths live in mirrored board space; head rides on the unmirrored machine.
    this.machine.setHeadXY(this.toMachineX(x), y);
  }

  headAtProgress(traveledMm: number): [number, number] | null {
    return this.cam.headAtProgress(traveledMm);
  }

  /**
   * Bottom side = flip the board in place about its centre X (like turning it
   * bottom-up on the table) — same XOR as 2D. Camera and machine bed stay put
   * so it does not feel like the whole table turns.
   */
  setFlip(flipHorizontal: boolean, viewModeBottom: boolean): void {
    this.flipHorizontal = flipHorizontal;
    this.viewModeBottom = viewModeBottom;
    this.applyBoardMirror();
  }

  /**
   * Soft directional wrap on top of RoomEnvironment IBL — key/fill track the
   * camera so the viewed face stays bright without hunting for specular.
   */
  private installLights(): void {
    const hemi = new THREE.HemisphereLight(0xf2f5fa, 0x3a4048, 0.4);
    const key = new THREE.DirectionalLight(0xfff4e8, 0.65);
    const fill = new THREE.DirectionalLight(0xd0dcf0, 0.35);
    const rim = new THREE.DirectionalLight(0xe8eef8, 0.22);
    this.lights.hemi = hemi;
    this.lights.key = key;
    this.lights.fill = fill;
    this.lights.rim = rim;
    this.scene.add(hemi, key, fill, rim);
    this.syncLightsToCamera();
  }

  /** Keep key/fill/rim relative to the camera — orbit doesn't black out the board. */
  private syncLightsToCamera(): void {
    const cam = this.camera.position;
    const target = this.controls.target;
    this._viewDir.copy(cam).sub(target);
    if (this._viewDir.lengthSq() < 1e-8) {
      this._viewDir.set(0, -1, 1);
    }
    this._viewDir.normalize();
    this._viewUp.copy(this.camera.up).normalize();
    // Right vector in view plane.
    const right = this._tmpUp.copy(this._viewDir).cross(this._viewUp);
    if (right.lengthSq() < 1e-8) {
      right.set(1, 0, 0);
    } else {
      right.normalize();
    }
    const up = this._viewUp.copy(right).cross(this._viewDir).normalize();
    const dist = this.scale.mm(180);
    // Key: over the right shoulder of the camera.
    this.lights.key?.position
      .copy(target)
      .addScaledVector(this._viewDir, dist * 0.55)
      .addScaledVector(right, dist * 0.35)
      .addScaledVector(up, dist * 0.75);
    // Fill: opposite side, softer / lower.
    this.lights.fill?.position
      .copy(target)
      .addScaledVector(this._viewDir, dist * 0.4)
      .addScaledVector(right, -dist * 0.55)
      .addScaledVector(up, dist * 0.35);
    // Rim: behind the board relative to the camera for edge separation.
    this.lights.rim?.position
      .copy(target)
      .addScaledVector(this._viewDir, -dist * 0.65)
      .addScaledVector(up, dist * 0.4);
  }

  private placeLights(): void {
    this.syncLightsToCamera();
  }

  private tickExplode(): void {
    const delta = this.explodeTarget - this.explodeCurrent;
    if (Math.abs(delta) < 1e-4) {
      if (this.explodeCurrent !== this.explodeTarget) {
        this.explodeCurrent = this.explodeTarget;
        this.applyExplode(this.explodeCurrent);
      }
      return;
    }
    // ~12–15 Hz feel at 60fps.
    this.explodeCurrent += delta * 0.18;
    this.applyExplode(this.explodeCurrent);
  }

  private applyExplode(factor: number): void {
    const board = this.boardGroup;
    if (!board) {
      return;
    }
    // Shelf spacing at factor=1 — wide enough to read each layer clearly.
    const gap = Math.max(this.scale.mm(28), this.scale.boardSpan * 0.14);
    for (const child of board.children) {
      const data = child.userData as Partial<ExplodeLayerUserData>;
      if (!data.explode || !(data.stackRank && data.stackRank > 0)) {
        continue;
      }
      const sign = data.stackSide === "bottom" ? -1 : 1;
      child.position.z = sign * data.stackRank * gap * factor;
    }
    // Pointer / laser stylus — hide while exploded so it doesn't spear the stack.
    this.machine.head.visible = factor <= 0.02;
  }

  private desiredBoardMirror(): 1 | -1 {
    return this.flipHorizontal !== this.viewModeBottom ? -1 : 1;
  }

  private toMachineX(plotX: number): number {
    if (this.boardMirror === 1) {
      return plotX;
    }
    return 2 * this.mirrorCenterX - plotX;
  }

  private applyBoardMirror(): void {
    const mirror = this.desiredBoardMirror();
    const centerX = this.boardPlotCenterX;
    this.boardMirror = mirror;
    this.mirrorCenterX = centerX;
    // scale.x = -1 about centre: worldX = 2*c - localX
    const posX = centerX - mirror * centerX;
    if (this.boardGroup) {
      this.boardGroup.scale.x = mirror;
      this.boardGroup.position.x = posX;
      this.boardGroup.position.y = 0;
      this.boardGroup.position.z = 0;
    }
    this.cam.group.scale.x = mirror;
    this.cam.group.position.x = posX;
    this.cam.group.position.y = 0;
    this.cam.group.position.z = 0;
  }

  /** Fit camera to the board (not the full machine table). */
  fit(): void {
    this.viewAnim = null;
    this.camera.up.set(0, 0, 1);
    const box = new THREE.Box3();
    if (this.boardGroup) {
      box.setFromObject(this.boardGroup);
    }
    if (box.isEmpty()) {
      const bed = this.machine.group.getObjectByName("bed");
      if (bed) {
        box.setFromObject(bed);
      }
    }
    if (box.isEmpty()) {
      this.controls.target.set(0, 0, 0);
      this.camera.position.set(60, -80, 55);
      this.controls.update();
      return;
    }

    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.y, 10);
    const fov = (this.camera.fov * Math.PI) / 180;
    // Fill most of the viewport — previously used root bbox (grid 400) → too far.
    const dist = (span * 0.72) / (2 * Math.tan(fov / 2));

    this.controls.target.set(center.x, center.y, Math.max(0, center.z));
    this.controls.minDistance = Math.max(5, span * 0.12);
    this.controls.maxDistance = Math.max(200, span * 25);

    // 3/4 isometric: from south-east, moderate elevation.
    const elev = 0.55;
    const azim = -Math.PI * 0.28;
    const cosE = Math.cos(elev);
    this.camera.position.set(
      center.x + dist * cosE * Math.sin(azim),
      center.y - dist * cosE * Math.cos(azim),
      center.z + dist * Math.sin(elev),
    );
    this.controls.update();

    // Keep floor grid roughly board-sized so it doesn’t dominate the scene.
    const gridSpan = Math.max(40, Math.ceil(span * 1.6 / 10) * 10);
    this.grid.scale.set(gridSpan / 200, 1, gridSpan / 200);
    this.grid.position.set(center.x, center.y, -0.7);
  }

  /** Home fit, or snap to a cube face/edge/corner pose. */
  setCanonicalView(view: CanonicalView): void {
    if (view.kind === "home") {
      this.fit();
      return;
    }
    this._viewDir.set(view.position[0], view.position[1], view.position[2]);
    if (this._viewDir.lengthSq() < 1e-8) {
      return;
    }
    this._viewDir.normalize();
    this._viewUp.set(view.up[0], view.up[1], view.up[2]);
    if (this._viewUp.lengthSq() < 1e-8) {
      this._viewUp.set(0, 0, 1);
    } else {
      this._viewUp.normalize();
    }
    const target = this.controls.target.clone();
    const dist = Math.max(12, this.camera.position.distanceTo(target));
    const toPos = target.clone().addScaledVector(this._viewDir, dist);
    this.viewAnim = {
      fromPos: this.camera.position.clone(),
      toPos,
      fromUp: this.camera.up.clone().normalize(),
      toUp: this._viewUp.clone(),
      t0: performance.now(),
      dur: 280,
    };
  }

  setViewCubeLabels(labels: ViewCubeLabels): void {
    this.viewCube.setLabels(labels);
  }

  /** Drag on the view cube orbits the main camera (CAD-style). */
  orbitDrag(deltaX: number, deltaY: number): void {
    const controls = this.controls as OrbitControls & {
      rotateLeft: (angle: number) => void;
      rotateUp: (angle: number) => void;
    };
    controls.rotateLeft((-deltaX * Math.PI) / 360);
    controls.rotateUp((-deltaY * Math.PI) / 360);
  }

  private tickViewAnim(now: number): void {
    const anim = this.viewAnim;
    if (!anim) {
      return;
    }
    const u = Math.min(1, (now - anim.t0) / anim.dur);
    const ease = 1 - (1 - u) ** 3;
    this.camera.position.lerpVectors(anim.fromPos, anim.toPos, ease);
    this._tmpUp.lerpVectors(anim.fromUp, anim.toUp, ease).normalize();
    this.camera.up.copy(this._tmpUp);
    if (u >= 1) {
      this.camera.position.copy(anim.toPos);
      this.camera.up.copy(anim.toUp);
      this.viewAnim = null;
    }
  }

  start(): void {
    if (this.running || this.disposed) {
      return;
    }
    this.running = true;
    const tick = (now: number) => {
      if (!this.running || this.disposed) {
        return;
      }
      this.tickViewAnim(now);
      this.tickExplode();
      this.controls.update();
      this.syncLightsToCamera();
      this.renderer.render(this.scene, this.camera);
      this.viewCube.sync(this.camera);
      this.viewCube.render(this.renderer);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stop();
    this.controls.dispose();
    this.scene.environment = null;
    this.envMap?.dispose();
    this.envMap = null;
    this.pmrem?.dispose();
    this.pmrem = null;
    if (this.boardGroup) {
      disposeObject3D(this.boardGroup);
      this.boardGroup = null;
    }
    this.machine.dispose();
    this.cam.dispose();
    this.viewCube.dispose();
    this.renderer.dispose();
  }
}
