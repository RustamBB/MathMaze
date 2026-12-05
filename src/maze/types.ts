import type { Rect, Segment, Vec } from '../core/geometry';

export type ShapeKind = 'square' | 'hex' | 'triangle' | 'polar' | 'cave' | 'rhombille' | 'octagon' | 'pentagon';

export const SHAPE_KINDS: readonly ShapeKind[] = ['square', 'hex', 'triangle', 'polar', 'cave', 'rhombille', 'octagon', 'pentagon'];
export type MaskKind = 'rect' | 'circle' | 'diamond';

export interface ShapeSpec {
  kind: ShapeKind;
  /** Columns for grid shapes; ignored for polar. */
  cols: number;
  /** Rows for grid shapes; ring count for polar. */
  rows: number;
  mask?: MaskKind;
  /** Number of storeys joined by staircases (default 1). */
  floors?: number;
}

/** One room of the maze, described by an arbitrary polygon. */
export interface Cell {
  id: number;
  poly: Vec[];
  center: Vec;
  bounds: Rect;
  /** Optional shading group chosen by the shape (e.g. the three faces of a cube). */
  tone?: number;
  /** Storey this room is on (0 = ground floor) in multi-floor mazes. */
  floor?: number;
}

/** A staircase joining a room to the room directly above it. */
export interface Stair {
  /** Room on the lower floor (stairs going up). */
  lower: number;
  /** Room on the upper floor (stairs going down). */
  upper: number;
}

/** Two cells that touch along one or more edge segments. */
export interface Adjacency {
  a: number;
  b: number;
  edges: Segment[];
}

/** The raw cell layout before any passages are carved. */
export interface CellLayout {
  cells: Cell[];
  adjacencies: Adjacency[];
  /** Edges that belong to only one cell (the outer boundary). */
  boundary: Segment[];
  bounds: Rect;
  /** Storey count; absent or 1 for single-floor mazes. */
  floors?: number;
  /** Staircases between consecutive floors (adjacencies with no shared edge). */
  stairs?: Stair[];
}

export interface Maze {
  shape: ShapeSpec;
  layout: CellLayout;
  /** neighbors[i] = cells reachable from i through an open passage. */
  links: number[][];
  /** Static wall segments (boundary plus uncarved edges). */
  walls: Segment[];
  /** For each cell, indices into `walls` that border it. */
  cellWalls: number[][];
  start: number;
  exit: number;
  /** Spanning-tree parent of each cell when rooted at `start` (-1 for the root). */
  parent: number[];
  /** Passage distance from `start`. */
  depth: number[];
  /** Cells from start to exit inclusive. */
  solution: number[];
}

export function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}
