import { detectSourceUnitsByPhysicalSize, type SourceUnits } from "../sourceUnits";
import type { Layer } from "../types";
import type { GerberTree } from "./parseTypes";
import type { ErasableShape, ImageGraphic, ImageTree, PathSegment, Position, Shape, SizeEnvelope } from "./plotTypes";
import { viewBoxFromSize } from "./renderSvg";

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;

export interface OwnedLayer {
  layer: Layer;
  parseTree: GerberTree;
  plotTree: ImageTree;
}

/**
 * Plot each source with our Gerber/Excellon plotter.
 * Slot `i` is null only when the file cannot be plotted at all —
 * the loader then rejects the project (no tracespace fallback).
 * Unknown AM/ADD/aperture/flash draws and drill hits with missing
 * format/tool/G85 coords are skipped so the rest of the layer stays ours.
 * Missing `%MO` / drill units are filled from sibling layers or board size.
 */
export function readPlotSources(
  sources: Array<{ filename: string; text: string }>,
  identities: Record<string, { type: Layer["type"]; side: Layer["side"] }>,
): Array<OwnedLayer | null> {
  const plotted = sources.map((source) => plotSource(source.text));
  const unitsHint = resolveMissingUnits(plotted);

  const layers: Array<OwnedLayer | null> = [];
  const usedIds = new Set<string>();

  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    let file = plotted[index];
    if (!file) {
      layers.push(null);
      continue;
    }
    if (file.unitsMissing) {
      if (!unitsHint) {
        layers.push(null);
        continue;
      }
      file = applyUnits(file, unitsHint);
    }

    const named = identities[source.filename] ?? { type: null, side: null };
    const identity = file.filetype === "drill"
      ? { type: "drill" as const, side: "all" as const }
      : named;
    let id = source.filename;
    let duplicate = 2;
    while (usedIds.has(id)) {
      id = `${source.filename}__${duplicate}`;
      duplicate += 1;
    }
    usedIds.add(id);

    layers.push({
      layer: {
        id,
        filename: source.filename,
        type: identity.type,
        side: identity.side,
      },
      parseTree: file.parseTree,
      plotTree: file.plotTree,
    });
  }

  return layers;
}

/** Prefer declared sibling units; otherwise guess from the combined plot size. */
function resolveMissingUnits(plotted: Array<PlottedFile | null>): SourceUnits | null {
  let mm = 0;
  let inch = 0;
  const sizes: SizeEnvelope[] = [];
  let needsUnits = false;

  for (const file of plotted) {
    if (!file) {
      continue;
    }
    sizes.push(file.plotTree.size);
    if (file.unitsMissing) {
      needsUnits = true;
      continue;
    }
    if (file.plotTree.units === "mm") {
      mm += 1;
    } else if (file.plotTree.units === "in") {
      inch += 1;
    }
  }

  if (!needsUnits) {
    return null;
  }
  if (mm > 0 && inch === 0) {
    return "mm";
  }
  if (inch > 0 && mm === 0) {
    return "in";
  }

  const board = sumBoxes(sizes);
  if (board.length !== 4) {
    return mm >= inch ? "mm" : "in";
  }
  return detectSourceUnitsByPhysicalSize(viewBoxFromSize(board));
}

function applyUnits(file: PlottedFile, units: SourceUnits): PlottedFile {
  const children = (file.parseTree.children ?? []).filter(
    (child) => (child as { type?: string }).type !== "units",
  );
  return {
    filetype: file.filetype,
    parseTree: {
      ...file.parseTree,
      children: [{ type: "units", units }, ...children],
    } as GerberTree,
    plotTree: {
      ...file.plotTree,
      units,
    },
  };
}

export function boardSize(layers: Array<{ plotTree: { size: SizeEnvelope } }>): SizeEnvelope {
  return sumBoxes(layers.map((layer) => layer.plotTree.size));
}

interface PlottedFile {
  filetype: "gerber" | "drill";
  parseTree: GerberTree;
  plotTree: ImageTree;
  /** True when the file had no `%MO` / drill units and still needs a hint. */
  unitsMissing?: boolean;
}

function plotSource(text: string): PlottedFile | null {
  if (isDrill(text)) {
    return plotDrill(text);
  }
  return plotGerber(text);
}

function isDrill(text: string): boolean {
  if (/%FS/i.test(text)) {
    return false;
  }
  return /(^|\n)\s*M48\b/.test(text) || /(^|\n)\s*T\d+C[\d.]/i.test(text);
}

interface Format {
  zero: "leading" | "trailing";
  absolute: boolean;
  xInt: number;
  xDec: number;
  yInt: number;
  yDec: number;
}

interface Point {
  x: number;
  y: number;
}

type Tool =
  | { kind: "circle"; diameter: number; hole: PolygonHole | null }
  | { kind: "rect"; xSize: number; ySize: number; obround: boolean; hole: PolygonHole | null }
  | { kind: "polygon"; diameter: number; vertices: number; rotation: number; hole: PolygonHole | null }
  | { kind: "macro"; blocks: MacroBlock[]; variables: number[] };

type PolygonHole =
  | { kind: "circle"; diameter: number }
  | { kind: "rect"; xSize: number; ySize: number };

type MacroExpr =
  | number
  | string
  | { op: "+" | "-" | "x" | "/"; left: MacroExpr; right: MacroExpr };

type MacroBlock =
  | { kind: "assign"; name: string; value: MacroExpr }
  | { kind: "prim"; code: string; params: MacroExpr[] };

function plotGerber(text: string): PlottedFile | null {
  const commands = splitGerber(text);
  let format: Format | null = null;
  let units: "in" | "mm" | null = null;
  let absolute = true;
  let interpolation: "line" | "cw" | "ccw" = "line";
  let singleQuadrant = false;
  let region = false;
  let position: Point = { x: 0, y: 0 };
  let operation: "draw" | "move" | "flash" | null = null;
  const tools = new Map<number, Tool>();
  const macros = new Map<string, MacroBlock[]>();
  let tool: Tool | null = null;
  const graphics: ImageGraphic[] = [];
  let path: { region: boolean; tool: Tool | null; segments: PathSegment[] } | null = null;
  const polarity: GerberTree["children"] = [];
  let currentPolarity: "dark" | "clear" = "dark";
  let repeat: {
    nx: number;
    ny: number;
    dx: number;
    dy: number;
    graphicAt: number;
    polarityAt: number;
  } | null = null;

  const closeRepeat = (): void => {
    if (!repeat) {
      return;
    }
    const { nx, ny, dx, dy, graphicAt, polarityAt } = repeat;
    repeat = null;
    const blockGraphics = graphics.slice(graphicAt);
    const blockPolarity = polarity.slice(polarityAt);
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        if (x === 0 && y === 0) {
          continue;
        }
        const shiftX = x * dx;
        const shiftY = y * dy;
        for (const graphic of blockGraphics) {
          graphics.push(translateGraphic(graphic, shiftX, shiftY));
        }
        for (const node of blockPolarity) {
          polarity.push({ ...node });
        }
      }
    }
  };

  const flush = (): void => {
    if (!path || path.segments.length === 0) {
      path = null;
      return;
    }
    const graphic = graphicFromPath(path.segments, path.region, path.tool);
    path = null;
    if (graphic) {
      graphics.push(graphic);
    }
  };

  for (const command of commands) {
    if (command.startsWith("%")) {
      const body = command.slice(1, command.endsWith("*%") ? -2 : -1);
      if (/^FS/i.test(body)) {
        const parsed = parseFormat(body);
        if (parsed) {
          format = parsed;
          absolute = parsed.absolute;
        }
        // Malformed `%FS` — keep going and infer from coordinate tokens.
        continue;
      }
      if (/^MO/i.test(body)) {
        units = /MM/i.test(body) ? "mm" : "in";
        continue;
      }
      if (/^AM/i.test(body)) {
        const macro = parseMacro(body);
        // Broken `%AM` — keep the layer, skip this macro definition.
        if (macro) {
          macros.set(macro.name, macro.blocks);
        }
        continue;
      }
      if (/^ADD/i.test(body)) {
        const defined = parseAperture(body, macros);
        // Unknown / broken `%ADD` — keep the layer, skip this aperture.
        if (defined) {
          tools.set(defined.code, defined.tool);
        }
        continue;
      }
      if (/^LP/i.test(body)) {
        currentPolarity = /C/i.test(body) ? "clear" : "dark";
        polarity.push({ type: "loadPolarity", polarity: currentPolarity });
        continue;
      }
      if (/^SR/i.test(body)) {
        const step = parseStepRepeat(body);
        flush();
        if (!step) {
          // Broken `%SR` — keep the layer, drop any open repeat block.
          closeRepeat();
          continue;
        }
        if (step === "end") {
          closeRepeat();
        } else {
          closeRepeat();
          repeat = {
            nx: step.x,
            ny: step.y,
            dx: step.i,
            dy: step.j,
            graphicAt: graphics.length,
            polarityAt: polarity.length,
          };
        }
        continue;
      }
      continue;
    }

    if (/^G0*4/i.test(command)) {
      continue;
    }

    const gCodes = [...command.matchAll(/G0*(\d+)/gi)].map((match) => Number(match[1]));
    const dCodes = [...command.matchAll(/D0*(\d+)/gi)].map((match) => Number(match[1]));
    for (const code of gCodes) {
      if (code === 1) {
        interpolation = "line";
      } else if (code === 2) {
        interpolation = "cw";
      } else if (code === 3) {
        interpolation = "ccw";
      } else if (code === 74) {
        singleQuadrant = true;
      } else if (code === 75) {
        singleQuadrant = false;
      } else if (code === 90) {
        absolute = true;
      } else if (code === 91) {
        absolute = false;
      } else if (code === 36 || code === 37) {
        flush();
        region = code === 36;
        if (code === 37) {
          polarity.push({ type: "regionMode", region: false });
        }
      } else if (code === 70) {
        units = "in";
      } else if (code === 71) {
        units = "mm";
      }
    }

    const aperture = dCodes.find((code) => code >= 10);
    if (aperture !== undefined) {
      flush();
      // Unknown D-code — clear tool; later flash/draw without a tool are skipped.
      tool = tools.get(aperture) ?? null;
    }

    const opCode = dCodes.find((code) => code >= 1 && code <= 3);
    if (opCode === 1 || opCode === 2 || opCode === 3) {
      operation = opCode === 1 ? "draw" : opCode === 2 ? "move" : "flash";
    }

    const xToken = command.match(/X([+-]?(?:\d+\.\d*|\.\d+|\d+))/i);
    const yToken = command.match(/Y([+-]?(?:\d+\.\d*|\.\d+|\d+))/i);
    const hasCoordinate = xToken !== null || yToken !== null;
    if (!hasCoordinate || operation === null) {
      continue;
    }
    if (!format) {
      format = inferCoordinateFormat(commands, absolute);
    }

    const start = { ...position };
    if (xToken) {
      const value = decodeCoord(xToken[1], format, format.xInt, format.xDec);
      position.x = absolute ? value : position.x + value;
    }
    if (yToken) {
      const value = decodeCoord(yToken[1], format, format.yInt, format.yDec);
      position.y = absolute ? value : position.y + value;
    }

    if (operation === "move") {
      if (region) {
        flush();
      }
      continue;
    }

    if (operation === "flash") {
      flush();
      // Missing tool or unplottable macro — skip this flash, keep the layer.
      if (!tool) {
        continue;
      }
      const shape = flashShape(tool, position);
      if (!shape) {
        continue;
      }
      graphics.push({ type: "imageShape", shape });
      continue;
    }

    const iToken = command.match(/I([+-]?(?:\d+\.\d*|\.\d+|\d+))/i);
    const jToken = command.match(/J([+-]?(?:\d+\.\d*|\.\d+|\d+))/i);
    const i = iToken ? decodeCoord(iToken[1], format, format.xInt, format.xDec) : 0;
    const j = jToken ? decodeCoord(jToken[1], format, format.yInt, format.yDec) : 0;
    const segment = makeSegment(start, position, interpolation, i, j, singleQuadrant);
    if (!path || path.region !== region || path.tool !== tool) {
      flush();
      path = { region, tool, segments: [] };
    }
    path.segments.push(segment);
  }

  flush();
  closeRepeat();
  const resolved = units ?? "mm";
  const children: GerberTree["children"] = [
    { type: "units", units: resolved },
    ...polarity,
  ];

  return {
    filetype: "gerber",
    unitsMissing: units === null,
    parseTree: { type: "root", filetype: "gerber", children } as GerberTree,
    plotTree: {
      type: "image",
      units: resolved,
      size: graphicSize(graphics),
      children: graphics,
    },
  };
}

function plotDrill(text: string): PlottedFile | null {
  const headerEnd = text.search(/(^|\n)\s*%/);
  const header = headerEnd >= 0 ? text.slice(0, headerEnd) : text;
  const body = headerEnd >= 0 ? text.slice(headerEnd).replace(/^\s*%/, "") : "";
  let units: "in" | "mm" | null = null;
  let zero: "leading" | "trailing" = "leading";
  let format: { intDigits: number; decDigits: number } | null = null;
  let absolute = true;
  const tools = new Map<number, number>();
  let diameter = 0;
  let position: Point = { x: 0, y: 0 };
  const graphics: ImageGraphic[] = [];

  const unitsLine = header.match(/(?:INCH|METRIC)\s*,\s*[LT]Z\s*,\s*(\d+)\.(\d+)/i);
  if (unitsLine) {
    format = { intDigits: unitsLine[1].length, decDigits: unitsLine[2].length };
  }
  const fileFormat = header.match(/FILE_FORMAT\s*=\s*(\d+)\s*:\s*(\d+)/i)
    ?? header.match(/FORMAT\s*=\s*\{?\s*(\d+)\s*:\s*(\d+)/i);
  if (fileFormat) {
    format = { intDigits: Number(fileFormat[1]), decDigits: Number(fileFormat[2]) };
  }
  if (/METRIC/i.test(header)) {
    units = "mm";
  } else if (/INCH/i.test(header)) {
    units = "in";
  }
  if (/TZ/i.test(header)) {
    zero = "trailing";
  }

  for (const tool of header.matchAll(/T0*(\d+)\s*C\s*([0-9.]+)/gi)) {
    tools.set(Number(tool[1]), Number(tool[2]));
  }

  const tokens = body
    .split(/\*|[\r\n]+/)
    .map((line) => line.replace(/;.*$/, "").trim())
    .filter((line) => line.length > 0);

  for (const token of tokens) {
    if (/M71/i.test(token)) {
      units = "mm";
    } else if (/M72|G70/i.test(token)) {
      units = "in";
    } else if (/G71/i.test(token)) {
      units = "mm";
    }
    if (/G90/i.test(token)) {
      absolute = true;
    } else if (/G91/i.test(token)) {
      absolute = false;
    }

    const defined = token.match(/^T0*(\d+)\s*C\s*([0-9.]+)/i);
    if (defined) {
      tools.set(Number(defined[1]), Number(defined[2]));
      diameter = Number(defined[2]);
      continue;
    }
    const selected = token.match(/^T0*(\d+)\s*$/i);
    if (selected) {
      diameter = tools.get(Number(selected[1])) ?? 0;
      continue;
    }
    if (!/[XY]/i.test(token)) {
      continue;
    }
    // Integer XY without a known format — skip this hit, keep the drill file.
    if (!format && /[XY][+-]?\d+(?:[^\d.]|$)/i.test(token) && !/[XY][+-]?(?:\d+\.\d*|\.\d+)/i.test(token)) {
      continue;
    }

    const points = coordinatePairs(token);
    const decode = (raw: string | undefined, current: number): number | null => {
      if (raw === undefined) {
        return current;
      }
      if (!format && !raw.includes(".")) {
        return null;
      }
      const value = format
        ? decodeCoord(raw, { zero, absolute, xInt: format.intDigits, xDec: format.decDigits, yInt: format.intDigits, yDec: format.decDigits }, format.intDigits, format.decDigits)
        : Number(raw);
      return absolute ? value : current + value;
    };

    if (/G85/i.test(token)) {
      // Broken slot or no tool — skip this G85, keep the rest.
      if (points.length < 2 || !(diameter > 0)) {
        continue;
      }
      const startX = decode(points[0].x, position.x);
      const startY = decode(points[0].y, position.y);
      const endX = decode(points[1].x, startX ?? position.x);
      const endY = decode(points[1].y, startY ?? position.y);
      if (startX === null || startY === null || endX === null || endY === null) {
        continue;
      }
      position = { x: endX, y: endY };
      graphics.push({
        type: "imagePath",
        width: diameter,
        segments: [{ type: "line", start: [startX, startY], end: [endX, endY] }],
      });
      continue;
    }

    const x = decode(points[0]?.x, position.x);
    const y = decode(points[0]?.y, position.y);
    // Undecodable coords or no tool selected — skip this hit.
    if (x === null || y === null || !(diameter > 0)) {
      continue;
    }
    position = { x, y };
    graphics.push({
      type: "imageShape",
      shape: { type: "circle", cx: x, cy: y, r: diameter / 2 },
    });
  }

  const resolved = units ?? "mm";
  return {
    filetype: "drill",
    unitsMissing: units === null,
    parseTree: {
      type: "root",
      filetype: "drill",
      children: [{ type: "units", units: resolved }],
    } as GerberTree,
    plotTree: {
      type: "image",
      units: resolved,
      size: graphicSize(graphics),
      children: graphics,
    },
  };
}

function splitGerber(text: string): string[] {
  const commands: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    if (/\s/.test(text[cursor])) {
      cursor += 1;
      continue;
    }
    if (text[cursor] === "%") {
      const close = text.indexOf("%", cursor + 1);
      if (close < 0) {
        break;
      }
      commands.push(text.slice(cursor, close + 1));
      cursor = close + 1;
      continue;
    }
    const close = text.indexOf("*", cursor);
    if (close < 0) {
      break;
    }
    const command = text.slice(cursor, close).replace(/\s+/g, "");
    if (command.length > 0) {
      commands.push(command);
    }
    cursor = close + 1;
  }
  return commands;
}

function parseFormat(body: string): Format | null {
  const match = body.match(/FS([LT])([AI])X(\d)(\d)Y(\d)(\d)/i);
  if (!match) {
    return null;
  }
  return {
    zero: match[1].toUpperCase() === "T" ? "trailing" : "leading",
    absolute: match[2].toUpperCase() !== "I",
    xInt: Number(match[3]),
    xDec: Number(match[4]),
    yInt: Number(match[5]),
    yDec: Number(match[6]),
  };
}

/**
 * When `%FS` is missing, pick int/dec places from the widest undotted token
 * and zero-suppression from leading/trailing zeros (tracespace-style).
 */
function inferCoordinateFormat(commands: string[], absolute: boolean): Format {
  let maxDigits = 0;
  let zero: "leading" | "trailing" = "leading";
  let decidedZero = false;

  for (const command of commands) {
    if (command.startsWith("%")) {
      continue;
    }
    for (const match of command.matchAll(/[XYIJ]([+-]?(?:\d+\.\d*|\.\d+|\d+))/gi)) {
      const raw = match[1];
      if (raw.includes(".")) {
        if (!decidedZero) {
          zero = "leading";
          decidedZero = true;
        }
        continue;
      }
      const digits = raw.startsWith("+") || raw.startsWith("-") ? raw.slice(1) : raw;
      if (digits.length === 0) {
        continue;
      }
      maxDigits = Math.max(maxDigits, digits.length);
      if (decidedZero) {
        continue;
      }
      if (digits.endsWith("0") && digits !== "0") {
        zero = "leading";
        decidedZero = true;
      } else if (digits.startsWith("0") && digits !== "0") {
        zero = "trailing";
        decidedZero = true;
      }
    }
  }

  const [intDigits, decDigits] = fitCoordinatePlaces(maxDigits);
  return {
    zero,
    absolute,
    xInt: intDigits,
    xDec: decDigits,
    yInt: intDigits,
    yDec: decDigits,
  };
}

/** Prefer common Gerber widths (2.4, 2.5, 3.5, …) that cover `maxDigits`. */
function fitCoordinatePlaces(maxDigits: number): [number, number] {
  if (maxDigits <= 0) {
    return [2, 4];
  }
  const candidates: Array<[number, number]> = [
    [2, 3],
    [2, 4],
    [2, 5],
    [2, 6],
    [3, 3],
    [3, 4],
    [3, 5],
    [3, 6],
    [4, 4],
    [4, 5],
    [4, 6],
  ];
  for (const pair of candidates) {
    if (pair[0] + pair[1] >= maxDigits) {
      return pair;
    }
  }
  return [Math.max(2, maxDigits - 6), 6];
}

function parseMacro(body: string): { name: string; blocks: MacroBlock[] } | null {
  const match = body.match(/^AM([^*]+)\*([\s\S]*)$/i);
  if (!match) {
    return null;
  }
  const blocks: MacroBlock[] = [];
  for (const raw of match[2].split("*").map((part) => part.trim()).filter((part) => part.length > 0)) {
    if (/^0(?!\d|\.)/.test(raw)) {
      continue;
    }
    const assignment = raw.match(/^(\$\d+)=([\s\S]+)$/);
    if (assignment) {
      const value = compileExpr(assignment[2]);
      if (value === null) {
        return null;
      }
      blocks.push({ kind: "assign", name: assignment[1], value });
      continue;
    }
    const pieces = raw.split(",").map((part) => part.trim()).filter((part) => part.length > 0);
    const code = normalizeMacroCode(pieces[0] ?? "");
    if (!code) {
      return null;
    }
    const params: MacroExpr[] = [];
    for (const piece of pieces.slice(1)) {
      const value = compileExpr(piece);
      if (value === null) {
        return null;
      }
      params.push(value);
    }
    blocks.push({ kind: "prim", code, params });
  }
  return { name: match[1], blocks };
}

/** Standard AM primitives we draw. Unknown numeric codes are kept and skipped at flash. */
const MACRO_CODES = new Set(["1", "2", "4", "5", "6", "7", "20", "21", "22"]);

function normalizeMacroCode(code: string): string | null {
  if (!/^\d+$/.test(code)) {
    return null;
  }
  return String(Number(code));
}

function compileExpr(input: string): MacroExpr | null {
  const trimmed = input.trim();
  if (/^[+-]?(?:\d+\.\d*|\.\d+|\d+)$/.test(trimmed)) {
    return Number(trimmed);
  }
  if (/^\$\d+$/.test(trimmed)) {
    return trimmed;
  }
  const tokens = tokenizeExpr(trimmed);
  if (!tokens) {
    return null;
  }
  return parseExpr(tokens);
}

type ExprToken =
  | { kind: "num"; value: number }
  | { kind: "var"; name: string }
  | { kind: "op"; value: "+" | "-" | "x" | "/" | "(" | ")" };

function tokenizeExpr(input: string): ExprToken[] | null {
  const tokens: ExprToken[] = [];
  let cursor = 0;
  while (cursor < input.length) {
    const rest = input.slice(cursor);
    if (/^\s/.test(rest)) {
      cursor += 1;
      continue;
    }
    const variable = /^\$\d+/.exec(rest);
    if (variable) {
      tokens.push({ kind: "var", name: variable[0] });
      cursor += variable[0].length;
      continue;
    }
    const number = /^[+-]?(?:\d+\.\d*|\.\d+|\d+)/.exec(rest);
    if (number) {
      tokens.push({ kind: "num", value: Number(number[0]) });
      cursor += number[0].length;
      continue;
    }
    const symbol = rest[0];
    if (symbol === "X" || symbol === "x") {
      tokens.push({ kind: "op", value: "x" });
      cursor += 1;
      continue;
    }
    if (symbol === "+" || symbol === "-" || symbol === "/" || symbol === "(" || symbol === ")") {
      tokens.push({ kind: "op", value: symbol });
      cursor += 1;
      continue;
    }
    return null;
  }
  return tokens;
}

function parseExpr(tokens: ExprToken[]): MacroExpr | null {
  let cursor = 0;
  const peek = (): ExprToken | undefined => tokens[cursor];
  const primary = (): MacroExpr | null => {
    const token = tokens[cursor];
    cursor += 1;
    if (!token) {
      return null;
    }
    if (token.kind === "num") {
      return token.value;
    }
    if (token.kind === "var") {
      return token.name;
    }
    if (token.value !== "(") {
      return null;
    }
    const inner = addition();
    const close = tokens[cursor];
    cursor += 1;
    if (!inner || !close || close.kind !== "op" || close.value !== ")") {
      return null;
    }
    return inner;
  };
  const multiplication = (): MacroExpr | null => {
    let expr = primary();
    if (expr === null) {
      return null;
    }
    while (true) {
      const next = peek();
      if (!next || next.kind !== "op" || (next.value !== "x" && next.value !== "/")) {
        break;
      }
      const op = next.value;
      cursor += 1;
      const right = primary();
      if (right === null) {
        return null;
      }
      expr = { op, left: expr, right };
    }
    return expr;
  };
  const addition = (): MacroExpr | null => {
    let expr = multiplication();
    if (expr === null) {
      return null;
    }
    while (true) {
      const next = peek();
      if (!next) {
        break;
      }
      if (next.kind === "num") {
        const right = multiplication();
        if (right === null) {
          return null;
        }
        expr = { op: "+", left: expr, right };
        continue;
      }
      if (next.kind === "op" && (next.value === "+" || next.value === "-")) {
        cursor += 1;
        const right = multiplication();
        if (right === null) {
          return null;
        }
        expr = { op: next.value, left: expr, right };
        continue;
      }
      break;
    }
    return expr;
  };
  const expr = addition();
  if (expr === null || cursor !== tokens.length) {
    return null;
  }
  return expr;
}

function solveExpr(expr: MacroExpr, variables: Map<string, number>): number {
  if (typeof expr === "number") {
    return expr;
  }
  if (typeof expr === "string") {
    return variables.get(expr) ?? 0;
  }
  const left = solveExpr(expr.left, variables);
  const right = solveExpr(expr.right, variables);
  if (expr.op === "+") {
    return left + right;
  }
  if (expr.op === "-") {
    return left - right;
  }
  if (expr.op === "x") {
    return left * right;
  }
  return left / right;
}

function parseAperture(
  body: string,
  macros: Map<string, MacroBlock[]>,
): { code: number; tool: Tool } | null {
  const match = body.match(/^ADD0*(\d+)([A-Z].*?)(?:,(.*))?$/i);
  if (!match) {
    return null;
  }
  const code = Number(match[1]);
  const name = match[2];
  const params = (match[3] ?? "").split("X").filter((part) => part.length > 0).map(Number);
  if (/^[CROP]$/i.test(name)) {
    const shape = name.toUpperCase();
    if (shape === "C") {
      return { code, tool: { kind: "circle", diameter: params[0] ?? 0, hole: apertureHole(params.slice(1)) } };
    }
    if (shape === "P") {
      const hole = apertureHole(params.slice(3));
      return {
        code,
        tool: {
          kind: "polygon",
          diameter: params[0] ?? 0,
          vertices: params[1] ?? 0,
          rotation: params[2] ?? 0,
          hole,
        },
      };
    }
    return {
      code,
      tool: {
        kind: "rect",
        xSize: params[0] ?? 0,
        ySize: params.length >= 2 ? (params[1] ?? 0) : (params[0] ?? 0),
        obround: shape === "O",
        hole: apertureHole(params.slice(2)),
      },
    };
  }

  const blocks = macros.get(name);
  if (!blocks) {
    return null;
  }
  return { code, tool: { kind: "macro", blocks, variables: params } };
}

function apertureHole(extra: number[]): PolygonHole | null {
  if (extra.length === 1) {
    return { kind: "circle", diameter: extra[0] };
  }
  if (extra.length === 2) {
    return { kind: "rect", xSize: extra[0], ySize: extra[1] };
  }
  return null;
}

function flashShape(tool: Tool, at: Point): Shape | null {
  if (tool.kind === "circle") {
    const radius = tool.diameter / 2;
    if (!tool.hole) {
      return { type: "circle", cx: at.x, cy: at.y, r: radius };
    }
    return outlineWithHole([fullCircle(at.x, at.y, radius)], tool.hole, at);
  }
  if (tool.kind === "rect") {
    const x = at.x - tool.xSize / 2;
    const y = at.y - tool.ySize / 2;
    const corner = tool.obround ? Math.min(tool.xSize, tool.ySize) / 2 : undefined;
    if (!tool.hole) {
      const shape: Shape = { type: "rectangle", x, y, xSize: tool.xSize, ySize: tool.ySize };
      if (corner !== undefined) {
        shape.r = corner;
      }
      return shape;
    }
    return outlineWithHole(rectangleSegments(x, y, tool.xSize, tool.ySize, corner), tool.hole, at);
  }
  if (tool.kind === "polygon") {
    const points = regularPolygon(at.x, at.y, tool.diameter, tool.vertices, tool.rotation);
    if (!tool.hole) {
      return { type: "polygon", points };
    }
    return outlineWithHole(closedLines(points), tool.hole, at);
  }

  const variables = new Map<string, number>();
  tool.variables.forEach((value, index) => {
    variables.set(`$${index + 1}`, value);
  });
  const shapes: ErasableShape[] = [];
  let sawPrimitive = false;
  for (const block of tool.blocks) {
    if (block.kind === "assign") {
      variables.set(block.name, solveExpr(block.value, variables));
      continue;
    }
    sawPrimitive = true;
    const params = block.params.map((param) => solveExpr(param, variables));
    shapes.push(...macroShapes(block.code, params, at));
  }
  // Unknown-only macros draw nothing; keep the layer (no tracespace fallback).
  if (sawPrimitive && shapes.length === 0) {
    return { type: "layeredShape", shapes: [] };
  }
  return { type: "layeredShape", shapes };
}

function macroShapes(code: string, params: number[], at: Point): ErasableShape[] {
  if (!MACRO_CODES.has(code)) {
    return [];
  }
  if (code === "6") {
    return macroMoire(params, at);
  }
  if (code === "7") {
    return [macroThermal(params, at)];
  }
  const shape = macroShape(code, params, at);
  return shape ? [shape] : [];
}

function macroShape(code: string, params: number[], at: Point): ErasableShape | null {
  if (code === "2" || code === "20") {
    return macroVector(params, at);
  }
  if (code === "22") {
    return macroLowerLeft(params, at);
  }
  if (code === "5") {
    return macroPolygon(params, at);
  }
  if (code === "4") {
    return macroOutline(params, at);
  }
  if (code === "21") {
    const [exposure, width, height, cx, cy, rotation] = params;
    const halfW = (width ?? 0) / 2;
    const halfH = (height ?? 0) / 2;
    const origin: Position = [cx ?? 0, cy ?? 0];
    const corners: Position[] = [
      [origin[0] - halfW, origin[1] - halfH],
      [origin[0] + halfW, origin[1] - halfH],
      [origin[0] + halfW, origin[1] + halfH],
      [origin[0] - halfW, origin[1] + halfH],
    ];
    return {
      type: "polygon",
      erase: exposure === 0,
      points: corners.map((point) => rotate(point, [at.x, at.y], rotation ?? 0)),
    };
  }
  if (code === "1") {
    const [exposure, diameter, cx, cy, rotation] = params;
    const [x, y] = rotate([cx ?? 0, cy ?? 0], [at.x, at.y], rotation ?? 0);
    return { type: "circle", erase: exposure === 0, cx: x, cy: y, r: (diameter ?? 0) / 2 };
  }
  return null;
}

/** AM outline primitive (code 4): exposure, vertexCount, x/y…, rotation. */
function macroOutline(params: number[], at: Point): ErasableShape | null {
  if (params.length < 4) {
    return null;
  }
  const exposure = params[0] ?? 1;
  const rotation = params[params.length - 1] ?? 0;
  // params[1] is vertex count; coordinates follow until the trailing rotation.
  const coords = params.slice(2, -1);
  if (coords.length < 4 || coords.length % 2 !== 0) {
    return null;
  }
  const points: Position[] = [];
  for (let index = 0; index + 1 < coords.length; index += 2) {
    points.push(rotate([coords[index], coords[index + 1]], [at.x, at.y], rotation));
  }
  return { type: "polygon", erase: exposure === 0, points };
}

function macroVector(params: number[], at: Point): ErasableShape | null {
  const [exposure, width, x1, y1, x2, y2, rotation] = params;
  const dx = (x2 ?? 0) - (x1 ?? 0);
  const dy = (y2 ?? 0) - (y1 ?? 0);
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) {
    return null;
  }
  const half = (width ?? 0) / 2;
  const ox = (half * dy) / length;
  const oy = (half * dx) / length;
  const corners: Position[] = [
    [(x1 ?? 0) + ox, (y1 ?? 0) - oy],
    [(x2 ?? 0) + ox, (y2 ?? 0) - oy],
    [(x2 ?? 0) - ox, (y2 ?? 0) + oy],
    [(x1 ?? 0) - ox, (y1 ?? 0) + oy],
  ];
  return {
    type: "polygon",
    erase: exposure === 0,
    points: corners.map((point) => rotate(point, [at.x, at.y], rotation ?? 0)),
  };
}

function macroLowerLeft(params: number[], at: Point): ErasableShape {
  const [exposure, width, height, x, y, rotation] = params;
  const corners: Position[] = [
    [x ?? 0, y ?? 0],
    [(x ?? 0) + (width ?? 0), y ?? 0],
    [(x ?? 0) + (width ?? 0), (y ?? 0) + (height ?? 0)],
    [x ?? 0, (y ?? 0) + (height ?? 0)],
  ];
  return {
    type: "polygon",
    erase: exposure === 0,
    points: corners.map((point) => rotate(point, [at.x, at.y], rotation ?? 0)),
  };
}

function macroPolygon(params: number[], at: Point): ErasableShape {
  const [exposure, vertices, cx, cy, diameter, degrees] = params;
  const radius = (diameter ?? 0) / 2;
  const count = Number.isFinite(vertices) && vertices > 0 ? Math.trunc(vertices) : 0;
  const step = (2 * Math.PI) / vertices;
  const points: Position[] = [];
  for (let index = 0; index < count; index += 1) {
    const theta = step * index;
    points.push(rotate([
      (cx ?? 0) + radius * Math.cos(theta),
      (cy ?? 0) + radius * Math.sin(theta),
    ], [at.x, at.y], degrees ?? 0));
  }
  return { type: "polygon", erase: exposure === 0, points };
}

function macroMoire(params: number[], at: Point): ErasableShape[] {
  const [cx0, cy0, diameter, ringThickness, ringGap, ringCount, lineThickness, lineLength, rotation] = params;
  const [cx, cy] = rotate([cx0 ?? 0, cy0 ?? 0], [at.x, at.y], rotation ?? 0);
  const halfLineThickness = (lineThickness ?? 0) / 2;
  const halfLineLength = (lineLength ?? 0) / 2;
  const radii: number[] = [];
  let drawn = 0;
  let remaining = diameter ?? 0;
  while (remaining >= 0 && drawn < (ringCount ?? 0)) {
    const radius = remaining / 2;
    const hole = radius - (ringThickness ?? 0);
    radii.push(radius);
    if (hole > 0) {
      radii.push(hole);
    }
    drawn += 1;
    remaining = 2 * (hole - (ringGap ?? 0));
  }
  const turn = (point: Position): Position => rotate(point, [at.x, at.y], rotation ?? 0);
  const vertical: Position[] = [
    [(cx0 ?? 0) - halfLineThickness, (cy0 ?? 0) - halfLineLength],
    [(cx0 ?? 0) + halfLineThickness, (cy0 ?? 0) - halfLineLength],
    [(cx0 ?? 0) + halfLineThickness, (cy0 ?? 0) + halfLineLength],
    [(cx0 ?? 0) - halfLineThickness, (cy0 ?? 0) + halfLineLength],
  ];
  const horizontal: Position[] = [
    [(cx0 ?? 0) - halfLineLength, (cy0 ?? 0) - halfLineThickness],
    [(cx0 ?? 0) + halfLineLength, (cy0 ?? 0) - halfLineThickness],
    [(cx0 ?? 0) + halfLineLength, (cy0 ?? 0) + halfLineThickness],
    [(cx0 ?? 0) - halfLineLength, (cy0 ?? 0) + halfLineThickness],
  ];
  return [
    {
      type: "outline",
      segments: radii.map((radius) => ({
        type: "arc" as const,
        start: [cx + radius, cy, 0] as [number, number, number],
        end: [cx + radius, cy, TWO_PI] as [number, number, number],
        center: [cx, cy] as Position,
        radius,
      })),
    },
    { type: "polygon", points: vertical.map(turn) },
    { type: "polygon", points: horizontal.map(turn) },
  ];
}

function macroThermal(params: number[], at: Point): ErasableShape {
  const [cx0, cy0, outerDiameter, innerDiameter, gap, rotation] = params;
  const center = rotate([cx0 ?? 0, cy0 ?? 0], [at.x, at.y], rotation ?? 0);
  const outerRadius = (outerDiameter ?? 0) / 2;
  const innerRadius = (innerDiameter ?? 0) / 2;
  const halfGap = (gap ?? 0) / 2;
  const outerReach = Math.sqrt(outerRadius ** 2 - halfGap ** 2);
  const innerSquare = innerRadius ** 2 - halfGap ** 2;
  const innerReach = innerSquare >= 0 ? Math.sqrt(innerSquare) : halfGap;
  const segments: PathSegment[] = [];
  for (const turn of [0, 90, 180, 270]) {
    const points = [
      [innerReach, halfGap],
      [outerReach, halfGap],
      [halfGap, outerReach],
      [halfGap, innerReach],
    ].map((point) => rotate(rotate(point as Position, [cx0 ?? 0, cy0 ?? 0], turn), [at.x, at.y], rotation ?? 0));
    segments.push(
      { type: "line", start: points[0], end: points[1] },
      arcSegment(
        { x: points[1][0], y: points[1][1] },
        { x: points[2][0], y: points[2][1] },
        { x: center[0], y: center[1] },
        outerRadius,
        "ccw",
      ),
      { type: "line", start: points[2], end: points[3] },
    );
    if (points[0][0] !== points[3][0] || points[0][1] !== points[3][1]) {
      segments.push(arcSegment(
        { x: points[3][0], y: points[3][1] },
        { x: points[0][0], y: points[0][1] },
        { x: center[0], y: center[1] },
        innerRadius,
        "cw",
      ));
    }
  }
  return { type: "outline", segments };
}

function regularPolygon(cx: number, cy: number, diameter: number, vertices: number, rotation: number): Position[] {
  const radius = diameter / 2;
  const count = Number.isFinite(vertices) && vertices > 0 ? Math.trunc(vertices) : 0;
  const step = TWO_PI / vertices;
  const offset = (rotation * Math.PI) / 180;
  const points: Position[] = [];
  for (let index = 0; index < count; index += 1) {
    const theta = step * index + offset;
    points.push([cx + radius * Math.cos(theta), cy + radius * Math.sin(theta)]);
  }
  return points;
}

function closedLines(points: Position[]): PathSegment[] {
  return points.map((start, index) => ({
    type: "line" as const,
    start,
    end: points[(index + 1) % points.length],
  }));
}

function fullCircle(cx: number, cy: number, radius: number): PathSegment {
  return {
    type: "arc",
    start: [cx + radius, cy, 0],
    end: [cx + radius, cy, TWO_PI],
    center: [cx, cy],
    radius,
  };
}

function rectangleSegments(
  x: number,
  y: number,
  xSize: number,
  ySize: number,
  corner?: number,
): PathSegment[] {
  if (corner === xSize / 2) {
    return [
      { type: "line", start: [x + xSize, y + corner], end: [x + xSize, y + ySize - corner] },
      {
        type: "arc",
        start: [x + xSize, y + ySize - corner, 0],
        end: [x, y + ySize - corner, Math.PI],
        center: [x + corner, y + ySize - corner],
        radius: corner,
      },
      { type: "line", start: [x, y + ySize - corner], end: [x, y + corner] },
      {
        type: "arc",
        start: [x, y + corner, Math.PI],
        end: [x + xSize, y + corner, TWO_PI],
        center: [x + corner, y + corner],
        radius: corner,
      },
    ];
  }
  if (corner === ySize / 2) {
    return [
      { type: "line", start: [x + corner, y], end: [x + xSize - corner, y] },
      {
        type: "arc",
        start: [x + xSize - corner, y, -HALF_PI],
        end: [x + xSize - corner, y + ySize, HALF_PI],
        center: [x + xSize - corner, y + corner],
        radius: corner,
      },
      { type: "line", start: [x + xSize - corner, y + ySize], end: [x + corner, y + ySize] },
      {
        type: "arc",
        start: [x + corner, y + ySize, HALF_PI],
        end: [x + corner, y, 3 * HALF_PI],
        center: [x + corner, y + corner],
        radius: corner,
      },
    ];
  }
  return closedLines([
    [x, y],
    [x + xSize, y],
    [x + xSize, y + ySize],
    [x, y + ySize],
  ]);
}

function outlineWithHole(outer: PathSegment[], hole: PolygonHole, at: Point): Shape {
  const segments = [...outer];
  if (hole.kind === "circle") {
    segments.push(fullCircle(at.x, at.y, hole.diameter / 2));
  } else {
    segments.push(...rectangleSegments(
      at.x - hole.xSize / 2,
      at.y - hole.ySize / 2,
      hole.xSize,
      hole.ySize,
    ));
  }
  return { type: "outline", segments };
}

function parseStepRepeat(
  body: string,
): "end" | { x: number; y: number; i: number; j: number } | null {
  const rest = body.slice(2).replace(/\s+/g, "");
  if (rest.length === 0) {
    return "end";
  }
  // Accept XYIJ values even if the command has trailing junk (tracespace-style).
  const found = [...rest.matchAll(/([XYIJ])([+-]?(?:\d+\.\d*|\.\d+|\d+))/gi)];
  if (found.length === 0) {
    return null;
  }
  const axes: Record<string, number> = {};
  for (const match of found) {
    axes[match[1].toLowerCase()] = Number(match[2]);
  }
  const count = (value: number | undefined): number => {
    if (value === undefined || !Number.isFinite(value)) {
      return 1;
    }
    const whole = Math.trunc(value);
    return whole < 1 ? 1 : whole;
  };
  return { x: count(axes.x), y: count(axes.y), i: axes.i ?? 0, j: axes.j ?? 0 };
}

function translateGraphic(graphic: ImageGraphic, dx: number, dy: number): ImageGraphic {
  if (graphic.type === "imageShape") {
    return { type: "imageShape", shape: translateShape(graphic.shape, dx, dy) };
  }
  if (graphic.type === "imagePath") {
    return {
      type: "imagePath",
      width: graphic.width,
      segments: graphic.segments.map((segment) => translateSegment(segment, dx, dy)),
    };
  }
  return {
    type: "imageRegion",
    segments: graphic.segments.map((segment) => translateSegment(segment, dx, dy)),
  };
}

function translateShape(shape: Shape, dx: number, dy: number): Shape {
  if (shape.type === "circle") {
    return { type: "circle", cx: shape.cx + dx, cy: shape.cy + dy, r: shape.r };
  }
  if (shape.type === "rectangle") {
    const moved: Shape = {
      type: "rectangle",
      x: shape.x + dx,
      y: shape.y + dy,
      xSize: shape.xSize,
      ySize: shape.ySize,
    };
    if (shape.r !== undefined) {
      moved.r = shape.r;
    }
    return moved;
  }
  if (shape.type === "polygon") {
    return {
      type: "polygon",
      points: shape.points.map((point) => [point[0] + dx, point[1] + dy]),
    };
  }
  if (shape.type === "outline") {
    return {
      type: "outline",
      segments: shape.segments.map((segment) => translateSegment(segment, dx, dy)),
    };
  }
  return {
    type: "layeredShape",
    shapes: shape.shapes.map((child) => {
      const moved = translateShape(child, dx, dy) as ErasableShape;
      if ("erase" in child) {
        moved.erase = child.erase;
      }
      return moved;
    }),
  };
}

function translateSegment(segment: PathSegment, dx: number, dy: number): PathSegment {
  if (segment.type === "line") {
    return {
      type: "line",
      start: [segment.start[0] + dx, segment.start[1] + dy],
      end: [segment.end[0] + dx, segment.end[1] + dy],
    };
  }
  return {
    type: "arc",
    start: [segment.start[0] + dx, segment.start[1] + dy, segment.start[2]],
    end: [segment.end[0] + dx, segment.end[1] + dy, segment.end[2]],
    center: [segment.center[0] + dx, segment.center[1] + dy],
    radius: segment.radius,
  };
}

function rotate(point: Position, origin: Position, degrees: number): Position {
  const radians = (degrees * Math.PI) / 180;
  const sine = Math.sin(radians);
  const cosine = Math.cos(radians);
  return [
    point[0] * cosine - point[1] * sine + origin[0],
    point[0] * sine + point[1] * cosine + origin[1],
  ];
}

function makeSegment(
  start: Point,
  end: Point,
  interpolation: "line" | "cw" | "ccw",
  i: number,
  j: number,
  singleQuadrant: boolean,
): PathSegment {
  if (interpolation === "line") {
    return { type: "line", start: [start.x, start.y], end: [end.x, end.y] };
  }
  const radius = Math.sqrt(i * i + j * j);
  if (singleQuadrant && start.x === end.x && start.y === end.y) {
    return { type: "line", start: [start.x, start.y], end: [end.x, end.y] };
  }
  const direction = interpolation === "ccw" ? "ccw" : "cw";
  if (singleQuadrant) {
    const centers = arcCenters(start, end, radius);
    let best: PathSegment | null = null;
    let bestSweep = Infinity;
    for (const center of centers) {
      const arc = arcSegment(start, end, center, radius, direction);
      const sweep = Math.abs(arc.end[2] - arc.start[2]);
      if (sweep < bestSweep) {
        best = arc;
        bestSweep = sweep;
      }
    }
    return best ?? { type: "line", start: [start.x, start.y], end: [end.x, end.y] };
  }
  return arcSegment(start, end, { x: start.x + i, y: start.y + j }, radius, direction);
}

function arcCenters(start: Point, end: Point, radius: number): Point[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const span = Math.hypot(dx, dy);
  if (radius <= span / 2) {
    return [{ x: start.x + dx / 2, y: start.y + dy / 2 }];
  }
  const scale = Math.sqrt((4 * radius * radius) / (span * span) - 1);
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;
  const offsetX = (dy * scale) / 2;
  const offsetY = (dx * scale) / 2;
  return [
    { x: midX + offsetX, y: midY - offsetY },
    { x: midX - offsetX, y: midY + offsetY },
  ];
}

function arcSegment(
  start: Point,
  end: Point,
  center: Point,
  radius: number,
  direction: "cw" | "ccw",
): Extract<PathSegment, { type: "arc" }> {
  let startAngle = Math.atan2(start.y - center.y, start.x - center.x);
  let endAngle = Math.atan2(end.y - center.y, end.x - center.x);
  if (direction === "ccw") {
    endAngle = endAngle > startAngle ? endAngle : endAngle + TWO_PI;
  } else {
    startAngle = startAngle > endAngle ? startAngle : startAngle + TWO_PI;
  }
  return {
    type: "arc",
    start: [start.x, start.y, startAngle],
    end: [end.x, end.y, endAngle],
    center: [center.x, center.y],
    radius,
  };
}

function graphicFromPath(segments: PathSegment[], region: boolean, tool: Tool | null): ImageGraphic | null {
  if (region) {
    return { type: "imageRegion", segments };
  }
  if (tool?.kind === "circle") {
    return { type: "imagePath", width: tool.diameter, segments };
  }
  if (tool?.kind === "rect" && !tool.obround) {
    return rectStroke(segments, tool.xSize, tool.ySize);
  }
  return null;
}

/** One polygon per straight segment. The quadrant test matches tracespace, including `ex - ey`. */
function rectStroke(segments: PathSegment[], xSize: number, ySize: number): ImageGraphic {
  const shapes = segments
    .filter((segment): segment is Extract<PathSegment, { type: "line" }> => segment.type === "line")
    .map((segment) => rectStrokePolygon(segment, xSize, ySize));
  return { type: "imageShape", shape: { type: "layeredShape", shapes } };
}

function rectStrokePolygon(
  segment: Extract<PathSegment, { type: "line" }>,
  xSize: number,
  ySize: number,
): ErasableShape {
  const [sx, sy] = segment.start;
  const [ex, ey] = segment.end;
  const xOffset = xSize / 2;
  const yOffset = ySize / 2;
  const theta = Math.atan2(ey - sy, ex - ey);
  const sxMin = sx - xOffset;
  const sxMax = sx + xOffset;
  const syMin = sy - yOffset;
  const syMax = sy + yOffset;
  const exMin = ex - xOffset;
  const exMax = ex + xOffset;
  const eyMin = ey - yOffset;
  const eyMax = ey + yOffset;
  const same = sx === ex && sy === ey;
  let points: Position[];
  if (same || (theta >= 0 && theta < HALF_PI)) {
    points = [
      [sxMin, syMin],
      [sxMax, syMin],
      [exMax, eyMin],
      [exMax, eyMax],
      [exMin, eyMax],
      [sxMin, syMax],
    ];
  } else if (theta >= HALF_PI && theta <= Math.PI) {
    points = [
      [sxMax, syMin],
      [sxMax, syMax],
      [exMax, eyMax],
      [exMin, eyMax],
      [exMin, eyMin],
      [sxMin, syMin],
    ];
  } else if (theta >= -Math.PI && theta < -HALF_PI) {
    points = [
      [sxMax, syMax],
      [sxMin, syMax],
      [exMin, eyMax],
      [exMin, eyMin],
      [exMax, eyMin],
      [sxMax, syMin],
    ];
  } else {
    points = [
      [sxMin, syMax],
      [sxMin, syMin],
      [exMin, eyMin],
      [exMax, eyMin],
      [exMax, eyMax],
      [sxMax, syMax],
    ];
  }
  return { type: "polygon", points };
}

function decodeCoord(raw: string, format: Format, intDigits: number, decDigits: number): number {
  if (raw.includes(".") || raw === "0") {
    return Number(raw);
  }
  const signed = raw.startsWith("+") || raw.startsWith("-");
  const sign = signed ? raw[0] : "+";
  const digits = signed ? raw.slice(1) : raw;
  const width = intDigits + decDigits;
  const padded = format.zero === "trailing" ? digits.padEnd(width, "0") : digits.padStart(width, "0");
  return Number(`${sign}${padded.slice(0, intDigits)}.${padded.slice(intDigits)}`);
}

function coordinatePairs(token: string): Array<{ x?: string; y?: string }> {
  const points: Array<{ x?: string; y?: string }> = [{}];
  for (const match of token.matchAll(/([XY])([+-]?(?:\d+\.\d*|\.\d+|\d+))/gi)) {
    const key = match[1].toLowerCase() as "x" | "y";
    let current = points[points.length - 1];
    if (current[key] !== undefined) {
      current = {};
      points.push(current);
    }
    current[key] = match[2];
  }
  return points.filter((point) => point.x !== undefined || point.y !== undefined);
}

function graphicSize(graphics: ImageGraphic[]): SizeEnvelope {
  return sumBoxes(graphics.map(graphicBox));
}

function graphicBox(graphic: ImageGraphic): SizeEnvelope {
  if (graphic.type === "imageShape") {
    return shapeBox(graphic.shape);
  }
  const width = graphic.type === "imagePath" ? graphic.width : 0;
  return pathBox(graphic.segments, width);
}

function shapeBox(shape: Shape): SizeEnvelope {
  if (shape.type === "circle") {
    return pointBox([shape.cx, shape.cy], shape.r);
  }
  if (shape.type === "rectangle") {
    return [shape.x, shape.y, shape.x + shape.xSize, shape.y + shape.ySize];
  }
  if (shape.type === "polygon") {
    return sumBoxes(shape.points.map((point) => pointBox(point)));
  }
  if (shape.type === "outline") {
    return pathBox(shape.segments, 0);
  }
  return sumBoxes(shape.shapes.filter((child) => !child.erase).map((child) => shapeBox(child)));
}

function pathBox(segments: PathSegment[], width: number): SizeEnvelope {
  const pad = width / 2;
  const points: Position[] = [];
  for (const segment of segments) {
    points.push([segment.start[0], segment.start[1]], [segment.end[0], segment.end[1]]);
    if (segment.type !== "arc") {
      continue;
    }
    const sweep = Math.abs(segment.end[2] - segment.start[2]);
    let from = segment.end[2] > segment.start[2] ? segment.start[2] : segment.end[2];
    let to = segment.end[2] > segment.start[2] ? segment.end[2] : segment.start[2];
    from = wrap(from);
    to = wrap(to);
    const axes: Position[] = [
      [segment.center[0] + segment.radius, segment.center[1]],
      [segment.center[0], segment.center[1] + segment.radius],
      [segment.center[0] - segment.radius, segment.center[1]],
      [segment.center[0], segment.center[1] - segment.radius],
    ];
    for (const axis of axes) {
      if (from > to || sweep === TWO_PI) {
        points.push(axis);
      }
      from = from >= HALF_PI ? from - HALF_PI : from + 3 * HALF_PI;
      to = to >= HALF_PI ? to - HALF_PI : to + 3 * HALF_PI;
    }
  }
  return sumBoxes(points.map((point) => pointBox(point, pad)));
}

function pointBox(point: Position, pad = 0): SizeEnvelope {
  return [point[0] - pad, point[1] - pad, point[0] + pad, point[1] + pad];
}

function sumBoxes(boxes: SizeEnvelope[]): SizeEnvelope {
  let acc: SizeEnvelope = [];
  for (const box of boxes) {
    if (box.length === 0) {
      continue;
    }
    if (acc.length === 0) {
      acc = [box[0], box[1], box[2], box[3]];
      continue;
    }
    acc = [
      Math.min(acc[0], box[0]),
      Math.min(acc[1], box[1]),
      Math.max(acc[2], box[2]),
      Math.max(acc[3], box[3]),
    ];
  }
  return acc;
}

function wrap(angle: number): number {
  if (angle >= 0 && angle <= TWO_PI) {
    return angle;
  }
  if (angle < 0) {
    return angle + TWO_PI;
  }
  if (angle > TWO_PI) {
    return angle - TWO_PI;
  }
  return wrap(angle);
}
