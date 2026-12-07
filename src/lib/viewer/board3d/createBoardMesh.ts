import * as THREE from "three";

import type { Point } from "../../cam/extractGeometry";
import type { BoardLayerScene, BoardScene } from "../boardScene";
import { layerHeightForType, type SceneScale } from "./layerHeights";
import { plotAabbCenter, viewBoxToPlotAabb } from "./plotBounds";

const MAX_ISLANDS_TOTAL = 8000;
const MAX_ISLANDS_PER_LAYER = 2500;
const MAX_POINTS_PER_RING = 480;
const MIN_AREA = 1e-8;
/**
 * Copper raster resolution. Prefer high px/mm; cap to a GPU-safe edge/pixel
 * budget so large pours stay sharp under zoom without OOMing WKWebView.
 */
const MAX_LAYER_TEX_EDGE = 8192;
const MAX_LAYER_TEX_PIXELS = 24_000_000;
const LAYER_TEX_PX_PER_MM = 200;

function ringArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    sum += x0 * y1 - x1 * y0;
  }
  return sum * 0.5;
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

/**
 * True if `inner` lies inside `outer`.
 * Do NOT use the centroid — concave pour cutouts / C-shaped clearances often
 * have a centroid outside the ring (and sometimes outside the pour), which
 * drops holes from nesting and ExtrudeGeometry fills them solid.
 */
function ringContainedIn(inner: Point[], outer: Point[]): boolean {
  if (inner.length < 3 || outer.length < 3) {
    return false;
  }
  const n = inner.length;
  const samples = Math.min(n, 16);
  let hits = 0;
  for (let s = 0; s < samples; s += 1) {
    const i = Math.floor((s * n) / samples);
    const j = (i + 1) % n;
    const mid: Point = [
      (inner[i][0] + inner[j][0]) * 0.5,
      (inner[i][1] + inner[j][1]) * 0.5,
    ];
    if (pointInRing(mid, outer)) {
      hits += 1;
    }
  }
  return hits >= Math.ceil(samples * 0.7);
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

function closeRing(points: Point[]): Point[] {
  if (points.length < 2) {
    return points;
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) {
    return points;
  }
  return [...points, first];
}

/** Perpendicular distance from P to segment AB. */
function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-24) {
    return Math.hypot(p[0] - a[0], p[1] - a[1]);
  }
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Ramer–Douglas–Peucker — keeps pour isolation channels that uniform
 * stride-decimation chords across (the “copper triangles” glitch in 3D).
 */
function rdpSimplify(points: Point[], epsilon: number): Point[] {
  if (points.length <= 3 || !(epsilon > 0)) {
    return points;
  }
  // Drop duplicate close vertex for the algorithm, restore after.
  const closed =
    points.length > 1 &&
    points[0][0] === points[points.length - 1][0] &&
    points[0][1] === points[points.length - 1][1];
  const ring = closed ? points.slice(0, -1) : points;
  if (ring.length <= 3) {
    return points;
  }

  const keep = new Uint8Array(ring.length);
  keep[0] = 1;
  keep[ring.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, ring.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let maxIdx = -1;
    const a = ring[start];
    const b = ring[end];
    for (let i = start + 1; i < end; i += 1) {
      const d = distToSegment(ring[i], a, b);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxIdx >= 0 && maxDist > epsilon) {
      keep[maxIdx] = 1;
      if (maxIdx - start > 1) {
        stack.push([start, maxIdx]);
      }
      if (end - maxIdx > 1) {
        stack.push([maxIdx, end]);
      }
    }
  }

  const out: Point[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    if (keep[i]) {
      out.push(ring[i]);
    }
  }
  return closeRing(out);
}

/**
 * @param maxPoints 0 = keep every vertex (silk). Otherwise RDP down toward
 * this budget with a floor epsilon so pour holes stay open.
 */
function decimateRing(points: Point[], maxPoints: number): Point[] {
  if (!(maxPoints > 0) || points.length <= maxPoints) {
    return points;
  }
  // Adaptive epsilon from bbox — ~0.5% of the larger span, clamped for PCB mm.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  let epsilon = Math.min(0.08, Math.max(0.01, span * 0.002));
  let simplified = rdpSimplify(points, epsilon);
  // Still too dense (huge pour): gently raise epsilon until near budget.
  for (let pass = 0; pass < 6 && simplified.length > maxPoints; pass += 1) {
    epsilon *= 1.6;
    simplified = rdpSimplify(points, epsilon);
  }
  return simplified.length >= 3 ? simplified : points;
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
      // Thin silk frames: outer/inner areas are almost equal — only require larger.
      if (nodes[j].absArea <= nodes[i].absArea) {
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

/** Push copper albedo toward saturated bronze so IBL doesn't bleach it. */
function richerCopperHex(hex: string): string {
  const n = parseHexColor(hex);
  let r = (n >> 16) & 0xff;
  let g = (n >> 8) & 0xff;
  let b = n & 0xff;
  // Boost red/orange, pull blue — keep mid luminance.
  r = Math.min(255, Math.round(r * 1.08 + 12));
  g = Math.min(255, Math.round(g * 0.95 + 4));
  b = Math.min(255, Math.round(b * 0.72));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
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
    metalness: isCopper ? 0.5 : 0.05,
    roughness: isCopper ? 0.42 : isSilk ? 0.85 : isDrill ? 0.95 : 0.7,
    envMapIntensity: isCopper ? 0.55 : 0.25,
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

/**
 * Copper / soldermask pours are too complex for ExtrudeGeometry+earcut (triangle
 * voids, chorded isolation). Paint the same Path2D evenodd/nonzero rules as the
 * 2D viewer onto a texture so 3D matches the board preview exactly.
 */
function addRasterFilledLayer(
  group: THREE.Group,
  layer: BoardLayerScene,
  viewBox: [number, number, number, number],
  z: number,
  height: number,
  /** True when the copper sits on the underside of the FR4 stack. */
  faceDown: boolean,
): boolean {
  const [minX, minY, maxX, maxY] = viewBoxToPlotAabb(viewBox);
  const wMm = maxX - minX;
  const hMm = maxY - minY;
  if (!(wMm > 0) || !(hMm > 0) || layer.flattened.islands.length === 0) {
    return false;
  }

  let texW = Math.max(1, Math.round(wMm * LAYER_TEX_PX_PER_MM));
  let texH = Math.max(1, Math.round(hMm * LAYER_TEX_PX_PER_MM));
  const maxEdge = Math.max(texW, texH);
  if (maxEdge > MAX_LAYER_TEX_EDGE) {
    const s = MAX_LAYER_TEX_EDGE / maxEdge;
    texW = Math.max(1, Math.round(texW * s));
    texH = Math.max(1, Math.round(texH * s));
  }
  if (texW * texH > MAX_LAYER_TEX_PIXELS) {
    const s = Math.sqrt(MAX_LAYER_TEX_PIXELS / (texW * texH));
    texW = Math.max(1, Math.round(texW * s));
    texH = Math.max(1, Math.round(texH * s));
  }

  const canvas = document.createElement("canvas");
  canvas.width = texW;
  canvas.height = texH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return false;
  }

  // Crisp vector fills into the bitmap (avoid browser default smoothing mush).
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, texW, texH);
  // Slightly richer than the 2D swatch — IBL + tone-mapping wash copper pale.
  ctx.fillStyle = richerCopperHex(
    layer.color.startsWith("#") ? layer.color : `#${layer.color}`,
  );

  const toCanvas = (x: number, y: number): [number, number] => [
    ((x - minX) / wMm) * texW,
    // Plot Y-up → canvas Y-down
    ((maxY - y) / hMm) * texH,
  ];

  for (const island of layer.flattened.islands) {
    if (island.contours.length === 0) {
      continue;
    }
    const path = new Path2D();
    for (const contour of island.contours) {
      if (contour.length < 2) {
        continue;
      }
      const [sx, sy] = toCanvas(contour[0][0], contour[0][1]);
      path.moveTo(sx, sy);
      for (let i = 1; i < contour.length; i += 1) {
        const [px, py] = toCanvas(contour[i][0], contour[i][1]);
        path.lineTo(px, py);
      }
      path.closePath();
    }
    ctx.fill(path, island.evenOdd ? "evenodd" : "nonzero");
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  // Single plane — a thin BoxGeometry + DoubleSide showed the copper map on the
  // underside too (mirrored “second layer” through alpha holes).
  const geo = new THREE.PlaneGeometry(wMm, hMm);
  const [cx, cy] = plotAabbCenter([minX, minY, maxX, maxY]);
  // PlaneGeometry faces +Z; flip for underside copper so the normal points out.
  if (faceDown) {
    geo.rotateX(Math.PI);
  }
  geo.translate(cx, cy, faceDown ? z : z + Math.max(height, 1e-4));

  const isCopper = layer.type === "copper";
  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    metalness: isCopper ? 0.5 : 0.05,
    roughness: isCopper ? 0.42 : 0.7,
    envMapIntensity: isCopper ? 0.6 : 0.25,
    // Warm multiply keeps the albedo from bleaching under IBL.
    color: isCopper ? 0xffd2a0 : 0xffffff,
    transparent: true,
    opacity: Math.max(0.2, Math.min(1, layer.opacity)),
    alphaTest: 0.08,
    depthWrite: true,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: isCopper ? -1 : 0,
    polygonOffsetUnits: isCopper ? -1 : 0,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `raster-${layer.id}`;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = isCopper ? 0 : 1;
  group.add(mesh);
  return true;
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

/** Explode shelf rank by layer type (0 = stay with FR4). */
export function explodeRankForType(type: string | null): number {
  switch (type) {
    case "outline":
    case "board-outline":
    case "drill":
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
    default:
      return 2;
  }
}

export type ExplodeLayerUserData = {
  explode: true;
  stackSide: "top" | "bottom" | "inner" | "all" | null | undefined;
  stackRank: number;
};

function paintOrder(type: string | null): number {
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
}

/**
 * Build extruded PCB meshes from BoardScene islands.
 * XY = board plane (Y-up plot coords), Z = layer stack in the same units (via SceneScale).
 * Explodable artwork lives in `layer-*` subgroups; substrate + drill stay fixed.
 */
export function createBoardMeshGroup(scene: BoardScene, scale: SceneScale): THREE.Group {
  const group = new THREE.Group();
  group.name = "board";

  const substrateGroup = new THREE.Group();
  substrateGroup.name = "substrate-root";
  group.add(substrateGroup);
  addSubstrate(substrateGroup, scene.viewBox, scale.boardThickness);

  const layers = [...scene.layers].sort((a, b) => paintOrder(a.type) - paintOrder(b.type));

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

    const isDrill = layer.type === "drill";
    const rank = explodeRankForType(layer.type);
    const parent = isDrill || rank === 0 ? substrateGroup : new THREE.Group();
    if (parent !== substrateGroup) {
      parent.name = `layer-${layer.id}`;
      const userData: ExplodeLayerUserData = {
        explode: true,
        stackSide,
        stackRank: rank,
      };
      parent.userData = userData;
      group.add(parent);
    }

    // Copper pours: raster texture — earcut cannot triangulate dense pours
    // (triangle voids). Soldermask stays extruded: its islands are openings.
    if (!layer.flattened.strokeOnly && layer.type === "copper") {
      if (
        addRasterFilledLayer(
          parent,
          layer,
          scene.viewBox,
          z,
          height,
          stackSide === "bottom",
        )
      ) {
        islandCount += 1;
      }
      continue;
    }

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
            parent,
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
      // Silk: keep every vertex — uniform decimation chords sharp corners.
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
          parent.add(mesh);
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

function disposeMaterial(mat: THREE.Material): void {
  const std = mat as THREE.MeshStandardMaterial;
  std.map?.dispose();
  std.alphaMap?.dispose();
  mat.dispose();
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          disposeMaterial(m);
        }
      } else if (mat) {
        disposeMaterial(mat);
      }
    }
  });
}
