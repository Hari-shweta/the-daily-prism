export type Direction = 'N' | 'E' | 'S' | 'W';

export type LightColor = 'amber' | 'red' | 'blue' | 'purple' | 'white';

export type TargetColor = 'any' | 'red' | 'blue' | 'purple' | 'white';

export type MirrorOrientation = '/' | '\\';

/**
 * 4 rotation states for the half-silvered Beam Splitter / Prism Combiner:
 * - 0: '/' diagonal, active splitting face toward N & E (reflects E->N, N->E)
 * - 1: '\' diagonal, active splitting face toward E & S (reflects E->S, S->E)
 * - 2: '/' diagonal, active splitting face toward S & W (reflects W->S, S->W)
 * - 3: '\' diagonal, active splitting face toward W & N (reflects W->N, N->W)
 */
export type SplitterOrientation = 0 | 1 | 2 | 3;

export type GratingOrientation = 'V' | 'H';

export type PieceType =
  | 'mirror'
  | 'splitter'
  | 'dichroic'
  | 'grating'
  | 'retro';

export type WindowKind =
  | 'polarizer-h'
  | 'polarizer-v'
  | 'filter-red'
  | 'filter-blue'
  | 'bridge';

export interface GridCoord {
  row: number;
  col: number;
}

export interface CoinDef extends GridCoord {
  id: string;
  color?: TargetColor;
}

export interface FixedMirrorDef extends GridCoord {
  orientation: MirrorOrientation;
}

export interface EmitterDef extends GridCoord {
  dir: Direction;
  color?: LightColor;
}

export interface ReceiverDef extends GridCoord {
  id?: string;
  color?: TargetColor;
}

export interface CombinerDef extends GridCoord {
  dir: Direction;
}

export interface WindowDef extends GridCoord {
  kind: WindowKind;
}

export interface PuzzleTray {
  mirror: number;
  splitter: number;
  dichroic?: number;
  grating?: number;
  retro?: number;
}

export interface PuzzleDef {
  id: number;
  date: string;
  title: string;
  gridSize: number;
  par: number;
  tray: PuzzleTray;
  /** Single emitter shorthand (used by classic puzzles like #14) */
  emitter?: EmitterDef;
  /** Multi-emitter list for spectral / color-combiner puzzles */
  emitters?: EmitterDef[];
  /** Single receiver shorthand */
  receiver?: ReceiverDef;
  /** Multi-receiver list (e.g. Red, Blue, Purple destinations) */
  receivers?: ReceiverDef[];
  coins: CoinDef[];
  walls: GridCoord[];
  fixedMirrors: FixedMirrorDef[];
  combiners?: CombinerDef[];
  windows?: WindowDef[];
}

export type PlacedPiece =
  | {
      id: string;
      type: 'mirror';
      row: number;
      col: number;
      orientation: MirrorOrientation;
    }
  | {
      id: string;
      type: 'splitter';
      row: number;
      col: number;
      orientation: SplitterOrientation;
    }
  | {
      id: string;
      type: 'dichroic';
      row: number;
      col: number;
      orientation: MirrorOrientation;
    }
  | {
      id: string;
      type: 'grating';
      row: number;
      col: number;
      orientation: GratingOrientation;
    }
  | {
      id: string;
      type: 'retro';
      row: number;
      col: number;
      orientation: 0;
    };

export type SegmentTermination =
  | 'mirror'
  | 'splitter'
  | 'dichroic'
  | 'grating'
  | 'retro'
  | 'combiner'
  | 'wall'
  | 'window-block'
  | 'interference'
  | 'receiver'
  | 'emitter'
  | 'edge'
  | 'loop'
  | 'cap';

export interface BeamSegment {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  dir: Direction;
  color: LightColor;
  terminatedAt: SegmentTermination;
}

export interface InterferencePoint {
  row: number;
  col: number;
}

export interface TraceResult {
  segments: BeamSegment[];
  litCoinIds: string[];
  litReceiverKeys: string[];
  receiverHit: boolean;
  allReceiversHit: boolean;
  piecesUsed: number;
  allCoinsLit: boolean;
  solved: boolean;
  mastered: boolean;
  loopDetected: boolean;
  interferencePoints: InterferencePoint[];
}

export function getPuzzleEmitters(puzzle: PuzzleDef): EmitterDef[] {
  if (puzzle.emitters && puzzle.emitters.length > 0) {
    return puzzle.emitters;
  }
  return puzzle.emitter ? [puzzle.emitter] : [];
}

export function getPuzzleReceivers(puzzle: PuzzleDef): ReceiverDef[] {
  if (puzzle.receivers && puzzle.receivers.length > 0) {
    return puzzle.receivers;
  }
  return puzzle.receiver ? [puzzle.receiver] : [];
}
