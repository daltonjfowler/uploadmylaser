// The part of clipper-lib (Clipper 6 by Angus Johnson, Boost licence) that snowflake.ts uses.
declare module 'clipper-lib' {
  export interface IntPoint { X: number; Y: number }
  export type Path = IntPoint[];
  export type Paths = Path[];
  export interface PolyNode { Contour(): Path; Childs(): PolyNode[]; IsHole(): boolean }
  export interface PolyTree extends PolyNode { Total(): number }
  const ClipperLib: {
    JoinType: { jtSquare: number; jtRound: number; jtMiter: number };
    EndType: { etClosedPolygon: number; etClosedLine: number; etOpenButt: number; etOpenSquare: number; etOpenRound: number };
    ClipType: { ctIntersection: number; ctUnion: number; ctDifference: number; ctXor: number };
    PolyType: { ptSubject: number; ptClip: number };
    PolyFillType: { pftEvenOdd: number; pftNonZero: number; pftPositive: number; pftNegative: number };
    ClipperOffset: new (miterLimit?: number, arcTolerance?: number) => {
      AddPath(path: Path, join: number, end: number): void;
      AddPaths(paths: Paths, join: number, end: number): void;
      Execute(out: Paths | PolyTree, delta: number): void;
    };
    Clipper: {
      new (): {
        AddPath(path: Path, type: number, closed: boolean): boolean;
        AddPaths(paths: Paths, type: number, closed: boolean): boolean;
        Execute(clip: number, out: Paths | PolyTree, subjFill?: number, clipFill?: number): boolean;
      };
      Area(path: Path): number;
      OpenPathsFromPolyTree(tree: PolyTree): Paths;
    };
    PolyTree: new () => PolyTree;
  };
  export default ClipperLib;
}
