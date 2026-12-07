import * as THREE from "three";

import type { CanonicalView } from "./BoardScene3D";

export type ViewCubeLabels = {
  top: string;
  bottom: string;
  front: string;
  back: string;
  left: string;
  right: string;
};

type Pose = {
  position: [number, number, number];
  up: [number, number, number];
};

type HitData = {
  viewCube: true;
  pose: Pose;
  key: string;
  /** Restored after hover tint. */
  baseColor: number;
};

const FACE_KEYS = new Set(["top", "bottom", "front", "back", "left", "right"]);

function partKind(key: string): "face" | "edge" | "corner" {
  if (FACE_KEYS.has(key)) {
    return "face";
  }
  return key.split("-").length >= 3 ? "corner" : "edge";
}

const HUD_CSS = 152;
const HUD_MARGIN_TOP = 10;
const HUD_MARGIN_RIGHT = 12;
const CUBE = 1;
/** Slimmer edges so corner beads read as separate hit targets. */
const EDGE = 0.13;
const CORNER = 0.22;
const FACE = CUBE - EDGE * 2;
const HALF = CUBE / 2;

/** Z-up look-from poses (camera offset direction from target). */
const POSES: Record<string, Pose> = {
  top: { position: [0, 0, 1], up: [0, 1, 0] },
  // Same screen-up as top (+Y). Using -Y here flipped the cube upside-down.
  bottom: { position: [0, 0, -1], up: [0, 1, 0] },
  front: { position: [0, -1, 0], up: [0, 0, 1] },
  back: { position: [0, 1, 0], up: [0, 0, 1] },
  right: { position: [1, 0, 0], up: [0, 0, 1] },
  left: { position: [-1, 0, 0], up: [0, 0, 1] },
  "top-front": { position: [0, -1, 1], up: [0, 0, 1] },
  "top-back": { position: [0, 1, 1], up: [0, 0, 1] },
  "top-right": { position: [1, 0, 1], up: [0, 0, 1] },
  "top-left": { position: [-1, 0, 1], up: [0, 0, 1] },
  "bottom-front": { position: [0, -1, -1], up: [0, 0, 1] },
  "bottom-back": { position: [0, 1, -1], up: [0, 0, 1] },
  "bottom-right": { position: [1, 0, -1], up: [0, 0, 1] },
  "bottom-left": { position: [-1, 0, -1], up: [0, 0, 1] },
  "front-right": { position: [1, -1, 0], up: [0, 0, 1] },
  "front-left": { position: [-1, -1, 0], up: [0, 0, 1] },
  "back-right": { position: [1, 1, 0], up: [0, 0, 1] },
  "back-left": { position: [-1, 1, 0], up: [0, 0, 1] },
  "top-front-right": { position: [1, -1, 1], up: [0, 0, 1] },
  "top-front-left": { position: [-1, -1, 1], up: [0, 0, 1] },
  "top-back-right": { position: [1, 1, 1], up: [0, 0, 1] },
  "top-back-left": { position: [-1, 1, 1], up: [0, 0, 1] },
  "bottom-front-right": { position: [1, -1, -1], up: [0, 0, 1] },
  "bottom-front-left": { position: [-1, -1, -1], up: [0, 0, 1] },
  "bottom-back-right": { position: [1, 1, -1], up: [0, 0, 1] },
  "bottom-back-left": { position: [-1, 1, -1], up: [0, 0, 1] },
};

type CubePalette = {
  face: string;
  faceStroke: string;
  faceText: string;
  shell: number;
  edge: number;
  corner: number;
  outline: number;
};

function parseCssColor(raw: string): { r: number; g: number; b: number } | null {
  const v = raw.trim();
  if (v.startsWith("#") && (v.length === 4 || v.length === 7)) {
    const hex =
      v.length === 4
        ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`
        : v;
    const n = Number.parseInt(hex.slice(1), 16);
    if (!Number.isFinite(n)) {
      return null;
    }
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const m = v.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (m) {
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
  }
  return null;
}

/** Light viewer backgrounds need a brighter cube so it doesn't melt into the bed. */
function readCubePalette(): CubePalette {
  const bg =
    getComputedStyle(document.documentElement).getPropertyValue("--bg-viewer").trim() ||
    "#050605";
  const rgb = parseCssColor(bg);
  const lum = rgb ? (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255 : 0.1;
  // Light bg: dark corner beads. Dark bg: light corner beads (near-black melts into viewer).
  if (lum > 0.55) {
    return {
      face: "#ffffff",
      faceStroke: "rgba(15, 23, 42, 0.55)",
      faceText: "#0f172a",
      shell: 0xf1f5f9,
      edge: 0x94a3b8,
      corner: 0x1e293b,
      outline: 0x0f172a,
    };
  }
  return {
    face: "#f3f4f6",
    faceStroke: "rgba(0,0,0,0.35)",
    faceText: "#111827",
    shell: 0xd1d5db,
    edge: 0x64748b,
    corner: 0xe2e8f0,
    outline: 0xf8fafc,
  };
}

function makeLabelTexture(text: string, palette: CubePalette): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = palette.face;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = palette.faceStroke;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  ctx.fillStyle = palette.faceText;
  ctx.font = "700 26px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text.toUpperCase(), size / 2, size / 2 + 1);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function solidMat(color: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, toneMapped: false });
}

function labeledMat(map: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map, color: 0xffffff, toneMapped: false });
}

/**
 * CAD view cube in the main WebGLRenderer (scissor) — no second context.
 * Mesh is Y-up (Three default); sync converts from the app's Z-up camera.
 */
export class ViewCubeHud {
  readonly cssSize = HUD_CSS;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.1, 20);
  private readonly root = new THREE.Group();
  private readonly pickables: THREE.Object3D[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly _inv = new THREE.Quaternion();
  private readonly _zUpToYUp = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    Math.PI / 2,
  );
  private readonly _final = new THREE.Quaternion();
  private readonly _size = new THREE.Vector2();
  private readonly _viewport = new THREE.Vector4();
  private readonly textures: THREE.CanvasTexture[] = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private hoverKey: string | null = null;
  private dragging = false;
  private dragMoved = false;
  private lastX = 0;
  private lastY = 0;
  private labels: ViewCubeLabels;
  private palette: CubePalette = readCubePalette();
  private themeKey = "";
  private shellMat: THREE.MeshBasicMaterial | null = null;
  private outlineMat: THREE.LineBasicMaterial | null = null;
  private edgeMats: THREE.MeshBasicMaterial[] = [];
  private cornerMats: THREE.MeshBasicMaterial[] = [];
  private onPose: (view: CanonicalView) => void;
  private onDrag: (dx: number, dy: number) => void;
  private onCapture: (active: boolean) => void;
  private readonly dom: HTMLElement;
  private readonly boundMove: (e: PointerEvent) => void;
  private readonly boundDown: (e: PointerEvent) => void;
  private readonly boundUp: (e: PointerEvent) => void;
  private readonly boundLeave: () => void;
  private readonly themeObserver: MutationObserver;

  constructor(
    dom: HTMLElement,
    labels: ViewCubeLabels,
    onPose: (view: CanonicalView) => void,
    onDrag: (dx: number, dy: number) => void,
    onCapture: (active: boolean) => void,
  ) {
    this.dom = dom;
    this.labels = labels;
    this.onPose = onPose;
    this.onDrag = onDrag;
    this.onCapture = onCapture;
    this.camera.position.set(0, 0, 4.2);
    this.camera.lookAt(0, 0, 0);
    this.scene.add(this.root);
    this.themeKey = document.documentElement.dataset.theme ?? "";
    this.palette = readCubePalette();
    this.buildCube();

    this.boundMove = (e) => this.onPointerMove(e);
    this.boundDown = (e) => this.onPointerDown(e);
    this.boundUp = (e) => this.onPointerUp(e);
    this.boundLeave = () => this.endDrag();
    dom.addEventListener("pointermove", this.boundMove, true);
    dom.addEventListener("pointerdown", this.boundDown, true);
    window.addEventListener("pointerup", this.boundUp, true);
    dom.addEventListener("pointerleave", this.boundLeave);

    this.themeObserver = new MutationObserver(() => this.syncTheme());
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
  }

  setLabels(labels: ViewCubeLabels): void {
    this.labels = labels;
    this.rebuildFaces();
  }

  setHandlers(
    onPose: (view: CanonicalView) => void,
    onDrag: (dx: number, dy: number) => void,
    onCapture: (active: boolean) => void,
  ): void {
    this.onPose = onPose;
    this.onDrag = onDrag;
    this.onCapture = onCapture;
  }

  sync(mainCamera: THREE.Camera): void {
    this._inv.copy(mainCamera.quaternion).invert();
    this._final.copy(this._inv).multiply(this._zUpToYUp);
    this.root.setRotationFromQuaternion(this._final);
  }

  render(renderer: THREE.WebGLRenderer): void {
    // setViewport/setScissor take CSS (logical) pixels — Three multiplies by DPR.
    renderer.getSize(this._size);
    const cssW = this._size.x;
    const cssH = this._size.y;
    if (cssW < 1 || cssH < 1) {
      return;
    }
    const size = this.cssSize;
    // WebGL origin is bottom-left → top-right HUD.
    const x = cssW - size - HUD_MARGIN_RIGHT;
    const y = cssH - size - HUD_MARGIN_TOP;

    const prevAutoClear = renderer.autoClear;
    renderer.getViewport(this._viewport);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.setScissorTest(true);
    renderer.setScissor(x, y, size, size);
    renderer.setViewport(x, y, size, size);
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
    renderer.setViewport(this._viewport);
    renderer.autoClear = prevAutoClear;
  }

  private hudRect(): DOMRect {
    const r = this.dom.getBoundingClientRect();
    const size = this.cssSize;
    return new DOMRect(
      r.right - size - HUD_MARGIN_RIGHT,
      r.top + HUD_MARGIN_TOP,
      size,
      size,
    );
  }

  private inHud(clientX: number, clientY: number): boolean {
    const box = this.hudRect();
    return (
      clientX >= box.left &&
      clientX <= box.right &&
      clientY >= box.top &&
      clientY <= box.bottom
    );
  }

  private pick(clientX: number, clientY: number): HitData | null {
    if (!this.inHud(clientX, clientY)) {
      return null;
    }
    const box = this.hudRect();
    this.pointer.x = ((clientX - box.left) / box.width) * 2 - 1;
    this.pointer.y = -((clientY - box.top) / box.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    for (const hit of hits) {
      const data = hit.object.userData as Partial<HitData>;
      if (data.viewCube && data.pose && data.key) {
        return data as HitData;
      }
    }
    return null;
  }

  private setHover(key: string | null): void {
    if (this.hoverKey === key) {
      return;
    }
    this.hoverKey = key;
    for (const obj of this.pickables) {
      const mesh = obj as THREE.Mesh;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      const data = mesh.userData as HitData;
      if (key && data.key === key) {
        mat.color.setHex(0x3b82f6);
      } else {
        mat.color.setHex(data.baseColor);
      }
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.dragging) {
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        this.dragMoved = true;
      }
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.onDrag(dx, dy);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!this.inHud(e.clientX, e.clientY)) {
      this.setHover(null);
      return;
    }
    const data = this.pick(e.clientX, e.clientY);
    this.setHover(data?.key ?? null);
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this.inHud(e.clientX, e.clientY)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.dragging = true;
    this.dragMoved = false;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.onCapture(true);
  }

  private endDrag(): void {
    if (!this.dragging) {
      return;
    }
    this.dragging = false;
    this.onCapture(false);
  }

  private onPointerUp(e: PointerEvent): void {
    if (!this.dragging) {
      return;
    }
    const moved = this.dragMoved;
    this.endDrag();
    e.preventDefault();
    e.stopPropagation();
    if (moved) {
      return;
    }
    const data = this.pick(e.clientX, e.clientY);
    if (data) {
      this.onPose({
        kind: "pose",
        position: data.pose.position,
        up: data.pose.up,
      });
    }
  }

  private track<T extends { dispose: () => void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }

  private addHit(mesh: THREE.Mesh, key: string, pose: Pose, baseColor: number): void {
    mesh.userData = { viewCube: true, pose, key, baseColor } satisfies HitData;
    this.root.add(mesh);
    this.pickables.push(mesh);
  }

  private syncTheme(): void {
    const key = document.documentElement.dataset.theme ?? "";
    if (key === this.themeKey) {
      return;
    }
    this.themeKey = key;
    this.palette = readCubePalette();
    if (this.shellMat) {
      this.shellMat.color.setHex(this.palette.shell);
    }
    if (this.outlineMat) {
      this.outlineMat.color.setHex(this.palette.outline);
    }
    for (const mat of this.edgeMats) {
      mat.color.setHex(this.palette.edge);
    }
    for (const mat of this.cornerMats) {
      mat.color.setHex(this.palette.corner);
    }
    for (const obj of this.pickables) {
      const data = obj.userData as HitData;
      const kind = partKind(data.key);
      data.baseColor =
        kind === "face" ? 0xffffff : kind === "corner" ? this.palette.corner : this.palette.edge;
      if (data.key !== this.hoverKey) {
        const mat = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (mat?.isMeshBasicMaterial) {
          mat.color.setHex(data.baseColor);
        }
      }
    }
    this.rebuildFaces();
  }

  private buildCube(): void {
    this.shellMat = this.track(solidMat(this.palette.shell));
    const shell = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(CUBE * 0.96, CUBE * 0.96, CUBE * 0.96)),
      this.shellMat,
    );
    this.root.add(shell);

    this.outlineMat = this.track(
      new THREE.LineBasicMaterial({ color: this.palette.outline, toneMapped: false }),
    );
    const outline = new THREE.LineSegments(
      this.track(new THREE.EdgesGeometry(new THREE.BoxGeometry(CUBE, CUBE, CUBE))),
      this.outlineMat,
    );
    this.root.add(outline);

    this.rebuildFaces();

    const e = HALF;
    const edgeMat = () => {
      const mat = this.track(solidMat(this.palette.edge));
      this.edgeMats.push(mat);
      return mat;
    };
    const edgeX = this.track(new THREE.BoxGeometry(FACE, EDGE, EDGE));
    const edgeZ = this.track(new THREE.BoxGeometry(EDGE, EDGE, FACE));
    const edgeY = this.track(new THREE.BoxGeometry(EDGE, FACE, EDGE));

    // Mesh is Y-up: +Y top, +Z front, +X right. Keys are Z-up pose names.
    const put = (geo: THREE.BufferGeometry, key: string, pos: [number, number, number]) => {
      const m = new THREE.Mesh(geo, edgeMat());
      m.position.set(...pos);
      this.addHit(m, key, POSES[key], this.palette.edge);
    };

    put(edgeX, "top-front", [0, e, e]);
    put(edgeX, "top-back", [0, e, -e]);
    put(edgeZ, "top-right", [e, e, 0]);
    put(edgeZ, "top-left", [-e, e, 0]);
    put(edgeX, "bottom-front", [0, -e, e]);
    put(edgeX, "bottom-back", [0, -e, -e]);
    put(edgeZ, "bottom-right", [e, -e, 0]);
    put(edgeZ, "bottom-left", [-e, -e, 0]);
    put(edgeY, "front-right", [e, 0, e]);
    put(edgeY, "front-left", [-e, 0, e]);
    put(edgeY, "back-right", [e, 0, -e]);
    put(edgeY, "back-left", [-e, 0, -e]);

    const cGeo = this.track(new THREE.BoxGeometry(CORNER, CORNER, CORNER));
    const corner = (key: string, pos: [number, number, number]) => {
      const mat = this.track(solidMat(this.palette.corner));
      this.cornerMats.push(mat);
      const m = new THREE.Mesh(cGeo, mat);
      m.position.set(...pos);
      this.addHit(m, key, POSES[key], this.palette.corner);
    };
    corner("top-front-right", [e, e, e]);
    corner("top-front-left", [-e, e, e]);
    corner("top-back-right", [e, e, -e]);
    corner("top-back-left", [-e, e, -e]);
    corner("bottom-front-right", [e, -e, e]);
    corner("bottom-front-left", [-e, -e, e]);
    corner("bottom-back-right", [e, -e, -e]);
    corner("bottom-back-left", [-e, -e, -e]);
  }

  private rebuildFaces(): void {
    for (let i = this.pickables.length - 1; i >= 0; i -= 1) {
      const obj = this.pickables[i];
      const key = (obj.userData as HitData).key;
      if (!["top", "bottom", "front", "back", "left", "right"].includes(key)) {
        continue;
      }
      this.root.remove(obj);
      (obj as THREE.Mesh).geometry.dispose();
      this.pickables.splice(i, 1);
    }
    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;

    const L = this.labels;
    // Y-up mesh faces → Z-up pose names
    const faces: Array<{
      key: string;
      label: string;
      pos: [number, number, number];
      rot: [number, number, number];
    }> = [
      { key: "front", label: L.front, pos: [0, 0, HALF], rot: [0, 0, 0] },
      { key: "back", label: L.back, pos: [0, 0, -HALF], rot: [0, Math.PI, 0] },
      { key: "right", label: L.right, pos: [HALF, 0, 0], rot: [0, Math.PI / 2, 0] },
      { key: "left", label: L.left, pos: [-HALF, 0, 0], rot: [0, -Math.PI / 2, 0] },
      // No extra π twist — that made TOP/BOTTOM read upside-down + mirrored when viewed head-on.
      { key: "top", label: L.top, pos: [0, HALF, 0], rot: [-Math.PI / 2, 0, 0] },
      { key: "bottom", label: L.bottom, pos: [0, -HALF, 0], rot: [Math.PI / 2, 0, 0] },
    ];

    for (const f of faces) {
      const tex = makeLabelTexture(f.label, this.palette);
      this.textures.push(tex);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(FACE, FACE),
        this.track(labeledMat(tex)),
      );
      mesh.position.set(...f.pos);
      mesh.rotation.set(...f.rot);
      this.addHit(mesh, f.key, POSES[f.key], 0xffffff);
    }
  }

  dispose(): void {
    this.themeObserver.disconnect();
    this.dom.removeEventListener("pointermove", this.boundMove, true);
    this.dom.removeEventListener("pointerdown", this.boundDown, true);
    window.removeEventListener("pointerup", this.boundUp, true);
    this.dom.removeEventListener("pointerleave", this.boundLeave);
    this.endDrag();
    for (const d of this.disposables) {
      d.dispose();
    }
    for (const tex of this.textures) {
      tex.dispose();
    }
    this.pickables.length = 0;
    this.edgeMats.length = 0;
    this.cornerMats.length = 0;
  }
}
