import { tracePuzzle } from './raytracer';
import {
  getPuzzleEmitters,
  getPuzzleReceivers,
  type GratingOrientation,
  type MirrorOrientation,
  type PlacedPiece,
  type PuzzleDef,
  type SplitterOrientation,
} from './types';

export interface SolverReport {
  puzzleId: number;
  title: string;
  solvable: boolean;
  minPieces: number | null;
  parMatchesMin: boolean;
  parSolution: PlacedPiece[] | null;
  nonParSolution: PlacedPiece[] | null;
  issues: string[];
}

function coordKey(row: number, col: number): string {
  return `${row},${col}`;
}

function getCandidateCells(
  puzzle: PuzzleDef,
  placed: PlacedPiece[],
  occupiedFixed: Set<string>,
  result = tracePuzzle(puzzle, placed)
): Array<{ row: number; col: number }> {
  const placedKeys = new Set(placed.map((p) => coordKey(p.row, p.col)));
  const candidates = new Map<string, { row: number; col: number }>();

  for (const seg of result.segments) {
    const dx = Math.sign(seg.toX - seg.fromX);
    const dy = Math.sign(seg.toY - seg.fromY);
    const startCol = Math.floor(seg.fromX);
    const startRow = Math.floor(seg.fromY);
    const steps = Math.max(
      Math.ceil(Math.abs(seg.toX - seg.fromX)),
      Math.ceil(Math.abs(seg.toY - seg.fromY))
    );

    for (let s = 1; s <= steps; s++) {
      const r = startRow + dy * s;
      const c = startCol + dx * s;
      if (r < 0 || r >= puzzle.gridSize || c < 0 || c >= puzzle.gridSize) {
        continue;
      }
      const key = coordKey(r, c);
      if (!occupiedFixed.has(key) && !placedKeys.has(key)) {
        candidates.set(key, { row: r, col: c });
      }
    }
  }

  return Array.from(candidates.values());
}

export function verifyPuzzle(
  puzzle: PuzzleDef,
  options?: { checkNonPar?: boolean }
): SolverReport {
  const checkNonPar = options?.checkNonPar ?? true;
  const issues: string[] = [];
  const g = puzzle.gridSize;
  const emitters = getPuzzleEmitters(puzzle);
  const receivers = getPuzzleReceivers(puzzle);

  const inBounds = (r: number, c: number) =>
    r >= 0 && r < g && c >= 0 && c < g;

  const occupiedFixed = new Set<string>();
  const addFixed = (label: string, r: number, c: number) => {
    if (!inBounds(r, c)) {
      issues.push(`${label} (${r},${c}) is out of bounds`);
      return;
    }
    const k = coordKey(r, c);
    if (occupiedFixed.has(k)) {
      issues.push(`${label} (${r},${c}) overlaps another fixed element`);
    }
    occupiedFixed.add(k);
  };

  if (emitters.length === 0) {
    issues.push('No emitter defined');
  }
  if (receivers.length === 0) {
    issues.push('No receiver defined');
  }

  emitters.forEach((em, i) => addFixed(`Emitter ${i}`, em.row, em.col));
  receivers.forEach((rec, i) => addFixed(`Receiver ${i}`, rec.row, rec.col));

  if (receivers.length === 1 && puzzle.coins.length !== 3) {
    issues.push(
      `Single-receiver puzzle expected 3 coins, found ${puzzle.coins.length}`
    );
  }
  for (const coin of puzzle.coins) {
    addFixed(`Coin ${coin.id}`, coin.row, coin.col);
  }
  for (const wall of puzzle.walls) {
    addFixed('Wall', wall.row, wall.col);
  }
  for (const fm of puzzle.fixedMirrors) {
    addFixed('FixedMirror', fm.row, fm.col);
  }
  for (const comb of puzzle.combiners ?? []) {
    addFixed('Combiner', comb.row, comb.col);
  }
  for (const win of puzzle.windows ?? []) {
    addFixed(`Window(${win.kind})`, win.row, win.col);
  }

  const baseTrace = tracePuzzle(puzzle, []);
  if (baseTrace.solved) {
    issues.push('Puzzle is already solved with 0 pieces');
  }

  const trayMirror = puzzle.tray.mirror;
  const traySplitter = puzzle.tray.splitter;
  const trayDichroic = puzzle.tray.dichroic ?? 0;
  const trayGrating = puzzle.tray.grating ?? 0;
  const trayRetro = puzzle.tray.retro ?? 0;
  const totalTray =
    trayMirror + traySplitter + trayDichroic + trayGrating + trayRetro;

  if (puzzle.par > totalTray) {
    issues.push(`Par (${puzzle.par}) exceeds total tray (${totalTray})`);
  }

  let minPieces: number | null = null;
  let parSolution: PlacedPiece[] | null = null;
  let nonParSolution: PlacedPiece[] | null = null;

  const visitedStates = new Map<string, number>();

  function stateSignature(placed: PlacedPiece[]): string {
    return placed
      .map((p) => `${p.type[0]}@${p.row},${p.col}:${p.orientation}`)
      .sort()
      .join('|');
  }

  interface RemainingCounts {
    mirror: number;
    splitter: number;
    dichroic: number;
    grating: number;
    retro: number;
  }

  function search(
    depthLimit: number,
    placed: PlacedPiece[],
    rem: RemainingCounts,
    collectNonPar: boolean
  ): boolean {
    const sig = stateSignature(placed);
    const prevMaxDepth = visitedStates.get(sig);
    const remainingBudget = depthLimit - placed.length;
    if (prevMaxDepth !== undefined && prevMaxDepth >= remainingBudget) {
      return false;
    }
    visitedStates.set(sig, remainingBudget);

    const trace = tracePuzzle(puzzle, placed);
    if (trace.solved) {
      if (!collectNonPar) {
        minPieces = placed.length;
        parSolution = [...placed];
        return true;
      } else if (placed.length > puzzle.par) {
        nonParSolution = [...placed];
        return true;
      }
      return false;
    }

    if (placed.length >= depthLimit) {
      return false;
    }

    const candidates = getCandidateCells(puzzle, placed, occupiedFixed, trace);

    for (const cell of candidates) {
      if (rem.mirror > 0) {
        for (const orientation of ['/', '\\'] as MirrorOrientation[]) {
          const nextPiece: PlacedPiece = {
            id: `s-${placed.length}`,
            type: 'mirror',
            row: cell.row,
            col: cell.col,
            orientation,
          };
          if (
            search(
              depthLimit,
              [...placed, nextPiece],
              { ...rem, mirror: rem.mirror - 1 },
              collectNonPar
            )
          ) {
            return true;
          }
        }
      }

      if (rem.splitter > 0) {
        for (const orientation of [0, 1, 2, 3] as SplitterOrientation[]) {
          const nextPiece: PlacedPiece = {
            id: `s-${placed.length}`,
            type: 'splitter',
            row: cell.row,
            col: cell.col,
            orientation,
          };
          if (
            search(
              depthLimit,
              [...placed, nextPiece],
              { ...rem, splitter: rem.splitter - 1 },
              collectNonPar
            )
          ) {
            return true;
          }
        }
      }

      if (rem.dichroic > 0) {
        for (const orientation of ['/', '\\'] as MirrorOrientation[]) {
          const nextPiece: PlacedPiece = {
            id: `s-${placed.length}`,
            type: 'dichroic',
            row: cell.row,
            col: cell.col,
            orientation,
          };
          if (
            search(
              depthLimit,
              [...placed, nextPiece],
              { ...rem, dichroic: rem.dichroic - 1 },
              collectNonPar
            )
          ) {
            return true;
          }
        }
      }

      if (rem.grating > 0) {
        for (const orientation of ['V', 'H'] as GratingOrientation[]) {
          const nextPiece: PlacedPiece = {
            id: `s-${placed.length}`,
            type: 'grating',
            row: cell.row,
            col: cell.col,
            orientation,
          };
          if (
            search(
              depthLimit,
              [...placed, nextPiece],
              { ...rem, grating: rem.grating - 1 },
              collectNonPar
            )
          ) {
            return true;
          }
        }
      }

      if (rem.retro > 0) {
        const nextPiece: PlacedPiece = {
          id: `s-${placed.length}`,
          type: 'retro',
          row: cell.row,
          col: cell.col,
          orientation: 0,
        };
        if (
          search(
            depthLimit,
            [...placed, nextPiece],
            { ...rem, retro: rem.retro - 1 },
            collectNonPar
          )
        ) {
          return true;
        }
      }
    }

    return false;
  }

  const initialRem: RemainingCounts = {
    mirror: trayMirror,
    splitter: traySplitter,
    dichroic: trayDichroic,
    grating: trayGrating,
    retro: trayRetro,
  };

  for (let d = 1; d <= totalTray; d++) {
    if (search(d, [], initialRem, false)) {
      break;
    }
  }

  if (minPieces === null) {
    issues.push('No valid solution exists with given tray');
  } else if (minPieces !== puzzle.par) {
    issues.push(
      `Minimum pieces is ${minPieces}, but puzzle.par is ${puzzle.par}`
    );
  }

  if (checkNonPar && minPieces !== null && totalTray > puzzle.par) {
    for (let d = puzzle.par + 1; d <= totalTray; d++) {
      visitedStates.clear();
      if (search(d, [], initialRem, true)) {
        break;
      }
    }
  }

  return {
    puzzleId: puzzle.id,
    title: puzzle.title,
    solvable: minPieces !== null,
    minPieces,
    parMatchesMin: minPieces === puzzle.par,
    parSolution,
    nonParSolution,
    issues,
  };
}
