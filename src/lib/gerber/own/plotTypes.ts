/** Plot-tree types and node tags (formerly @tracespace/plotter). */

const IMAGE = "image";
export const IMAGE_SHAPE = "imageShape";
export const IMAGE_PATH = "imagePath";
export const IMAGE_REGION = "imageRegion";
export const LINE = "line";
export const ARC = "arc";
export const CIRCLE = "circle";
export const RECTANGLE = "rectangle";
export const POLYGON = "polygon";
export const OUTLINE = "outline";
export const LAYERED_SHAPE = "layeredShape";

export type Position = [x: number, y: number];
type ArcPosition = [x: number, y: number, theta: number];
export type SizeEnvelope = [x1: number, y1: number, x2: number, y2: number] | [];

interface CircleShape {
  type: typeof CIRCLE;
  cx: number;
  cy: number;
  r: number;
}

export interface RectangleShape {
  type: typeof RECTANGLE;
  x: number;
  y: number;
  xSize: number;
  ySize: number;
  r?: number;
}

interface PolygonShape {
  type: typeof POLYGON;
  points: Position[];
}

interface OutlineShape {
  type: typeof OUTLINE;
  segments: PathSegment[];
}

interface LayeredShape {
  type: typeof LAYERED_SHAPE;
  shapes: ErasableShape[];
}

type SimpleShape = CircleShape | RectangleShape | PolygonShape | OutlineShape;
export type Shape = SimpleShape | LayeredShape;
export type ErasableShape = SimpleShape & { erase?: boolean };

interface PathLineSegment {
  type: typeof LINE;
  start: Position;
  end: Position;
}

interface PathArcSegment {
  type: typeof ARC;
  start: ArcPosition;
  end: ArcPosition;
  center: Position;
  radius: number;
}

export type PathSegment = PathLineSegment | PathArcSegment;

interface ImageShape {
  type: typeof IMAGE_SHAPE;
  shape: Shape;
}

export interface ImagePath {
  type: typeof IMAGE_PATH;
  width: number;
  segments: PathSegment[];
}

export interface ImageRegion {
  type: typeof IMAGE_REGION;
  segments: PathSegment[];
}

export type ImageGraphic = ImageShape | ImagePath | ImageRegion;

export interface ImageTree {
  type: typeof IMAGE;
  units: "mm" | "in";
  size: SizeEnvelope;
  children: ImageGraphic[];
}
