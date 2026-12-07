import type { Layer } from "../types";
import type { SourceUnits } from "../sourceUnits";
import {
  ARC,
  CIRCLE,
  IMAGE_PATH,
  IMAGE_REGION,
  IMAGE_SHAPE,
  LAYERED_SHAPE,
  LINE,
  OUTLINE,
  POLYGON,
  RECTANGLE,
  type ImageGraphic,
  type ImageTree,
  type PathSegment,
  type Shape,
  type SizeEnvelope,
} from "./plotTypes";

const SVG_OPEN =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" stroke-linecap="round" stroke-linejoin="round" stroke-width="0" fill-rule="evenodd" clip-rule="evenodd" fill="currentColor" stroke="currentColor"';

/** Same viewBox as tracespace `sizeToViewBox`: plot Y-up size → SVG Y-down box. */
export function viewBoxFromSize(size: SizeEnvelope | undefined): [number, number, number, number] {
  if (!size || size.length !== 4) {
    return [0, 0, 0, 0];
  }
  const [minX, minY, maxX, maxY] = size;
  return [minX, -maxY, maxX - minX, maxY - minY];
}

interface ProjectPictures {
  layerRenderContent: Record<string, string>;
  layerSvgs: Record<string, string>;
  boardTopSvg: string;
  boardBottomSvg: string;
}

/** Layer and board SVG from plot trees. Y is flipped into SVG space, matching the tracespace renderer. */
export function renderProjectPictures(
  layers: Layer[],
  trees: Record<string, ImageTree>,
  viewBox: [number, number, number, number],
  units: SourceUnits,
): ProjectPictures {
  const layerRenderContent: Record<string, string> = {};
  const layerSvgs: Record<string, string> = {};

  for (const layer of layers) {
    const tree = trees[layer.id];
    const content = tree ? renderTree(tree) : "";
    layerRenderContent[layer.id] = content;
    const layerUnits = tree && (tree.units === "mm" || tree.units === "in") ? tree.units : units;
    layerSvgs[layer.id] = `${svgDocument(viewBox, layerUnits)}${content}</svg>`;
  }

  return {
    layerRenderContent,
    layerSvgs,
    boardTopSvg: renderBoardSide(layers, trees, viewBox, "top"),
    boardBottomSvg: renderBoardSide(layers, trees, viewBox, "bottom"),
  };
}

function renderBoardSide(
  layers: Layer[],
  trees: Record<string, ImageTree>,
  viewBox: [number, number, number, number],
  side: "top" | "bottom",
): string {
  const [x, y, width, height] = viewBox;
  const drillId = `drill-${side}`;
  const resistId = `resist-${side}`;
  const mirror =
    side === "bottom" ? ` transform="translate(${num(2 * x + width)},0) scale(-1,1)"` : "";
  const rect = `x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}"`;

  return (
    `${SVG_OPEN} viewBox="${num(x)} ${num(y)} ${num(width)} ${num(height)}">` +
    "<defs>" +
    `<mask id="${drillId}">` +
    `<rect ${rect} fill="#fff"></rect>` +
    `<g color="#000">${joinLayers(layers.filter((layer) => layer.type === "drill"), trees)}</g>` +
    "</mask>" +
    `<mask id="${resistId}">` +
    `<rect ${rect} fill="#fff"></rect>` +
    `<g color="#000">${joinLayers(layersOf(layers, "soldermask", side), trees)}</g>` +
    "</mask>" +
    "</defs>" +
    `<g${mirror}>` +
    `<g mask="url(#${drillId})">` +
    `<rect fill="#666" ${rect}></rect>` +
    `<g color="#c93">${joinLayers(layersOf(layers, "copper", side), trees)}</g>` +
    "</g>" +
    `<g mask="url(#${resistId})">` +
    `<rect fill="#004200" opacity="0.8" ${rect}></rect>` +
    `<g color="#fff">${joinLayers(layersOf(layers, "silkscreen", side), trees)}</g>` +
    "</g>" +
    `<g color="#999">${joinLayers(layersOf(layers, "solderpaste", side), trees)}</g>` +
    "</g></svg>"
  );
}

function layersOf(layers: Layer[], type: string, side: "top" | "bottom"): Layer[] {
  return layers.filter((layer) => layer.type === type && layer.side === side);
}

function joinLayers(layers: Layer[], trees: Record<string, ImageTree>): string {
  return layers.map((layer) => (trees[layer.id] ? renderTree(trees[layer.id]) : "")).join("");
}

function svgDocument(viewBox: [number, number, number, number], units: SourceUnits): string {
  const [, , width, height] = viewBox;
  return (
    `${SVG_OPEN} viewBox="${viewBox.map(num).join(" ")}" ` +
    `width="${num(width)}${units}" height="${num(height)}${units}">`
  );
}

function renderTree(tree: ImageTree): string {
  const ids = { n: 0 };
  return tree.children
    .map((graphic) => renderGraphicSvg(graphic, ids))
    .filter((markup) => markup.length > 0)
    .join("\n");
}

function renderGraphicSvg(graphic: ImageGraphic, ids: { n: number }): string {
  if (graphic.type === IMAGE_SHAPE) {
    return renderShape(graphic.shape, ids);
  }
  if (graphic.type === IMAGE_REGION) {
    const d = pathData(graphic.segments);
    return d ? `<path d="${d}"></path>` : "";
  }
  if (graphic.type === IMAGE_PATH) {
    const d = pathData(graphic.segments);
    return d ? `<path stroke-width="${num(graphic.width)}" fill="none" d="${d}"></path>` : "";
  }
  return "";
}

function renderShape(shape: Shape, ids: { n: number }): string {
  switch (shape.type) {
    case CIRCLE:
      return `<circle cx="${num(shape.cx)}" cy="${num(-shape.cy)}" r="${num(shape.r)}"></circle>`;
    case RECTANGLE: {
      const radius = shape.r ?? 0;
      const round = radius > 0 ? ` rx="${num(radius)}" ry="${num(radius)}"` : "";
      return (
        `<rect x="${num(shape.x)}" y="${num(-shape.y - shape.ySize)}" ` +
        `width="${num(shape.xSize)}" height="${num(shape.ySize)}"${round}></rect>`
      );
    }
    case POLYGON: {
      const points = shape.points.map(([x, y]) => `${num(x)},${num(-y)}`).join(" ");
      return points ? `<polygon points="${points}"></polygon>` : "";
    }
    case OUTLINE: {
      const d = pathData(shape.segments);
      return d ? `<path d="${d}"></path>` : "";
    }
    case LAYERED_SHAPE:
      return renderLayered(shape.shapes, ids);
    default:
      return "";
  }
}

function renderLayered(shapes: Array<Shape & { erase?: boolean }>, ids: { n: number }): string {
  const defs: string[] = [];
  let nodes: string[] = [];

  for (const shape of shapes) {
    const markup = renderShape(shape, ids);
    if (shape.erase && markup) {
      const id = `clip-${ids.n}`;
      ids.n += 1;
      defs.push(`<clipPath id="${id}">${markup}</clipPath>`);
      nodes = [`<g clip-path="url(#${id})">${nodes.join("")}</g>`];
    } else if (markup) {
      nodes.push(markup);
    }
  }

  const body = nodes.join("");
  const defsMarkup = defs.length > 0 ? `<defs>${defs.join("")}</defs>` : "";
  if (!defsMarkup) {
    return nodes.length === 1 ? body : `<g>${body}</g>`;
  }
  return `<g>${defsMarkup}${body}</g>`;
}

/** Plot path → SVG path data. Y is negated. A full circle is two semicircle arcs. */
function pathData(segments: PathSegment[]): string {
  const parts: string[] = [];

  for (let index = 0; index < segments.length; index += 1) {
    const previous = segments[index - 1];
    const segment = segments[index];
    const sx = segment.start[0];
    const sy = segment.start[1];
    const ex = segment.end[0];
    const ey = segment.end[1];
    if (!previous || previous.end[0] !== sx || previous.end[1] !== sy) {
      parts.push(`M${num(sx)} ${num(-sy)}`);
    }
    if (segment.type === LINE) {
      parts.push(`L${num(ex)} ${num(-ey)}`);
      continue;
    }
    if (segment.type !== ARC) {
      continue;
    }
    const delta = segment.end[2] - segment.start[2];
    const sweep = delta < 0 ? "1" : "0";
    let large = Math.abs(delta) <= Math.PI ? "0" : "1";
    if (Math.abs(delta) === Math.PI * 2) {
      const oppositeX = 2 * segment.center[0] - ex;
      const oppositeY = -(2 * segment.center[1] - ey);
      large = "0";
      parts.push(`A${num(segment.radius)} ${num(segment.radius)} 0 0 ${sweep} ${num(oppositeX)} ${num(oppositeY)}`);
    }
    parts.push(
      `A${num(segment.radius)} ${num(segment.radius)} 0 ${large} ${sweep} ${num(ex)} ${num(-ey)}`,
    );
  }

  return parts.join("");
}

function num(value: number): string {
  return String(value);
}
