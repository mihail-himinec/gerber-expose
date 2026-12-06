import * as THREE from "three";

import type { Point } from "../../cam/extractGeometry";
import type { BoardScene } from "../boardScene";
import { layerHeightForType } from "./layerHeights";

const MAX_ISLANDS = 2500;
const MAX_POINTS_PER_RING = 320;
const MIN_AREA = 1e-6;

function ringArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    sum += x0 * y1 - x1 * y0;
  }
  return sum * 0.5;
}

function decimateRing(points: Point[], maxPoints: number): Point[] {
  if (points.length <= maxPoints) {
    return points;
  }
  const step = points.length / maxPoints;
  const out: Point[] = [];
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(points[Math.min(points.length - 1, Math.floor(i * step))]);
  }
  return out;
}

function toShape(contours: Point[][], evenOdd: boolean): THREE.Shape | null {
  if (contours.length === 0) {
    return null;
  }

  const areas = contours.map((c, i) => ({ i, area: Math.abs(ringArea(c)) }));
  areas.sort((a, b) => b.area - a.area);
  const outerIdx = areas[0].i;
  if (areas[0].area < MIN_AREA) {
    return null;
  }

  const outerPts = decimateRing(contours[outerIdx], MAX_POINTS_PER_RING);
  if (outerPts.length < 3) {
    return null;
  }

  const shape = new THREE.Shape();
  shape.moveTo(outerPts[0][0], outerPts[0][1]);
  for (let i = 1; i < outerPts.length; i += 1) {
    shape.lineTo(outerPts[i][0], outerPts[i][1]);
  }
  shape.closePath();

  if (evenOdd || contours.length > 1) {
    for (let c = 0; c < contours.length; c += 1) {
      if (c === outerIdx) {
        continue;
      }
      if (Math.abs(ringArea(contours[c])) < MIN_AREA) {
        continue;
      }
      const holePts = decimateRing(contours[c], MAX_POINTS_PER_RING);
      if (holePts.length < 3) {
        continue;
      }
      const hole = new THREE.Path();
      hole.moveTo(holePts[0][0], holePts[0][1]);
      for (let i = 1; i < holePts.length; i += 1) {
        hole.lineTo(holePts[i][0], holePts[i][1]);
      }
      hole.closePath();
      shape.holes.push(hole);
    }
  }

  return shape;
}

function parseHexColor(hex: string): number {
  const cleaned = hex.trim().replace("#", "");
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return Number.parseInt(cleaned, 16);
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[0];
    const g = cleaned[1];
    const b = cleaned[2];
    return Number.parseInt(`${r}${r}${g}${g}${b}${b}`, 16);
  }
  return 0xc9a227;
}

/**
 * Build extruded PCB meshes from BoardScene islands.
 * XY = board plane (Y-up plot coords), Z = layer stack.
 */
export function createBoardMeshGroup(scene: BoardScene): THREE.Group {
  const group = new THREE.Group();
  group.name = "board";

  let islandCount = 0;
  for (const layer of scene.layers) {
    const { z, height } = layerHeightForType(layer.type);
    const color = parseHexColor(layer.color);
    const material = new THREE.MeshStandardMaterial({
      color,
      metalness: layer.type === "copper" ? 0.55 : 0.15,
      roughness: layer.type === "copper" ? 0.35 : 0.7,
      transparent: layer.opacity < 0.99,
      opacity: Math.max(0.15, Math.min(1, layer.opacity)),
      side: THREE.DoubleSide,
    });

    if (layer.flattened.strokeOnly) {
      // Outline as thin extruded ribbon-ish boxes along edges is expensive;
      // use a flat plate from bounds as substrate cue instead when outline-only.
      continue;
    }

    for (const island of layer.flattened.islands) {
      if (islandCount >= MAX_ISLANDS) {
        break;
      }
      const shape = toShape(island.contours, island.evenOdd);
      if (!shape) {
        continue;
      }
      try {
        const geometry = new THREE.ExtrudeGeometry(shape, {
          depth: height,
          bevelEnabled: false,
          curveSegments: 1,
          steps: 1,
        });
        // ExtrudeGeometry grows along +Z; place base at layer z.
        geometry.translate(0, 0, z);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        group.add(mesh);
        islandCount += 1;
      } catch {
        // Skip degenerate shapes Three can't triangulate.
      }
    }
  }

  return group;
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          m.dispose();
        }
      } else {
        mat?.dispose();
      }
    }
  });
}
