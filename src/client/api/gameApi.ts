import puzzlesData from '../../shared/data/puzzles.json';
import type { PuzzleDef } from '../../shared/engine/types';
import {
  formatStampReceipt,
  getStreakFlair,
  type PlayerState,
  type PuzzleRecord,
  type StampCommentInput,
} from '../../shared/receipt';

export type { PlayerState, PuzzleRecord, StampCommentInput };
export { formatStampReceipt, getStreakFlair };

export interface SaveAttemptInput {
  puzzleId: number;
  puzzleDate: string;
  solved: boolean;
  mastered: boolean;
  piecesUsed: number;
  elapsedMs: number;
}

export interface StampCommentResult {
  ok: boolean;
  receipt: string;
  copiedToClipboard: boolean;
  postedToReddit: boolean;
  commentId?: string;
}

const STORAGE_KEY = 'daily_prism_state_v1';
const PUZZLES = puzzlesData as PuzzleDef[];

function loadLocalState(): PlayerState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { records: {}, streak: 0, lastStreakDate: null };
    }
    const parsed = JSON.parse(raw) as Partial<PlayerState>;
    return {
      records: parsed.records ?? {},
      streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
      lastStreakDate: parsed.lastStreakDate ?? null,
    };
  } catch {
    return { records: {}, streak: 0, lastStreakDate: null };
  }
}

function saveLocalState(state: PlayerState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function getLocalIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysBetween(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00Z`).getTime();
  const b = new Date(`${dateB}T00:00:00Z`).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function getAllPuzzles(): PuzzleDef[] {
  return PUZZLES;
}

export async function getDailyPuzzle(puzzleId?: number): Promise<{
  puzzle: PuzzleDef;
  playerState: PlayerState;
  username?: string;
}> {
  try {
    const query =
      puzzleId !== undefined ? `?puzzleId=${encodeURIComponent(puzzleId)}` : '';
    const res = await fetch(`/api/state${query}`);
    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as {
        puzzle: PuzzleDef;
        playerState: PlayerState;
        username?: string;
      };
      if (data.puzzle && data.playerState) {
        return data;
      }
    }
  } catch {
    // Fallback to localStorage when running standalone Vite without Devvit server
  }

  const playerState = loadLocalState();
  if (puzzleId !== undefined) {
    const found = PUZZLES.find((p) => p.id === puzzleId);
    if (found) {
      return { puzzle: found, playerState };
    }
  }

  return { puzzle: PUZZLES[0], playerState };
}

export async function saveAttempt(
  input: SaveAttemptInput
): Promise<PlayerState> {
  if (!input.solved) {
    return loadLocalState();
  }

  try {
    const res = await fetch('/api/solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as { playerState?: PlayerState };
      if (data.playerState) {
        saveLocalState(data.playerState);
        return data.playerState;
      }
    }
  } catch {
    // Fallback to localStorage below
  }

  const state = loadLocalState();
  const prev = state.records[input.puzzleId];

  const bestPieces =
    prev?.bestPieces != null
      ? Math.min(prev.bestPieces, input.piecesUsed)
      : input.piecesUsed;

  const bestTimeMs =
    prev?.bestTimeMs != null
      ? Math.min(prev.bestTimeMs, input.elapsedMs)
      : input.elapsedMs;

  state.records[input.puzzleId] = {
    solved: true,
    mastered: Boolean(prev?.mastered || input.mastered),
    bestPieces,
    bestTimeMs,
    lastSolvedAt: new Date().toISOString(),
  };

  const today = getLocalIsoDate();
  if (!state.lastStreakDate) {
    state.streak = 1;
    state.lastStreakDate = today;
  } else {
    const gap = daysBetween(state.lastStreakDate, today);
    if (gap === 1) {
      state.streak += 1;
      state.lastStreakDate = today;
    } else if (gap > 1) {
      state.streak = 1;
      state.lastStreakDate = today;
    }
    if (state.streak === 0) {
      state.streak = 1;
    }
  }

  saveLocalState(state);
  return state;
}

export async function postStampComment(
  input: StampCommentInput
): Promise<StampCommentResult> {
  const receipt = formatStampReceipt(input);
  let postedToReddit = false;
  let commentId: string | undefined;

  try {
    const res = await fetch('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        puzzleId: input.puzzle.id,
        piecesUsed: input.piecesUsed,
        coinsLit: input.coinsLit,
        targetsLit: input.targetsLit,
        totalTargets: input.totalTargets,
        mastered: input.mastered,
        streak: input.streak,
      }),
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        receipt?: string;
        postedToReddit?: boolean;
        commentId?: string;
      };
      if (data.ok) {
        postedToReddit = Boolean(data.postedToReddit);
        commentId = data.commentId;
        return {
          ok: true,
          receipt: data.receipt ?? receipt,
          copiedToClipboard: false,
          postedToReddit,
          commentId,
        };
      }
    }
  } catch {
    // Fallback to clipboard copy in local dev
  }

  let copiedToClipboard = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(receipt);
      copiedToClipboard = true;
    }
  } catch {
    copiedToClipboard = false;
  }

  return {
    ok: true,
    receipt,
    copiedToClipboard,
    postedToReddit,
  };
}
