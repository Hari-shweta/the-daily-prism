import puzzles from '../src/shared/data/puzzles.json';
import { verifyPuzzle } from '../src/shared/engine/solver';
import type { PuzzleDef } from '../src/shared/engine/types';

const typedPuzzles = puzzles as PuzzleDef[];

console.log(`Verifying ${typedPuzzles.length} Daily Prism puzzles...\n`);

let failures = 0;

for (const puzzle of typedPuzzles) {
  const report = verifyPuzzle(puzzle);
  const totalTray =
    puzzle.tray.mirror +
    puzzle.tray.splitter +
    (puzzle.tray.dichroic ?? 0) +
    (puzzle.tray.grating ?? 0) +
    (puzzle.tray.retro ?? 0);
  const hasNonPar = report.nonParSolution !== null;

  if (!report.solvable || !report.parMatchesMin || report.issues.length > 0) {
    failures++;
    console.error(
      `[FAIL] #${puzzle.id} (${puzzle.date}) "${puzzle.title}":`,
      report.issues.join('; ')
    );
  } else {
    const parStr = report.parSolution
      ?.map((p) => `${p.type}(${p.row},${p.col},${p.orientation})`)
      .join(' ');
    console.log(
      `[PASS] #${String(puzzle.id).padStart(2, '0')} ${puzzle.date} "${puzzle.title}" | Par ${puzzle.par}/${totalTray} | Non-Par: ${hasNonPar ? 'yes' : 'no'} | ${parStr}`
    );
  }
}

console.log(
  `\nSummary: ${typedPuzzles.length - failures}/${typedPuzzles.length} puzzles passed.`
);

if (failures > 0 || typedPuzzles.length !== 25) {
  process.exit(1);
}
