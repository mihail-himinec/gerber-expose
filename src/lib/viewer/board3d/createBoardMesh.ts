import * as THREE from "three";

import type { Point } from "../../cam/extractGeometry";
import type { BoardLayerScene, BoardScene } from "../boardScene";
import { layerHeightForType, type SceneScale } from "./layerHeights";
import { plotAabbCenter, viewBoxToPlotAabb } from "./plotBounds";

const MAX_ISLANDS_TOTAL = 8000;
const MAX_ISLANDS_PER_LAYER = 2500;
const MAX_POINTS_PER_RING = 480;
const MIN_AREA = 1e-8;

function ringArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    sum += x0 * y1 - x1 * y0;
  }
  return sum * 0.5;
}

function ringCentroid(points: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const [px, py] of points) {
    x += px;
    y += py;
  }
  const n = Math.max(1, points.length);
  return [x / n, y / n];
}

function pointInRing(point: Point, ring: Point[]): boolean {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}

/** True hole/nest only when the child is clearly inside — not a shared vertex touch. */
function ringContainedIn(inner: Point[], outer: Point[]): boolean {
  if (!pointInRing(ringCentroid(inner), outer)) {
    return false;
  }
  const n = inner.length;
  const samples = Math.min(8, n);
  let inside = 0;
  for (let i = 0; i < samples; i += 1) {
    if (pointInRing(inner[Math.floor((i * n) / samples)], outer)) {
      inside += 1;
    }
  }
  return inside >= Math.ceil(samples * 0.75);
}

/**
 * Three.js ExtrudeGeometry expects CW outers and CCW holes. Wrong winding
 * makes earcut bridge letter counters into solid “левые заливки”.
 */
function orientRing(points: Point[], clockwise: boolean): Point[] {
  const isCw = ringArea(points) < 0;
  if (isCw === clockwise) {
    return points;
  }
  return points.slice().reverse();
}

function decimateRing(points: Point[], maxPoints: number): Point[] {
  if (!(maxPoints > 0) || points.length <= maxPoints) {
    return points;
  }
  const step = points.length / maxPoints;
  const out: Point[] = [];
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(points[Math.min(points.length - 1, Math.floor(i * step))]);
  }
  // Keep the true close — dropping the last vertex often opens a chord fill.
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      out[out.length - 1] = first;
    }
  }
  return out;
}

type ContourNode = {
  index: number;
  points: Point[];
  absArea: number;
  parent: number;
  depth: number;
};

/**
 * Nest contours like canvas even-odd: solid at even depth, hole of parent at
 * odd depth. Matches 2D boardRenderer better than “largest = outer, rest = holes”.
 */
function nestContours(contours: Point[][]): Array<{ outer: Point[]; holes: Point[][] }> {
  const nodes: ContourNode[] = contours.map((points, index) => ({
    index,
    points,
    absArea: Math.abs(ringArea(points)),
    parent: -1,
    depth: 0,
  }));
  nodes.sort((a, b) => b.absArea - a.absArea);

  for (let i = 0; i < nodes.length; i += 1) {
    if (nodes[i].absArea < MIN_AREA || nodes[i].points.length < 3) {
      continue;
    }
    let parent = -1;
    let parentArea = Infinity;
    for (let j = 0; j < i; j += 1) {
      if (nodes[j].absArea < MIN_AREA) {
        continue;
      }
      // Child must be meaningfully smaller — equal-size neighbors are not holes.
      if (nodes[j].absArea < nodes[i].absArea * 1.02) {
        continue;
      }
      if (ringContainedIn(nodes[i].points, nodes[j].points) && nodes[j].absArea < parentArea) {
        parent = j;
        parentArea = nodes[j].absArea;
      }
    }
    nodes[i].parent = parent;
    nodes[i].depth = parent < 0 ? 0 : nodes[parent].depth + 1;
  }

  const solids: Array<{ outer: Point[]; holes: Point[][] }> = [];
  for (let i = 0; i < nodes.length; i += 1) {
    if (nodes[i].absArea < MIN_AREA || nodes[i].points.length < 3) {
      continue;
    }
    if (nodes[i].depth % 2 !== 0) {
      continue;
    }
    const holes: Point[][] = [];
    for (let j = 0; j < nodes.length; j += 1) {
      if (nodes[j].parent === i && nodes[j].depth === nodes[i].depth + 1) {
        holes.push(nodes[j].points);
      }
    }
    solids.push({ outer: nodes[i].points, holes });
  }
  return solids;
}

function pathFromRing(points: Point[]): THREE.Path {
  const path = new THREE.Path();
  path.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    path.lineTo(points[i][0], points[i][1]);
  }
  path.closePath();
  return path;
}

function toShapes(contours: Point[][], maxPoints = MAX_POINTS_PER_RING): THREE.Shape[] {
  const solids = nestContours(contours);
  const shapes: THREE.Shape[] = [];
  for (const solid of solids) {
    const outerPts = orientRing(decimateRing(solid.outer, maxPoints), true);
    if (outerPts.length < 3) {
      continue;
    }
    const shape = new THREE.Shape();
    shape.moveTo(outerPts[0][0], outerPts[0][1]);
    for (let i = 1; i < outerPts.length; i += 1) {
      shape.lineTo(outerPts[i][0], outerPts[i][1]);
    }
    shape.closePath();
    for (const hole of solid.holes) {
      const holePts = orientRing(decimateRing(hole, maxPoints), false);
      if (holePts.length < 3 || Math.abs(ringArea(holePts)) < MIN_AREA) {
        continue;
      }
      shape.holes.push(pathFromRing(holePts));
    }
    shapes.push(shape);
  }
  return shapes;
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

function makeMaterial(
  layer: BoardLayerScene,
): THREE.MeshStandardMaterial {
  const isCopper = layer.type === "copper";
  const isSilk = layer.type === "silkscreen";
  const isDrill = layer.type === "drill";
  const color = parseHexColor(layer.color);
  // Silk must stay opaque + depthWrite — transparent silk glyphs z-fight
  // each other and the soldermask at grazing angles.
  return new THREE.MeshStandardMaterial({
    color,
    metalness: isCopper ? 0.55 : 0.05,
    roughness: isCopper ? 0.35 : isSilk ? 0.85 : isDrill ? 0.95 : 0.7,
    transparent: !isDrill && !isSilk && layer.opacity < 0.99,
    opacity: isDrill || isSilk
      ? 1
      : Math.max(0.2, Math.min(1, layer.opacity)),
    side: THREE.DoubleSide,
    depthWrite: true,
    polygonOffset: isDrill || isSilk,
    polygonOffsetFactor: isDrill ? -2 : isSilk ? -1 : 0,
    polygonOffsetUnits: isDrill ? -2 : isSilk ? -1 : 0,
  });
}

/** Thin extruded ribbon along a centerline (outline / stroke-only layers). */
function addStrokeRibbon(
  group: THREE.Group,
  points: Point[],
  width: number,
  z: number,
  height: number,
  material: THREE.Material,
  renderOrder = 0,
): number {
  if (points.length < 2 || !(width > 0)) {
    return 0;
  }
  const hw = Math.max(width, 1e-4) * 0.5;
  let added = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (!(len > 1e-6)) {
      continue;
    }
    const nx = -dy / len;
    const ny = dx / len;
    const shape = new THREE.Shape();
    shape.moveTo(x0 + nx * hw, y0 + ny * hw);
    shape.lineTo(x1 + nx * hw, y1 + ny * hw);
    shape.lineTo(x1 - nx * hw, y1 - ny * hw);
    shape.lineTo(x0 - nx * hw, y0 - ny * hw);
    shape.closePath();
    try {
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: height,
        bevelEnabled: false,
        curveSegments: 1,
        steps: 1,
      });
      geometry.translate(0, 0, z);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = renderOrder;
      group.add(mesh);
      added += 1;
    } catch {
      // skip
    }
  }
  return added;
}

function addSubstrate(
  group: THREE.Group,
  viewBox: [number, number, number, number],
  thickness: number,
): void {
  const [minX, minY, maxX, maxY] = viewBoxToPlotAabb(viewBox);
  const w = maxX - minX;
  const h = maxY - minY;
  if (!(w > 0) || !(h > 0)) {
    return;
  }
  const [cx, cy] = plotAabbCenter([minX, minY, maxX, maxY]);
  const geo = new THREE.BoxGeometry(w, h, thickness);
  // Plot Y-up — same space as flattened copper/silk islands.
  geo.translate(cx, cy, -thickness / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1a3d28,
    roughness: 0.92,
    metalness: 0.04,
    transparent: false,
    opacity: 1,
    side: THREE.DoubleSide,
    // Bias FR4 behind drill barrels so holes don't shimmer green.
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "substrate";
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  group.add(mesh);
}

/**
 * Build extruded PCB meshes from BoardScene islands.
 * XY = board plane (Y-up plot coords), Z = layer stack in the same units (via SceneScale).
 */
export function createBoardMeshGroup(scene: BoardScene, scale: SceneScale): THREE.Group {
  const group = new THREE.Group();
  group.name = "board";

  addSubstrate(group, scene.viewBox, scale.boardThickness);

  // Silk / mask after copper so small glyphs keep island budget when copper is huge.
  const order = (type: string | null): number => {
    switch (type) {
      case "outline":
      case "board-outline":
        return 0;
      case "copper":
        return 1;
      case "soldermask":
      case "soldermask-fill":
        return 2;
      case "silkscreen":
        return 3;
      case "paste":
      case "solderpaste":
        return 4;
      case "drill":
        return 5;
      default:
        return 6;
    }
  };
  const layers = [...scene.layers].sort((a, b) => order(a.type) - order(b.type));

  let islandCount = 0;
  for (const layer of layers) {
    if (islandCount >= MAX_ISLANDS_TOTAL) {
      break;
    }
    // Bottom view = board flipped up: paint bottom artwork on the +Z face.
    // Layers mode keeps real underside stack under the substrate.
    const stackSide =
      scene.viewMode === "bottom" && layer.side === "bottom" ? "top" : layer.side;
    const { z, height } = layerHeightForType(layer.type, stackSide, scale);
    const material = makeMaterial(layer);
    let layerCount = 0;

    if (layer.flattened.strokeOnly) {
      for (const island of layer.flattened.islands) {
        if (islandCount >= MAX_ISLANDS_TOTAL || layerCount >= MAX_ISLANDS_PER_LAYER) {
          break;
        }
        const width = island.strokeWidth ?? scale.mm(0.15);
        for (const contour of island.contours) {
          if (islandCount >= MAX_ISLANDS_TOTAL || layerCount >= MAX_ISLANDS_PER_LAYER) {
            break;
          }
          const added = addStrokeRibbon(
            group,
            contour,
            Math.max(width, scale.mm(0.05)),
            z,
            height,
            material,
            layer.type === "silkscreen" ? 1 : 0,
          );
          islandCount += added;
          layerCount += added;
        }
      }
      continue;
    }

    for (const island of layer.flattened.islands) {
      if (islandCount >= MAX_ISLANDS_TOTAL || layerCount >= MAX_ISLANDS_PER_LAYER) {
        break;
      }
      // Silk: keep every vertex — uniform decimation chords sharp corners so
      // the 3D mesh no longer matches the 2D/CAM silk footprint.
      const shapes = toShapes(
        island.contours,
        layer.type === "silkscreen" ? 0 : MAX_POINTS_PER_RING,
      );
      for (const shape of shapes) {
        if (islandCount >= MAX_ISLANDS_TOTAL || layerCount >= MAX_ISLANDS_PER_LAYER) {
          break;
        }
        try {
          const geometry = new THREE.ExtrudeGeometry(shape, {
            depth: height,
            bevelEnabled: false,
            curveSegments: 1,
            steps: 1,
          });
          geometry.translate(0, 0, z);
          const mesh = new THREE.Mesh(geometry, material);
          mesh.castShadow = false;
          mesh.receiveShadow = true;
          if (layer.type === "drill") {
            mesh.renderOrder = 2;
          } else if (layer.type === "silkscreen") {
            mesh.renderOrder = 1;
          }
          group.add(mesh);
          islandCount += 1;
          layerCount += 1;
        } catch {
          // Skip degenerate shapes Three can't triangulate.
        }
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
