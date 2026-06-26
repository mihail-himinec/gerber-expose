declare module "js-clipper" {
  namespace ClipperLib {
    enum PolyType {
      ptSubject,
      ptClip,
    }
    enum ClipType {
      ctIntersection,
      ctUnion,
      ctDifference,
      ctXor,
    }
    enum PolyFillType {
      pftEvenOdd,
      pftNonZero,
      pftPositive,
      pftNegative,
    }
    enum JoinType {
      jtSquare,
      jtRound,
      jtMiter,
    }
    enum EndType {
      etClosedPolygon,
      etClosedLine,
      etOpenButt,
      etOpenSquare,
      etOpenRound,
    }
    type IntPoint = { X: number; Y: number };
    type Path = IntPoint[];
    type Paths = Path[];
    class Clipper {
      AddPaths(paths: Paths, polyType: PolyType, closed: boolean): void;
      Execute(
        clipType: ClipType,
        solution: Paths,
        subjFillType?: PolyFillType,
        clipFillType?: PolyFillType,
      ): boolean;
    }
    class ClipperOffset {
      AddPath(path: Path, joinType: JoinType, endType: EndType): void;
      AddPaths(paths: Paths, joinType: JoinType, endType: EndType): void;
      Execute(solution: Paths, delta: number): void;
    }
  }
  export = ClipperLib;
}
