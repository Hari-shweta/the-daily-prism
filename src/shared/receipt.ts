import type { PuzzleDef } from './engine/types';

export interface PuzzleRecord {
  solved: boolean;
  mastered: boolean;
  bestPieces: number | null;
  bestTimeMs: number | null;
  lastSolvedAt: string | null;
}

export interface PlayerState {
  records: Record<number, PuzzleRecord>;
  streak: number;
  lastStreakDate: string | null;
}

export interface StampCommentInput {
  puzzle: PuzzleDef;
  piecesUsed: number;
  coinsLit: number;
  targetsLit?: number;
  totalTargets?: number;
  mastered: boolean;
  streak: number;
}

export function getStreakFlair(streak: number): string | null {
  if (streak >= 14) return '14-Day Keeper of the Prism';
  if (streak >= 7) return '7-Day Optician';
  if (streak >= 3) return '3-Day Apprentice';
  return null;
}

export function getTotalTrayCount(puzzle: PuzzleDef): number {
  return (
    puzzle.tray.mirror +
    puzzle.tray.splitter +
    (puzzle.tray.dichroic ?? 0) +
    (puzzle.tray.grating ?? 0) +
    (puzzle.tray.retro ?? 0)
  );
}

export function formatStampReceipt(input: StampCommentInput): string {
  const num = String(input.puzzle.id).padStart(3, '0');
  const totalTray = getTotalTrayCount(input.puzzle);
  const rank = input.mastered
    ? 'Master of Light (Par Achieved)'
    : 'Prism Aligned';
  const streakVal = Math.max(1, input.streak);
  const streakLabel = `${streakVal} ${streakVal === 1 ? 'Day' : 'Days'}`;

  const targetSegment =
    input.puzzle.coins.length > 0
      ? `Coins: ${input.coinsLit} / ${input.puzzle.coins.length}`
      : `Lenses: ${input.targetsLit ?? 0} / ${input.totalTargets ?? 1}`;

  return [
    `THE DAILY PRISM — PUZZLE #${num}`,
    `Rank: ${rank} | ${targetSegment} | Pieces: ${input.piecesUsed} / ${totalTray} (Par ${input.puzzle.par}) | Streak: ${streakLabel}`,
  ].join('\n');
}
