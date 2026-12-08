import express from 'express';
import {
  context,
  createServer,
  getServerPort,
  reddit,
  redis,
} from '@devvit/web/server';
import puzzlesData from '../shared/data/puzzles.json';
import type { PuzzleDef } from '../shared/engine/types';
import {
  formatStampReceipt,
  getStreakFlair,
  type PlayerState,
} from '../shared/receipt';

const PUZZLES = puzzlesData as PuzzleDef[];

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

function getUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00Z`).getTime();
  const b = new Date(`${dateB}T00:00:00Z`).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

function playerRedisKey(userKey: string): string {
  return `prism:player:${userKey}`;
}

function postPuzzleRedisKey(postId: string): string {
  return `prism:post:${postId}:puzzleId`;
}

async function loadPlayerState(userKey: string): Promise<PlayerState> {
  try {
    const raw = await redis.get(playerRedisKey(userKey));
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

async function resolvePuzzleForRequest(
  requestedId?: number
): Promise<PuzzleDef> {
  if (requestedId !== undefined && Number.isFinite(requestedId)) {
    const byParam = PUZZLES.find((p) => p.id === requestedId);
    if (byParam) return byParam;
  }

  const postDataId = context.postData?.puzzleId;
  if (typeof postDataId === 'number') {
    const byPostData = PUZZLES.find((p) => p.id === postDataId);
    if (byPostData) return byPostData;
  }

  if (context.postId) {
    const storedIdRaw = await redis.get(postPuzzleRedisKey(context.postId));
    if (storedIdRaw) {
      const parsedId = Number.parseInt(storedIdRaw, 10);
      const byRedis = PUZZLES.find((p) => p.id === parsedId);
      if (byRedis) return byRedis;
    }
  }

  return PUZZLES[0];
}

async function resolveUsername(): Promise<string | undefined> {
  if (context.username) return context.username;
  try {
    return await reddit.getCurrentUsername();
  } catch {
    return undefined;
  }
}

async function createPuzzlePost(puzzle: PuzzleDef, subredditName: string) {
  const num = String(puzzle.id).padStart(3, '0');
  const post = await reddit.submitCustomPost({
    subredditName,
    title: `The Daily Prism — Puzzle #${num}: ${puzzle.title}`,
    entry: 'default',
    postData: { puzzleId: puzzle.id },
    textFallback: {
      text: `Play The Daily Prism — Puzzle #${num} (${puzzle.title}) on Reddit!`,
    },
  });
  await redis.set(postPuzzleRedisKey(post.id), String(puzzle.id));
  return post;
}

/**
 * GET /api/state
 * Returns the active puzzle plus the player's persistent solve/Par state and streak.
 */
app.get('/api/state', async (req, res) => {
  try {
    const queryId =
      typeof req.query.puzzleId === 'string'
        ? Number.parseInt(req.query.puzzleId, 10)
        : undefined;

    const userKey = context.userId ?? context.loid ?? 'guest';
    const [puzzle, playerState, username] = await Promise.all([
      resolvePuzzleForRequest(queryId),
      loadPlayerState(userKey),
      resolveUsername(),
    ]);

    res.json({
      puzzle,
      playerState,
      username,
      postId: context.postId,
    });
  } catch (err) {
    console.error('GET /api/state error:', err);
    res.status(500).json({ error: 'Failed to load puzzle state' });
  }
});

/**
 * POST /api/solve
 * Persists a solve / Par achievement in Redis, updates the daily streak,
 * and sets subreddit flair at streak milestones (3d, 7d, 14d).
 */
app.post('/api/solve', async (req, res) => {
  try {
    const body = req.body as {
      puzzleId?: number;
      solved?: boolean;
      mastered?: boolean;
      piecesUsed?: number;
      elapsedMs?: number;
    };

    if (!body?.solved || typeof body.puzzleId !== 'number') {
      res.status(400).json({ error: 'Invalid solve payload' });
      return;
    }

    const userKey = context.userId ?? context.loid ?? 'guest';
    const state = await loadPlayerState(userKey);
    const prev = state.records[body.puzzleId];

    const piecesUsed =
      typeof body.piecesUsed === 'number' ? body.piecesUsed : 0;
    const elapsedMs = typeof body.elapsedMs === 'number' ? body.elapsedMs : 0;

    state.records[body.puzzleId] = {
      solved: true,
      mastered: Boolean(prev?.mastered || body.mastered),
      bestPieces:
        prev?.bestPieces != null
          ? Math.min(prev.bestPieces, piecesUsed)
          : piecesUsed,
      bestTimeMs:
        prev?.bestTimeMs != null
          ? Math.min(prev.bestTimeMs, elapsedMs)
          : elapsedMs,
      lastSolvedAt: new Date().toISOString(),
    };

    const today = getUtcIsoDate();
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

    await redis.set(playerRedisKey(userKey), JSON.stringify(state));

    let flairUpdated: string | null = null;
    const milestoneFlair = getStreakFlair(state.streak);
    if (milestoneFlair && context.subredditName) {
      const username = await resolveUsername();
      if (username) {
        try {
          await reddit.setUserFlair({
            subredditName: context.subredditName,
            username,
            text: milestoneFlair,
            backgroundColor: '#16181D',
            textColor: 'light',
          });
          flairUpdated = milestoneFlair;
        } catch (flairErr) {
          console.warn('Unable to update user flair:', flairErr);
        }
      }
    }

    res.json({
      playerState: state,
      flairUpdated,
    });
  } catch (err) {
    console.error('POST /api/solve error:', err);
    res.status(500).json({ error: 'Failed to save solve' });
  }
});

/**
 * POST /api/share
 * Posts a spoiler-free result stamp comment directly onto the current Reddit thread.
 */
app.post('/api/share', async (req, res) => {
  try {
    const body = req.body as {
      puzzleId?: number;
      piecesUsed?: number;
      coinsLit?: number;
      targetsLit?: number;
      totalTargets?: number;
      mastered?: boolean;
      streak?: number;
    };

    const puzzle = PUZZLES.find((p) => p.id === body.puzzleId) ?? PUZZLES[0];
    const userKey = context.userId ?? context.loid ?? 'guest';
    const [playerState, username] = await Promise.all([
      loadPlayerState(userKey),
      resolveUsername(),
    ]);

    const effectiveStreak = Math.max(
      1,
      body.streak ?? playerState.streak ?? 1
    );
    const receipt = formatStampReceipt({
      puzzle,
      piecesUsed: body.piecesUsed ?? 0,
      coinsLit: body.coinsLit ?? 0,
      targetsLit: body.targetsLit,
      totalTargets: body.totalTargets,
      mastered: Boolean(body.mastered),
      streak: effectiveStreak,
    });

    const commentText = username ? `u/${username}\n\n${receipt}` : receipt;

    if (!context.postId) {
      res.json({
        ok: true,
        receipt,
        postedToReddit: false,
      });
      return;
    }

    const comment = await reddit.submitComment({
      id: context.postId,
      text: commentText,
    });

    res.json({
      ok: true,
      receipt,
      postedToReddit: true,
      commentId: comment.id,
    });
  } catch (err) {
    console.error('POST /api/share error:', err);
    res.status(500).json({ error: 'Failed to post result stamp' });
  }
});

/**
 * Internal app install & moderator menu post creation handlers.
 */
app.post('/internal/on-app-install', async (_req, res) => {
  try {
    if (!context.subredditName) {
      res.status(400).json({ status: 'error', message: 'Missing subredditName' });
      return;
    }
    const post = await createPuzzlePost(PUZZLES[0], context.subredditName);
    res.json({
      status: 'success',
      message: `Created initial Daily Prism post ${post.id}`,
    });
  } catch (err) {
    console.error('on-app-install error:', err);
    res.status(500).json({ status: 'error', message: 'Failed to create post' });
  }
});

app.post('/internal/menu/post-create', async (_req, res) => {
  try {
    if (!context.subredditName) {
      res.status(400).json({ status: 'error', message: 'Missing subredditName' });
      return;
    }
    const today = getUtcIsoDate();
    const todayPuzzle = PUZZLES.find((p) => p.date === today) ?? PUZZLES[0];
    const post = await createPuzzlePost(todayPuzzle, context.subredditName);
    res.json({
      navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}`,
    });
  } catch (err) {
    console.error('menu post-create error:', err);
    res.status(500).json({ status: 'error', message: 'Failed to create post' });
  }
});

app.post('/internal/cron/daily-puzzle', async (_req, res) => {
  try {
    if (!context.subredditName) {
      res.status(400).json({ status: 'error', message: 'Missing subredditName' });
      return;
    }
    const today = getUtcIsoDate();
    const lastIdxRaw = await redis.get('prism:daily:index');
    const nextIdx =
      lastIdxRaw != null
        ? (Number.parseInt(lastIdxRaw, 10) + 1) % PUZZLES.length
        : 0;
    const puzzle = PUZZLES.find((p) => p.date === today) ?? PUZZLES[nextIdx];
    await redis.set('prism:daily:index', String(nextIdx));

    const post = await createPuzzlePost(puzzle, context.subredditName);
    res.json({ ok: true, postId: post.id, puzzleId: puzzle.id });
  } catch (err) {
    console.error('daily-puzzle cron error:', err);
    res.status(500).json({ status: 'error' });
  }
});

const port = getServerPort();
const server = createServer(app);
server.on('error', (err) => console.error(`server error; ${err.stack}`));
server.listen(port);
