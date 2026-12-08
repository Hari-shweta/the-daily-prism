import {
  getPuzzleEmitters,
  getPuzzleReceivers,
  type BeamSegment,
  type CombinerDef,
  type Direction,
  type GratingOrientation,
  type InterferencePoint,
  type LightColor,
  type MirrorOrientation,
  type PlacedPiece,
  type PuzzleDef,
  type SegmentTermination,
  type SplitterOrientation,
  type TargetColor,
  type TraceResult,
  type WindowDef,
} from './types';

export const MAX_BEAM_SEGMENTS = 128;

const DIR_DELTA: Record<Direction, { dr: number; dc: number }> = {
  N: { dr: -1, dc: 0 },
  E: { dr: 0, dc: 1 },
  S: { dr: 1, dc: 0 },
  W: { dr: 0, dc: -1 },
};

function coordKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function oppositeDir(dir: Direction): Direction {
  switch (dir) {
    case 'N':
      return 'S';
    case 'S':
      return 'N';
    case 'E':
      return 'W';
    case 'W':
      return 'E';
  }
}

function cwDir(dir: Direction): Direction {
  switch (dir) {
    case 'N':
      return 'E';
    case 'E':
      return 'S';
    case 'S':
      return 'W';
    case 'W':
      return 'N';
  }
}

function ccwDir(dir: Direction): Direction {
  switch (dir) {
    case 'N':
      return 'W';
    case 'W':
      return 'S';
    case 'S':
      return 'E';
    case 'E':
      return 'N';
  }
}

export function combineLightColors(a: LightColor, b: LightColor): LightColor {
  if (a === b) return a;
  if (a === 'white' || b === 'white') return 'white';
  if (
    (a === 'red' && b === 'blue') ||
    (a === 'blue' && b === 'red') ||
    (a === 'purple' && (b === 'red' || b === 'blue')) ||
    (b === 'purple' && (a === 'red' || a === 'blue'))
  ) {
    return 'purple';
  }
  if (a === 'amber') return b;
  if (b === 'amber') return a;
  return 'purple';
}

export function beamMatchesTarget(
  beamColor: LightColor,
  targetColor: TargetColor | undefined
): boolean {
  if (!targetColor || targetColor === 'any') return true;
  if (targetColor === 'white') return beamColor === 'white';
  if (targetColor === 'purple') return beamColor === 'purple';
  if (targetColor === 'red') return beamColor === 'red';
  if (targetColor === 'blue') return beamColor === 'blue';
  return false;
}

export function reflectMirror(
  dir: Direction,
  orientation: MirrorOrientation
): Direction {
  if (orientation === '/') {
    switch (dir) {
      case 'N':
        return 'E';
      case 'E':
        return 'N';
      case 'S':
        return 'W';
      case 'W':
        return 'S';
    }
  } else {
    switch (dir) {
      case 'N':
        return 'W';
      case 'W':
        return 'N';
      case 'S':
        return 'E';
      case 'E':
        return 'S';
    }
  }
}

export function splitBeamWithColor(
  dir: Direction,
  orientation: SplitterOrientation,
  color: LightColor
): Array<{ dir: Direction; color: LightColor }> {
  let splitDir: Direction | null = null;

  switch (orientation) {
    case 0:
      if (dir === 'E') splitDir = 'N';
      else if (dir === 'N') splitDir = 'E';
      break;
    case 1:
      if (dir === 'E') splitDir = 'S';
      else if (dir === 'S') splitDir = 'E';
      break;
    case 2:
      if (dir === 'W') splitDir = 'S';
      else if (dir === 'S') splitDir = 'W';
      break;
    case 3:
      if (dir === 'W') splitDir = 'N';
      else if (dir === 'N') splitDir = 'W';
      break;
  }

  if (!splitDir) {
    return [{ dir, color }];
  }

  if (color === 'white') {
    return [
      { dir, color: 'red' },
      { dir: splitDir, color: 'blue' },
    ];
  }

  return [
    { dir, color },
    { dir: splitDir, color },
  ];
}

export function splitBeam(
  dir: Direction,
  orientation: SplitterOrientation
): Direction[] {
  return splitBeamWithColor(dir, orientation, 'amber').map((o) => o.dir);
}

/**
 * Wavelength-selective Dichroic Mirror:
 * - Blue reflects 90 degrees like a mirror
 * - Red / Amber passes straight through
 * - Purple or White separates into Red (straight) + Blue (reflected 90 degrees)
 */
export function interactDichroic(
  dir: Direction,
  orientation: MirrorOrientation,
  color: LightColor
): Array<{ dir: Direction; color: LightColor }> {
  const reflectedDir = reflectMirror(dir, orientation);
  if (color === 'blue') {
    return [{ dir: reflectedDir, color: 'blue' }];
  }
  if (color === 'purple' || color === 'white') {
    return [
      { dir, color: 'red' },
      { dir: reflectedDir, color: 'blue' },
    ];
  }
  return [{ dir, color }];
}

/**
 * Diffraction Grating (V = vertical slit plate |, H = horizontal slit plate —):
 * - When struck face-on, splits into 3 orders: 0th order straight, +1st (CW), -1st (CCW)
 * - For White starlight, 0th order stays White while +/-1st orders disperse into Red and Blue
 * - When struck edge-on, passes straight through undisturbed
 */
export function interactGrating(
  dir: Direction,
  orientation: GratingOrientation,
  color: LightColor
): Array<{ dir: Direction; color: LightColor }> {
  const hitFaceOn =
    (orientation === 'V' && (dir === 'E' || dir === 'W')) ||
    (orientation === 'H' && (dir === 'N' || dir === 'S'));

  if (!hitFaceOn) {
    return [{ dir, color }];
  }

  const rightDir = cwDir(dir);
  const leftDir = ccwDir(dir);

  if (color === 'white') {
    return [
      { dir, color: 'white' },
      { dir: rightDir, color: 'red' },
      { dir: leftDir, color: 'blue' },
    ];
  }

  return [
    { dir, color },
    { dir: rightDir, color },
    { dir: leftDir, color },
  ];
}

export function rotatePieceOrientation(piece: PlacedPiece): PlacedPiece {
  if (piece.type === 'mirror' || piece.type === 'dichroic') {
    return {
      ...piece,
      orientation: piece.orientation === '/' ? '\\' : '/',
    };
  }
  if (piece.type === 'grating') {
    return {
      ...piece,
      orientation: piece.orientation === 'V' ? 'H' : 'V',
    };
  }
  if (piece.type === 'retro') {
    return piece;
  }
  return {
    ...piece,
    orientation: (((piece.orientation + 1) % 4) as SplitterOrientation),
  };
}

function applyWindowInteraction(
  win: WindowDef,
  dir: Direction,
  color: LightColor
): { pass: boolean; outColor: LightColor } {
  switch (win.kind) {
    case 'polarizer-h':
      return { pass: dir === 'E' || dir === 'W', outColor: color };
    case 'polarizer-v':
      return { pass: dir === 'N' || dir === 'S', outColor: color };
    case 'filter-red':
      if (color === 'white' || color === 'red') {
        return { pass: true, outColor: 'red' };
      }
      return { pass: false, outColor: color };
    case 'filter-blue':
      if (color === 'white' || color === 'blue') {
        return { pass: true, outColor: 'blue' };
      }
      return { pass: false, outColor: color };
    case 'bridge':
      return { pass: true, outColor: color };
  }
}

interface SinglePassResult {
  segments: BeamSegment[];
  litCoinSet: Set<string>;
  litReceiverSet: Set<string>;
  loopDetected: boolean;
  junctionOutColors: Map<string, LightColor>;
  newInterferenceKeys: Set<string>;
}

function runTracePass(
  puzzle: PuzzleDef,
  placedMap: Map<string, PlacedPiece>,
  wallSet: Set<string>,
  emitterMap: Map<string, LightColor>,
  receiverMap: Map<string, { key: string; color: TargetColor }>,
  coinMap: Map<string, { id: string; color: TargetColor }>,
  fixedMirrorMap: Map<string, MirrorOrientation>,
  combinerMap: Map<string, CombinerDef>,
  windowMap: Map<string, WindowDef>,
  presetOutColors: Map<string, LightColor>,
  interferenceSet: Set<string>
): SinglePassResult {
  const { gridSize } = puzzle;
  const emitters = getPuzzleEmitters(puzzle);

  const segments: BeamSegment[] = [];
  const litCoinSet = new Set<string>();
  const litReceiverSet = new Set<string>();
  const visitedRays = new Set<string>();
  const junctionOutColors = new Map<string, LightColor>();
  const cellTouchedColors = new Map<string, Set<LightColor>>();
  let loopDetected = false;

  const queue: Array<{
    row: number;
    col: number;
    dir: Direction;
    color: LightColor;
  }> = [];

  for (const em of emitters) {
    const color: LightColor = em.color ?? 'amber';
    const key = `${em.row},${em.col},${em.dir}`;
    if (!visitedRays.has(key)) {
      visitedRays.add(key);
      queue.push({ row: em.row, col: em.col, dir: em.dir, color });
    }
  }

  const recordAndEnqueue = (
    row: number,
    col: number,
    outDir: Direction,
    inColor: LightColor
  ) => {
    const outKey = `${row},${col},${outDir}`;
    const existing = junctionOutColors.get(outKey);
    const merged = existing ? combineLightColors(existing, inColor) : inColor;
    junctionOutColors.set(outKey, merged);
    const outColor = presetOutColors.get(outKey) ?? merged;

    const emitKey = `EMIT:${outKey}:${outColor}`;
    if (!visitedRays.has(emitKey)) {
      visitedRays.add(emitKey);
      queue.push({ row, col, dir: outDir, color: outColor });
    } else {
      loopDetected = true;
    }
  };

  while (queue.length > 0) {
    if (segments.length >= MAX_BEAM_SEGMENTS) {
      break;
    }

    const ray = queue.shift()!;
    const { dr, dc } = DIR_DELTA[ray.dir];
    const fromX = ray.col + 0.5;
    const fromY = ray.row + 0.5;

    let r = ray.row;
    let c = ray.col;
    const curColor: LightColor = ray.color;
    let terminatedAt: SegmentTermination = 'edge';
    let endX = fromX;
    let endY = fromY;

    while (true) {
      const nextR = r + dr;
      const nextC = c + dc;

      if (
        nextR < 0 ||
        nextR >= gridSize ||
        nextC < 0 ||
        nextC >= gridSize
      ) {
        endX = c + 0.5 + dc * 0.5;
        endY = r + 0.5 + dr * 0.5;
        terminatedAt = 'edge';
        break;
      }

      const stateKey = `${nextR},${nextC},${ray.dir}`;
      if (visitedRays.has(stateKey)) {
        endX = nextC + 0.5;
        endY = nextR + 0.5;
        terminatedAt = 'loop';
        loopDetected = true;
        break;
      }
      visitedRays.add(stateKey);

      r = nextR;
      c = nextC;
      const key = coordKey(r, c);

      if (interferenceSet.has(key)) {
        endX = c + 0.5;
        endY = r + 0.5;
        terminatedAt = 'interference';
        break;
      }

      if (emitterMap.has(key)) {
        endX = c + 0.5 - dc * 0.38;
        endY = r + 0.5 - dr * 0.38;
        terminatedAt = 'emitter';
        break;
      }

      if (wallSet.has(key)) {
        endX = c + 0.5 - dc * 0.44;
        endY = r + 0.5 - dr * 0.44;
        terminatedAt = 'wall';
        break;
      }

      const rec = receiverMap.get(key);
      if (rec) {
        if (beamMatchesTarget(curColor, rec.color)) {
          litReceiverSet.add(rec.key);
        }
        endX = c + 0.5;
        endY = r + 0.5;
        terminatedAt = 'receiver';
        break;
      }

      const combiner = combinerMap.get(key);
      if (combiner) {
        endX = c + 0.5;
        endY = r + 0.5;
        terminatedAt = 'combiner';
        recordAndEnqueue(r, c, combiner.dir, curColor);
        break;
      }

      const fixedOrientation = fixedMirrorMap.get(key);
      if (fixedOrientation !== undefined) {
        endX = c + 0.5;
        endY = r + 0.5;
        terminatedAt = 'mirror';
        recordAndEnqueue(r, c, reflectMirror(ray.dir, fixedOrientation), curColor);
        break;
      }

      const placed = placedMap.get(key);
      if (placed !== undefined) {
        endX = c + 0.5;
        endY = r + 0.5;
        if (placed.type === 'mirror') {
          terminatedAt = 'mirror';
          recordAndEnqueue(
            r,
            c,
            reflectMirror(ray.dir, placed.orientation),
            curColor
          );
        } else if (placed.type === 'splitter') {
          terminatedAt = 'splitter';
          for (const out of splitBeamWithColor(
            ray.dir,
            placed.orientation,
            curColor
          )) {
            recordAndEnqueue(r, c, out.dir, out.color);
          }
        } else if (placed.type === 'dichroic') {
          terminatedAt = 'dichroic';
          for (const out of interactDichroic(
            ray.dir,
            placed.orientation,
            curColor
          )) {
            recordAndEnqueue(r, c, out.dir, out.color);
          }
        } else if (placed.type === 'grating') {
          terminatedAt = 'grating';
          for (const out of interactGrating(
            ray.dir,
            placed.orientation,
            curColor
          )) {
            recordAndEnqueue(r, c, out.dir, out.color);
          }
        } else {
          // Retroreflector: 180-degree return
          terminatedAt = 'retro';
          recordAndEnqueue(r, c, oppositeDir(ray.dir), curColor);
        }
        break;
      }

      const win = windowMap.get(key);
      if (win) {
        const { pass, outColor } = applyWindowInteraction(
          win,
          ray.dir,
          curColor
        );
        if (!pass) {
          endX = c + 0.5 - dc * 0.34;
          endY = r + 0.5 - dr * 0.34;
          terminatedAt = 'window-block';
          break;
        }
        if (outColor !== curColor) {
          endX = c + 0.5;
          endY = r + 0.5;
          terminatedAt = 'mirror';
          queue.push({ row: r, col: c, dir: ray.dir, color: outColor });
          break;
        }
        continue;
      }

      let touched = cellTouchedColors.get(key);
      if (!touched) {
        touched = new Set<LightColor>();
        cellTouchedColors.set(key, touched);
      }
      touched.add(curColor);

      const coin = coinMap.get(key);
      if (coin !== undefined && beamMatchesTarget(curColor, coin.color)) {
        litCoinSet.add(coin.id);
      }
    }

    if (endX !== fromX || endY !== fromY) {
      segments.push({
        fromX,
        fromY,
        toX: endX,
        toY: endY,
        dir: ray.dir,
        color: curColor,
        terminatedAt,
      });
    }
  }

  const newInterferenceKeys = new Set<string>();
  for (const [key, colors] of cellTouchedColors.entries()) {
    if (colors.size > 1) {
      newInterferenceKeys.add(key);
    }
  }

  return {
    segments,
    litCoinSet,
    litReceiverSet,
    loopDetected,
    junctionOutColors,
    newInterferenceKeys,
  };
}

export function tracePuzzle(
  puzzle: PuzzleDef,
  placedPieces: PlacedPiece[]
): TraceResult {
  const emitters = getPuzzleEmitters(puzzle);
  const receivers = getPuzzleReceivers(puzzle);

  const wallSet = new Set<string>(
    puzzle.walls.map((w) => coordKey(w.row, w.col))
  );
  const emitterMap = new Map<string, LightColor>();
  for (const em of emitters) {
    emitterMap.set(coordKey(em.row, em.col), em.color ?? 'amber');
  }

  const receiverMap = new Map<string, { key: string; color: TargetColor }>();
  for (const rec of receivers) {
    const key = coordKey(rec.row, rec.col);
    receiverMap.set(key, {
      key: rec.id ?? key,
      color: rec.color ?? 'any',
    });
  }

  const coinMap = new Map<string, { id: string; color: TargetColor }>();
  for (const coin of puzzle.coins) {
    coinMap.set(coordKey(coin.row, coin.col), {
      id: coin.id,
      color: coin.color ?? 'any',
    });
  }

  const fixedMirrorMap = new Map<string, MirrorOrientation>();
  for (const fm of puzzle.fixedMirrors) {
    fixedMirrorMap.set(coordKey(fm.row, fm.col), fm.orientation);
  }

  const combinerMap = new Map<string, CombinerDef>();
  for (const comb of puzzle.combiners ?? []) {
    combinerMap.set(coordKey(comb.row, comb.col), comb);
  }

  const windowMap = new Map<string, WindowDef>();
  for (const win of puzzle.windows ?? []) {
    windowMap.set(coordKey(win.row, win.col), win);
  }

  const placedMap = new Map<string, PlacedPiece>();
  for (const piece of placedPieces) {
    placedMap.set(coordKey(piece.row, piece.col), piece);
  }

  const presetOutColors = new Map<string, LightColor>();
  const interferenceSet = new Set<string>();
  let lastPass: SinglePassResult | null = null;

  for (let pass = 0; pass < 6; pass++) {
    const res = runTracePass(
      puzzle,
      placedMap,
      wallSet,
      emitterMap,
      receiverMap,
      coinMap,
      fixedMirrorMap,
      combinerMap,
      windowMap,
      presetOutColors,
      interferenceSet
    );
    lastPass = res;

    let changed = false;
    for (const k of res.newInterferenceKeys) {
      if (!interferenceSet.has(k)) {
        interferenceSet.add(k);
        changed = true;
      }
    }

    for (const [k, c] of res.junctionOutColors.entries()) {
      if (presetOutColors.get(k) !== c) {
        presetOutColors.set(k, c);
        changed = true;
      }
    }

    if (!changed) break;
  }

  const finalPass = lastPass!;
  const litCoinIds = puzzle.coins
    .filter((c) => finalPass.litCoinSet.has(c.id))
    .map((c) => c.id);
  const litReceiverKeys = Array.from(finalPass.litReceiverSet);

  const allCoinsLit = litCoinIds.length === puzzle.coins.length;
  const allReceiversHit =
    receivers.length > 0 && litReceiverKeys.length === receivers.length;
  const receiverHit = litReceiverKeys.length > 0;
  const piecesUsed = placedPieces.length;
  const solved = allReceiversHit && allCoinsLit;
  const mastered = solved && piecesUsed <= puzzle.par;

  const interferencePoints: InterferencePoint[] = Array.from(
    interferenceSet
  ).map((k) => {
    const [r, c] = k.split(',').map(Number);
    return { row: r, col: c };
  });

  return {
    segments: finalPass.segments,
    litCoinIds,
    litReceiverKeys,
    receiverHit,
    allReceiversHit,
    piecesUsed,
    allCoinsLit,
    solved,
    mastered,
    loopDetected: finalPass.loopDetected,
    interferencePoints,
  };
}
