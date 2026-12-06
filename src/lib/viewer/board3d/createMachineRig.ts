import * as THREE from "three";

import { HEAD_CLEARANCE_Z } from "./layerHeights";

const DECK_H = 0.6;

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
  /** Stable machine table from work-zero + size (ignores CAM chain bounds). */
  setMachineBed: (bed: MachineBedSpec | null) => void;
  setBoardBounds: (bounds: [number, number, number, number] | null) => void;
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

/** Ghost work table + laser head. */
export function createMachineRig(_initialArea: [number, number, number, number] | null): MachineRig {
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

  const deck = box(1, 1, DECK_H, deckMat, 0, 0, -DECK_H / 2);
  deck.name = "bed";
  group.add(deck);

  const head = new THREE.Group();
  head.name = "head";
  group.add(head);

  const carriage = box(2.8, 2.4, 2.0, headMat, 0, 0, HEAD_CLEARANCE_Z + 0.15);
  carriage.name = "carriage";
  head.add(carriage);

  const module = box(1.8, 1.8, 3.2, bracketMat, 0, 0, HEAD_CLEARANCE_Z - 2.0);
  module.name = "laserModule";
  head.add(module);

  const heatsink = box(2.2, 0.35, 2.4, detailMat, 0, 1.1, HEAD_CLEARANCE_Z - 2.0);
  heatsink.name = "heatsink";
  head.add(heatsink);

  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.55, 10), headMat);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.set(0, 0, HEAD_CLEARANCE_Z - 3.7);
  nozzle.name = "nozzle";
  strokeMesh(nozzle, 30);
  head.add(nozzle);

  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10), lensMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, 0, HEAD_CLEARANCE_Z - 4.0);
  lens.name = "lens";
  strokeMesh(lens, 30);
  head.add(lens);

  const beamTop = HEAD_CLEARANCE_Z - 4.05;
  const beamBottom = 0.04;
  const beamGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, beamTop),
    new THREE.Vector3(0, 0, beamBottom),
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
  head.add(beam);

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
    const pad = Math.max(8, Math.max(maxX - minX, maxY - minY) * padRatio);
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
      bMinX = 0;
      bMinY = 0;
      bMaxX = 100;
      bMaxY = 100;
    }

    const bw = Math.max(1, bMaxX - bMinX);
    const bh = Math.max(1, bMaxY - bMinY);
    const bcx = (bMinX + bMaxX) / 2;
    const bcy = (bMinY + bMaxY) / 2;

    deck.scale.set(bw, bh, 1);
    deck.position.set(bcx, bcy, -DECK_H / 2);

    if (!headPinned) {
      if (boardBounds) {
        headX = (boardBounds[0] + boardBounds[2]) / 2;
        headY = (boardBounds[1] + boardBounds[3]) / 2;
      } else {
        headX = bcx;
        headY = bcy;
      }
    }
    head.position.x = headX;
    head.position.y = headY;
  }

  layout();

  return {
    group,
    head,
    setHeadXY(x, y) {
      headPinned = true;
      headX = x;
      headY = y;
      head.position.x = x;
      head.position.y = y;
    },
    setMachineBed(bed) {
      if (sameBed(machineBed, bed)) {
        return;
      }
      machineBed = bed;
      if (bed) {
        stickyMachineBed = bed;
      }
      layout();
    },
    setBoardBounds(bounds) {
      if (sameBounds(boardBounds, bounds)) {
        return;
      }
      // New board viewBox → drop sticky machine bed from the previous project.
      if (boardBounds && bounds) {
        stickyMachineBed = null;
        machineBed = null;
      }
      boardBounds = bounds;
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
