import * as THREE from "three";

import type { EngraveChain } from "../../cam/serpentine";
import {
  buildEngravePathIndex,
  pointAtDistance,
  type EngravePathIndex,
} from "../camEngravePath";
import type { SceneScale } from "./layerHeights";

const PATH_COLOR = 0xff6b7d;
const BURN_COLOR = 0xff2040;

export type CamLinesRig = {
  group: THREE.Group;
  setScale: (scale: SceneScale) => void;
  setChains: (chains: EngraveChain[], visible: boolean) => void;
  setBurnProgress: (traveledMm: number) => void;
  headAtProgress: (traveledMm: number) => [number, number] | null;
  dispose: () => void;
};

function makeOverlayMaterial(color: number, opacity: number): THREE.LineBasicMaterial {
  return new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
  });
}

/**
 * `displayChains` are flipped for the 2D canvas (Y-down): `[x, -yPlot]`.
 * BoardScene / 3D extrusion stay in plot Y-up — undo the flip so CAM sits on copper.
 */
function displayChainsToPlot(chains: EngraveChain[]): EngraveChain[] {
  return chains.map((chain) => ({
    ...chain,
    points: chain.points.map(([x, y]) => [x, -y] as [number, number]),
  }));
}

function chainsToPositions(chains: EngraveChain[], z: number): Float32Array {
  let count = 0;
  for (const chain of chains) {
    count += Math.max(0, chain.points.length - 1) * 2;
  }
  const positions = new Float32Array(count * 3);
  let o = 0;
  for (const chain of chains) {
    const pts = chain.points;
    for (let i = 0; i < pts.length - 1; i += 1) {
      positions[o++] = pts[i][0];
      positions[o++] = pts[i][1];
      positions[o++] = z;
      positions[o++] = pts[i + 1][0];
      positions[o++] = pts[i + 1][1];
      positions[o++] = z;
    }
  }
  return positions;
}

function burnPositions(index: EngravePathIndex, traveled: number, z: number): Float32Array {
  if (!(traveled > 0) || index.segments.length === 0) {
    return new Float32Array(0);
  }
  const end = Math.min(traveled, index.totalLength);
  const tmp: number[] = [];
  for (const segment of index.segments) {
    if (segment.start >= end) {
      break;
    }
    const from = segment.from;
    const to =
      segment.end <= end ? segment.to : (pointAtDistance(index, end) ?? segment.to);
    tmp.push(from[0], from[1], z, to[0], to[1], z);
    if (segment.end > end) {
      break;
    }
  }
  return new Float32Array(tmp);
}

function setLinePositions(line: THREE.Line, positions: Float32Array): void {
  const geometry = line.geometry as THREE.BufferGeometry;
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setDrawRange(0, positions.length / 3);
  geometry.attributes.position.needsUpdate = true;
  geometry.computeBoundingSphere();
}

export function createCamLinesRig(initialScale: SceneScale): CamLinesRig {
  const group = new THREE.Group();
  group.name = "cam-preview-layer";
  group.renderOrder = 10;

  const pathGeom = new THREE.BufferGeometry();
  const pathMat = makeOverlayMaterial(PATH_COLOR, 0.55);
  const pathLine = new THREE.LineSegments(pathGeom, pathMat);
  pathLine.frustumCulled = false;
  pathLine.renderOrder = 11;
  pathLine.visible = false;
  group.add(pathLine);

  const burnGeom = new THREE.BufferGeometry();
  const burnMat = makeOverlayMaterial(BURN_COLOR, 0.95);
  const burnLine = new THREE.LineSegments(burnGeom, burnMat);
  burnLine.frustumCulled = false;
  burnLine.renderOrder = 12;
  burnLine.visible = false;
  group.add(burnLine);

  let scale = initialScale;
  let pathIndex: EngravePathIndex = { totalLength: 0, segments: [] };
  let lastBurnMm = -1;
  let lastChains: EngraveChain[] = [];
  let lastVisible = false;

  function rebuildPath() {
    const plotChains = displayChainsToPlot(lastChains);
    pathIndex = buildEngravePathIndex(plotChains);
    lastBurnMm = -1;
    if (!lastVisible || plotChains.length === 0) {
      pathLine.visible = false;
      burnLine.visible = false;
      group.visible = false;
      return;
    }
    const positions = chainsToPositions(plotChains, scale.camPathZ);
    if (positions.length < 6) {
      pathLine.visible = false;
      group.visible = false;
      return;
    }
    setLinePositions(pathLine, positions);
    pathLine.visible = true;
    group.visible = true;
    burnLine.visible = false;
  }

  return {
    group,
    setScale(next) {
      scale = next;
      rebuildPath();
    },
    setChains(chains, visible) {
      lastChains = chains;
      lastVisible = visible;
      rebuildPath();
    },
    setBurnProgress(traveledMm) {
      const clamped = Math.max(0, traveledMm);
      if (Math.abs(clamped - lastBurnMm) < 1e-4 && burnLine.visible === clamped > 0) {
        return;
      }
      lastBurnMm = clamped;
      const positions = burnPositions(pathIndex, clamped, scale.camBurnZ);
      if (positions.length < 6) {
        burnLine.visible = false;
        return;
      }
      setLinePositions(burnLine, positions);
      burnLine.visible = true;
      group.visible = true;
    },
    headAtProgress(traveledMm) {
      return pointAtDistance(pathIndex, traveledMm);
    },
    dispose() {
      pathGeom.dispose();
      burnGeom.dispose();
      pathMat.dispose();
      burnMat.dispose();
    },
  };
}
