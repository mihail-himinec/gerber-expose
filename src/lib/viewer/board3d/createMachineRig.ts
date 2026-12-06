import * as THREE from "three";

import type { SceneScale } from "./layerHeights";

export type MachineBedSpec = {
  /** Work zero (machine 0,0) in plot Y-up coordinates. */
  zeroPlot: [number, number];
  /** Bed size in the same units as plot / viewBox. */
  width: number;
  height: number;
};

export type MachineRig = {
  group: THREE.Group;
  head: THREE.Group;
  setHeadXY: (x: number, y: number) => void;
  setScale: (scale: SceneScale) => void;
  /** Stable machine table from work-zero + size (ignores CAM chain bounds). */
  setMachineBed: (bed: MachineBedSpec | null) => void;
  setBoardBounds: (bounds: [number, number, number, number] | null) => void;
  /** Drop sticky bed — only for a new project / viewBox, not side toggles. */
  clearStickyBed: () => void;
  dispose: () => void;
};

function makeMat(color: number, opts?: Partial<THREE.MeshStandardMaterialParameters>) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.12,
    transparent: true,
    depthWrite: false,
    ...opts,
  });
}

function ghostMat(opacity: number, tint = 0xfff8f0): THREE.MeshStandardMaterial {
  return makeMat(tint, {
    opacity,
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
}

const EDGE_COLOR = 0xb8956c;
const EDGE_OPACITY = 0.55;

function strokeMesh(mesh: THREE.Mesh, thresholdDeg = 20): void {
  const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdDeg);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({
      color: EDGE_COLOR,
      transparent: true,
      opacity: EDGE_OPACITY,
      depthWrite: false,
      depthTest: true,
    }),
  );
  line.renderOrder = 3;
  mesh.add(line);
}

function box(
  w: number,
  d: number,
  h: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  strokeMesh(mesh);
  return mesh;
}

function sameBed(a: MachineBedSpec | null, b: MachineBedSpec | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.zeroPlot[0] === b.zeroPlot[0] &&
    a.zeroPlot[1] === b.zeroPlot[1] &&
    a.width === b.width &&
    a.height === b.height
  );
}

function sameBounds(
  a: [number, number, number, number] | null,
  b: [number, number, number, number] | null,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

/** Ghost work table + laser head. All part sizes are mm, converted via SceneScale. */
export function createMachineRig(
  _initialArea: [number, number, number, number] | null,
  initialScale: SceneScale,
): MachineRig {
  const group = new THREE.Group();
  group.name = "machine";

  const deckMat = ghostMat(0.24, 0xfff6ee);
  const headMat = ghostMat(0.45, 0xfffaf5);
  const detailMat = ghostMat(0.4, 0xffffff);
  const bracketMat = ghostMat(0.42, 0xfff3e6);

  const accentCss = getComputedStyle(document.documentElement)
    .getPropertyValue("--accent")
    .trim();
  let accentHex = 0x2f9e64;
  if (accentCss.startsWith("#") && accentCss.length >= 7) {
    accentHex = Number.parseInt(accentCss.slice(1, 7), 16);
  }
  const lensMat = makeMat(accentHex, {
    metalness: 0.15,
    roughness: 0.4,
    emissive: accentHex,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  });

  let scale = initialScale;
  let deckH = scale.deckHeight;

  // Unit XY deck; layout() scales X/Y to the work area. Z = deck thickness in plot units.
  const deck = box(1, 1, 1, deckMat, 0, 0, -0.5);
  deck.name = "bed";
  group.add(deck);

  const head = new THREE.Group();
  head.name = "head";
  group.add(head);

  const headParts = new THREE.Group();
  headParts.name = "headParts";
  head.add(headParts);

  function addZCyl(
    rTop: number,
    rBot: number,
    height: number,
    zCenter: number,
    mat: THREE.Material,
    name: string,
    segments = 14,
  ): THREE.Mesh {
    // CylinderGeometry is Y-up; rotate to Z (pointing along board normal).
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, height, segments), mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(0, 0, zCenter);
    mesh.name = name;
    strokeMesh(mesh, 28);
    headParts.add(mesh);
    return mesh;
  }

  function rebuildHeadParts() {
    while (headParts.children.length > 0) {
      const child = headParts.children[0];
      headParts.remove(child);
      const mesh = child as THREE.Mesh | THREE.Line;
      if ("geometry" in mesh && mesh.geometry) {
        mesh.geometry.dispose();
      }
    }

    // Slim stylus / pointer above the board — tip at headClearance, shaft up.
    const tipZ = scale.headClearance;
    const shaftLen = Math.max(scale.headSize * 1.35, scale.mm(18));
    const tipLen = shaftLen * 0.22;
    const gripLen = shaftLen * 0.16;
    const shaftR = Math.max(scale.headSize * 0.045, scale.mm(0.7));
    const tipR = shaftR * 0.35;
    const gripR = shaftR * 1.55;

    const tipCenter = tipZ + tipLen * 0.5;
    const shaftCenter = tipZ + tipLen + (shaftLen - tipLen - gripLen) * 0.5;
    const gripCenter = tipZ + shaftLen - gripLen * 0.5;

    // After Rx(π/2), radiusBottom sits at lower Z (toward the board) — keep the tip skinny there.
    addZCyl(shaftR * 0.85, tipR, tipLen, tipCenter, lensMat, "pointerTip", 12);
    addZCyl(shaftR, shaftR, shaftLen - tipLen - gripLen, shaftCenter, headMat, "pointerShaft", 12);
    addZCyl(gripR, gripR * 0.92, gripLen, gripCenter, bracketMat, "pointerGrip", 12);
    // Small cap on top of the grip.
    addZCyl(gripR * 0.7, gripR * 0.7, gripLen * 0.35, gripCenter + gripLen * 0.45, detailMat, "pointerCap", 10);

    const beamGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, tipZ),
      new THREE.Vector3(0, 0, scale.mm(0.35)),
    ]);
    const beam = new THREE.Line(
      beamGeo,
      new THREE.LineBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
      }),
    );
    beam.name = "beam";
    beam.renderOrder = 6;
    headParts.add(beam);
  }

  rebuildHeadParts();

  let machineBed: MachineBedSpec | null = null;
  /** Keep last machine bed so layer/CAM flicker does not snap table to the board. */
  let stickyMachineBed: MachineBedSpec | null = null;
  let boardBounds: [number, number, number, number] | null = null;
  let headX = 0;
  let headY = 0;
  let headPinned = false;

  function withPad(
    bounds: [number, number, number, number],
    padRatio = 0.1,
  ): [number, number, number, number] {
    const [minX, minY, maxX, maxY] = bounds;
    const span = Math.max(maxX - minX, maxY - minY);
    const pad = Math.max(span * padRatio, scale.mm(5));
    return [minX - pad, minY - pad, maxX + pad, maxY + pad];
  }

  function layout() {
    const bed = machineBed ?? stickyMachineBed;
    let bMinX: number;
    let bMinY: number;
    let bMaxX: number;
    let bMaxY: number;

    if (bed && bed.width > 0 && bed.height > 0) {
      // Work zero = machine (0,0); table extends +X / +Y in plot space (same as 2D place).
      bMinX = bed.zeroPlot[0];
      bMinY = bed.zeroPlot[1];
      bMaxX = bed.zeroPlot[0] + bed.width;
      bMaxY = bed.zeroPlot[1] + bed.height;
    } else if (boardBounds) {
      [bMinX, bMinY, bMaxX, bMaxY] = withPad(boardBounds, 0.16);
    } else {
      const fallback = scale.mm(100);
      bMinX = 0;
      bMinY = 0;
      bMaxX = fallback;
      bMaxY = fallback;
    }

    const bw = Math.max(scale.mm(1), bMaxX - bMinX);
    const bh = Math.max(scale.mm(1), bMaxY - bMinY);
    const bcx = (bMinX + bMaxX) / 2;
    const bcy = (bMinY + bMaxY) / 2;

    deckH = scale.deckHeight;
    deck.scale.set(bw, bh, deckH);
    deck.position.set(bcx, bcy, -deckH / 2);

    if (!headPinned) {
      if (boardBounds) {
        // boardBounds is AABB [minX,minY,maxX,maxY] — park over board centre.
        headX = (boardBounds[0] + boardBounds[2]) / 2;
        headY = (boardBounds[1] + boardBounds[3]) / 2;
      } else {
        headX = bcx;
        headY = bcy;
      }
    }
    head.position.set(headX, headY, 0);
  }

  layout();

  return {
    group,
    head,
    setHeadXY(x, y) {
      headPinned = true;
      headX = x;
      headY = y;
      head.position.set(x, y, 0);
    },
    setScale(next) {
      const same =
        next.units === scale.units &&
        next.headSize === scale.headSize &&
        next.headClearance === scale.headClearance &&
        next.deckHeight === scale.deckHeight;
      if (same) {
        return;
      }
      scale = next;
      rebuildHeadParts();
      layout();
    },
    setMachineBed(bed) {
      if (sameBed(machineBed, bed)) {
        return;
      }
      machineBed = bed;
      if (bed) {
        stickyMachineBed = bed;
      }
      // null = keep sticky so CAM/side flicker does not shrink the table to the board.
      layout();
    },
    setBoardBounds(bounds) {
      if (sameBounds(boardBounds, bounds)) {
        return;
      }
      // Side/layer rebuilds share the same viewBox — never drop the machine bed here.
      boardBounds = bounds;
      layout();
    },
    clearStickyBed() {
      stickyMachineBed = null;
      machineBed = null;
      headPinned = false;
      layout();
    },
    dispose() {
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh | THREE.LineSegments | THREE.Line;
        if ("geometry" in mesh && mesh.geometry) {
          mesh.geometry.dispose();
        }
        if ("material" in mesh && mesh.material) {
          const mat = mesh.material;
          if (Array.isArray(mat)) {
            for (const m of mat) {
              m.dispose();
            }
          } else {
            mat.dispose();
          }
        }
      });
    },
  };
}
