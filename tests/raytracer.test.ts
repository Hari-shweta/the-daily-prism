import { describe, expect, it } from 'vitest';
import { formatStampReceipt } from '../src/client/api/gameApi';
import puzzles from '../src/shared/data/puzzles.json';
import {
  interactDichroic,
  interactGrating,
  MAX_BEAM_SEGMENTS,
  reflectMirror,
  rotatePieceOrientation,
  splitBeam,
  splitBeamWithColor,
  tracePuzzle,
} from '../src/shared/engine/raytracer';
import { verifyPuzzle } from '../src/shared/engine/solver';
import type { PlacedPiece, PuzzleDef } from '../src/shared/engine/types';

const typedPuzzles = puzzles as PuzzleDef[];

describe('Optics & Raytracer Engine', () => {
  it('reflects cardinal directions off 45-degree mirrors accurately', () => {
    expect(reflectMirror('E', '/')).toBe('N');
    expect(reflectMirror('N', '/')).toBe('E');
    expect(reflectMirror('W', '/')).toBe('S');
    expect(reflectMirror('S', '/')).toBe('W');

    expect(reflectMirror('E', '\\')).toBe('S');
    expect(reflectMirror('S', '\\')).toBe('E');
    expect(reflectMirror('W', '\\')).toBe('N');
    expect(reflectMirror('N', '\\')).toBe('W');
  });

  it('splits beams in all 4 rotation states', () => {
    expect(splitBeam('E', 0)).toEqual(['E', 'N']);
    expect(splitBeam('N', 0)).toEqual(['N', 'E']);
    expect(splitBeam('W', 0)).toEqual(['W']);

    expect(splitBeam('E', 1)).toEqual(['E', 'S']);
    expect(splitBeam('S', 1)).toEqual(['S', 'E']);

    expect(splitBeam('W', 2)).toEqual(['W', 'S']);
    expect(splitBeam('S', 2)).toEqual(['S', 'W']);

    expect(splitBeam('W', 3)).toEqual(['W', 'N']);
    expect(splitBeam('N', 3)).toEqual(['N', 'W']);
  });

  it('cycles piece orientations cleanly', () => {
    const mirror: PlacedPiece = {
      id: 'm1',
      type: 'mirror',
      row: 0,
      col: 0,
      orientation: '/',
    };
    const m2 = rotatePieceOrientation(mirror);
    expect(m2.orientation).toBe('\\');
    expect(rotatePieceOrientation(m2).orientation).toBe('/');

    let splitter: PlacedPiece = {
      id: 's1',
      type: 'splitter',
      row: 0,
      col: 0,
      orientation: 0,
    };
    splitter = rotatePieceOrientation(splitter);
    expect(splitter.orientation).toBe(1);
    splitter = rotatePieceOrientation(splitter);
    expect(splitter.orientation).toBe(2);
    splitter = rotatePieceOrientation(splitter);
    expect(splitter.orientation).toBe(3);
    splitter = rotatePieceOrientation(splitter);
    expect(splitter.orientation).toBe(0);
  });

  it('terminates closed optical loops cleanly using visited Set and segment cap', () => {
    const loopPuzzle: PuzzleDef = {
      id: 999,
      date: '2026-12-31',
      title: 'Loop Chamber',
      gridSize: 8,
      par: 2,
      tray: { mirror: 2, splitter: 2 },
      emitter: { row: 5, col: 0, dir: 'E' },
      receiver: { row: 0, col: 0 },
      coins: [
        { id: 'c1', row: 0, col: 1 },
        { id: 'c2', row: 0, col: 2 },
        { id: 'c3', row: 0, col: 3 },
      ],
      walls: [],
      fixedMirrors: [],
    };

    // Closed loop:
    // Emitter (5,0) E -> (5,1) splitter 1 (passes E) -> (5,4) '/' (E->N)
    // -> (2,4) '\' (N->W) -> (2,1) '/' (W->S) -> (5,1) splitter 1 (splits S->E) -> repeats (5,2,E)!
    const pieces: PlacedPiece[] = [
      { id: 's1', type: 'splitter', row: 5, col: 1, orientation: 1 },
      { id: 'm1', type: 'mirror', row: 5, col: 4, orientation: '/' },
      { id: 'm2', type: 'mirror', row: 2, col: 4, orientation: '\\' },
      { id: 'm3', type: 'mirror', row: 2, col: 1, orientation: '/' },
    ];

    const res = tracePuzzle(loopPuzzle, pieces);
    expect(res.loopDetected).toBe(true);
    expect(res.segments.length).toBeLessThanOrEqual(MAX_BEAM_SEGMENTS);
  });

  it('solves Puzzle #14 ("The Meridian Split") at Par 2', () => {
    const p14 = typedPuzzles.find((p) => p.id === 14)!;
    expect(p14).toBeDefined();
    expect(p14.title).toBe('The Meridian Split');

    const solution: PlacedPiece[] = [
      { id: 'p1', type: 'splitter', row: 6, col: 4, orientation: 0 },
      { id: 'p2', type: 'mirror', row: 1, col: 4, orientation: '/' },
    ];

    const res = tracePuzzle(p14, solution);
    expect(res.litCoinIds).toEqual(['c1', 'c2', 'c3']);
    expect(res.receiverHit).toBe(true);
    expect(res.solved).toBe(true);
    expect(res.mastered).toBe(true);
    expect(res.piecesUsed).toBe(2);
  });

  it(
    'verifies all 25 bundled puzzles have valid structure and exact Par solutions',
    () => {
      expect(typedPuzzles).toHaveLength(25);
      for (const puzzle of typedPuzzles) {
        const report = verifyPuzzle(puzzle, { checkNonPar: false });
        expect(report.issues).toEqual([]);
        expect(report.solvable).toBe(true);
        expect(report.parMatchesMin).toBe(true);
      }
    },
    90000
  );

  it('formats spoiler-free stamp comments matching the spec', () => {
    const p14 = typedPuzzles.find((p) => p.id === 14)!;
    const stamp = formatStampReceipt({
      puzzle: p14,
      piecesUsed: 2,
      coinsLit: 3,
      mastered: true,
      streak: 5,
    });
    expect(stamp).toBe(
      'THE DAILY PRISM — PUZZLE #014\nRank: Master of Light (Par Achieved) | Coins: 3 / 3 | Pieces: 2 / 3 (Par 2) | Streak: 5 Days'
    );
  });

  it('disperses white starlight into red straight and blue 90 degrees', () => {
    expect(splitBeamWithColor('E', 1, 'white')).toEqual([
      { dir: 'E', color: 'red' },
      { dir: 'S', color: 'blue' },
    ]);
  });

  it('combines red and blue beams into purple and triggers interference in open cells', () => {
    const crossingPuzzle: PuzzleDef = {
      id: 998,
      date: '2026-12-31',
      title: 'Interference Check',
      gridSize: 8,
      par: 1,
      tray: { mirror: 0, splitter: 1 },
      emitters: [
        { row: 3, col: 0, dir: 'E', color: 'red' },
        { row: 0, col: 3, dir: 'S', color: 'blue' },
      ],
      receivers: [
        { id: 'r1', row: 3, col: 7, color: 'red' },
        { id: 'r2', row: 7, col: 3, color: 'blue' },
      ],
      coins: [],
      walls: [],
      fixedMirrors: [],
    };

    const blocked = tracePuzzle(crossingPuzzle, []);
    expect(blocked.interferencePoints).toEqual([{ row: 3, col: 3 }]);
    expect(blocked.solved).toBe(false);

    // Adding a Crystal Bridge at (3,3) allows Red and Blue to cross cleanly
    const bridged = tracePuzzle(
      { ...crossingPuzzle, windows: [{ row: 3, col: 3, kind: 'bridge' }] },
      []
    );
    expect(bridged.interferencePoints).toEqual([]);
    expect(bridged.allReceiversHit).toBe(true);
  });

  it('solves Showcase #03 ("The Violet Junction") with Red, Blue, and Purple receivers', () => {
    const p3 = typedPuzzles.find((p) => p.id === 3)!;
    const sol: PlacedPiece[] = [
      { id: 'a', type: 'splitter', row: 1, col: 2, orientation: 1 },
      { id: 'b', type: 'splitter', row: 6, col: 4, orientation: 3 },
      { id: 'c', type: 'mirror', row: 4, col: 2, orientation: '\\' },
    ];
    const res = tracePuzzle(p3, sol);
    expect(res.solved).toBe(true);
    expect(res.mastered).toBe(true);
    expect(res.litReceiverKeys.sort()).toEqual([
      'r-blue',
      'r-purple',
      'r-red',
    ]);
  });

  it('solves Showcase #05 ("Grand Prism Finale") with all 4 colors, grating, retroreflector, bridge, and combiner', () => {
    const p5 = typedPuzzles.find((p) => p.id === 5)!;
    const sol: PlacedPiece[] = [
      { id: '1', type: 'grating', row: 3, col: 2, orientation: 'V' },
      { id: '2', type: 'splitter', row: 5, col: 2, orientation: 1 },
      { id: '3', type: 'splitter', row: 1, col: 2, orientation: 0 },
      { id: '4', type: 'splitter', row: 1, col: 4, orientation: 2 },
      { id: '5', type: 'retro', row: 1, col: 6, orientation: 0 },
    ];
    const res = tracePuzzle(p5, sol);
    expect(res.solved).toBe(true);
    expect(res.mastered).toBe(true);
    expect(res.litReceiverKeys.sort()).toEqual([
      'r-blue',
      'r-purple',
      'r-red',
      'r-white',
    ]);
  });

  it('handles Dichroic Mirror wavelength separation, Diffraction Grating 3-way split, and Retroreflector 180-degree return', () => {
    expect(interactDichroic('E', '/', 'blue')).toEqual([
      { dir: 'N', color: 'blue' },
    ]);
    expect(interactDichroic('E', '/', 'red')).toEqual([
      { dir: 'E', color: 'red' },
    ]);
    expect(interactDichroic('E', '/', 'purple')).toEqual([
      { dir: 'E', color: 'red' },
      { dir: 'N', color: 'blue' },
    ]);

    expect(interactGrating('E', 'V', 'white')).toEqual([
      { dir: 'E', color: 'white' },
      { dir: 'S', color: 'red' },
      { dir: 'N', color: 'blue' },
    ]);
    expect(interactGrating('N', 'V', 'white')).toEqual([
      { dir: 'N', color: 'white' },
    ]);

    // Verify Puzzle #12 (Dichroic), #15 (Grating), and #17 (Retroreflector) at Par
    const p12 = typedPuzzles.find((p) => p.id === 12)!;
    expect(
      tracePuzzle(p12, [
        { id: '1', type: 'splitter', row: 4, col: 3, orientation: 1 },
        { id: '2', type: 'dichroic', row: 4, col: 4, orientation: '/' },
        { id: '3', type: 'mirror', row: 1, col: 4, orientation: '/' },
      ]).mastered
    ).toBe(true);

    const p15 = typedPuzzles.find((p) => p.id === 15)!;
    expect(
      tracePuzzle(p15, [
        { id: '1', type: 'grating', row: 4, col: 1, orientation: 'V' },
        { id: '2', type: 'mirror', row: 6, col: 1, orientation: '\\' },
        { id: '3', type: 'mirror', row: 1, col: 1, orientation: '/' },
      ]).mastered
    ).toBe(true);

    const p17 = typedPuzzles.find((p) => p.id === 17)!;
    expect(
      tracePuzzle(p17, [
        { id: '1', type: 'splitter', row: 4, col: 2, orientation: 1 },
        { id: '2', type: 'retro', row: 4, col: 6, orientation: 0 },
        { id: '3', type: 'mirror', row: 4, col: 0, orientation: '/' },
      ]).mastered
    ).toBe(true);
  });
});
