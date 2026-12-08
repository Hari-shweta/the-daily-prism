import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getAllPuzzles,
  getDailyPuzzle,
  getStreakFlair,
  postStampComment,
  saveAttempt,
  type PlayerState,
} from './api/gameApi';
import {
  BOARD_PX,
  CELL_SIZE,
  ObservatoryCanvas,
} from './components/ObservatoryCanvas';
import {
  isAudioMuted,
  playClickSound,
  playSolveChime,
  setAudioMuted,
} from './engine/audio';
import { rotatePieceOrientation, tracePuzzle } from '../shared/engine/raytracer';
import {
  getPuzzleEmitters,
  getPuzzleReceivers,
  type PieceType,
  type PlacedPiece,
  type PuzzleDef,
  type TargetColor,
} from '../shared/engine/types';

const PIP_COLORS: Record<TargetColor, string> = {
  any: '#E5A93B',
  red: '#FF4D5A',
  blue: '#38BDF8',
  purple: '#C06BFF',
  white: '#F1F5F9',
};

type OverlayView = 'none' | 'receipt' | 'guide' | 'archive';

interface TrayDragState {
  type: PieceType;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  dragging: boolean;
}

function TrayPieceIcon({
  type,
  size = 24,
}: {
  type: PieceType;
  size?: number;
}) {
  if (type === 'mirror') {
    return (
      <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
        <line
          x1="5"
          y1="21"
          x2="21"
          y2="5"
          stroke="#B58938"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <line
          x1="5"
          y1="21"
          x2="21"
          y2="5"
          stroke="#FFF3D1"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (type === 'splitter') {
    return (
      <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
        <path
          d="M 13 4 A 9 9 0 0 1 22 13"
          fill="none"
          stroke="#E5A93B"
          strokeWidth="1.5"
        />
        <line
          x1="5"
          y1="21"
          x2="21"
          y2="5"
          stroke="#8CD8F8"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <line
          x1="5"
          y1="21"
          x2="21"
          y2="5"
          stroke="#FFFFFF"
          strokeWidth="1"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (type === 'dichroic') {
    return (
      <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
        <line
          x1="5"
          y1="21"
          x2="21"
          y2="5"
          stroke="#38BDF8"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="6" cy="20" r="2.6" fill="#FF4D5A" />
        <circle cx="20" cy="6" r="2.6" fill="#FF4D5A" />
      </svg>
    );
  }
  if (type === 'grating') {
    return (
      <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
        <rect
          x="8"
          y="4"
          width="10"
          height="18"
          fill="#262A33"
          stroke="#B58938"
          strokeWidth="1.2"
        />
        <line x1="11" y1="6" x2="11" y2="20" stroke="#FFF3D1" strokeWidth="1.2" />
        <line x1="13" y1="6" x2="13" y2="20" stroke="#FFF3D1" strokeWidth="1.2" />
        <line x1="15" y1="6" x2="15" y2="20" stroke="#FFF3D1" strokeWidth="1.2" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <polygon
        points="13,3 22,8 22,18 13,23 4,18 4,8"
        fill="#232834"
        stroke="#E5A93B"
        strokeWidth="1.5"
      />
      <line x1="13" y1="13" x2="13" y2="4" stroke="#CBE4F9" strokeWidth="1.3" />
      <line x1="13" y1="13" x2="21" y2="18" stroke="#CBE4F9" strokeWidth="1.3" />
      <line x1="13" y1="13" x2="5" y2="18" stroke="#CBE4F9" strokeWidth="1.3" />
      <circle cx="13" cy="13" r="2.4" fill="#FFF3D1" />
    </svg>
  );
}

const PIECE_META: Array<{
  type: PieceType;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    type: 'mirror',
    label: '45° Mirror',
    shortLabel: 'Mirror',
    hint: 'Mirror: Bounces any beam 90°. Tap placed piece to rotate.',
  },
  {
    type: 'splitter',
    label: 'Splitter',
    shortLabel: 'Prism',
    hint: 'Prism: Passes straight & splits 90° (splits White; mixes Red+Blue).',
  },
  {
    type: 'dichroic',
    label: 'Dichroic',
    shortLabel: 'Dichroic',
    hint: 'Dichroic: Reflects Blue 90°, lets Red pass straight.',
  },
  {
    type: 'grating',
    label: 'Grating',
    shortLabel: 'Grating',
    hint: 'Grating: Splits 1 beam 3 ways (White → White + Red + Blue).',
  },
  {
    type: 'retro',
    label: 'Retro Cube',
    shortLabel: 'Retro',
    hint: 'Retro Cube: Bounces any beam 180° straight back.',
  },
];

function getTrayCount(puzzle: PuzzleDef, type: PieceType): number {
  switch (type) {
    case 'mirror':
      return puzzle.tray.mirror;
    case 'splitter':
      return puzzle.tray.splitter;
    case 'dichroic':
      return puzzle.tray.dichroic ?? 0;
    case 'grating':
      return puzzle.tray.grating ?? 0;
    case 'retro':
      return puzzle.tray.retro ?? 0;
  }
}

export function App() {
  const allPuzzles = useMemo(() => getAllPuzzles(), []);
  const [puzzle, setPuzzle] = useState<PuzzleDef>(allPuzzles[0]);
  const [playerState, setPlayerState] = useState<PlayerState>({
    records: {},
    streak: 0,
    lastStreakDate: null,
  });

  const [placedPieces, setPlacedPieces] = useState<PlacedPiece[]>([]);
  const [selectedTrayType, setSelectedTrayType] = useState<PieceType | null>(
    'mirror'
  );
  const [overlay, setOverlay] = useState<OverlayView>('none');
  const [receiptText, setReceiptText] = useState<string>('');
  const [copiedBanner, setCopiedBanner] = useState<boolean>(false);
  const [postedToReddit, setPostedToReddit] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(isAudioMuted());

  // Tray drag-to-board state
  const [trayDrag, setTrayDrag] = useState<TrayDragState | null>(null);
  const [hoverCellExternal, setHoverCellExternal] = useState<{
    row: number;
    col: number;
  } | null>(null);

  const boardWrapRef = useRef<HTMLDivElement | null>(null);
  const puzzleStartTimeRef = useRef<number>(Date.now());
  const lastSavedKeyRef = useRef<string>('');
  const nextIdRef = useRef<number>(1);

  const pickInitialTrayType = (p: PuzzleDef): PieceType | null => {
    const first = PIECE_META.find((m) => getTrayCount(p, m.type) > 0);
    return first ? first.type : null;
  };

  // Load initial daily puzzle
  useEffect(() => {
    void getDailyPuzzle().then(({ puzzle: daily, playerState: st }) => {
      setPuzzle(daily);
      setPlayerState(st);
      setSelectedTrayType(pickInitialTrayType(daily));
      puzzleStartTimeRef.current = Date.now();
    });
  }, []);

  const switchPuzzle = async (targetId: number) => {
    const { puzzle: next, playerState: st } = await getDailyPuzzle(targetId);
    setPuzzle(next);
    setPlayerState(st);
    setPlacedPieces([]);
    setOverlay('none');
    setSelectedTrayType(pickInitialTrayType(next));
    puzzleStartTimeRef.current = Date.now();
    lastSavedKeyRef.current = '';
  };

  // Compute remaining tray counts for all piece types
  const remainingByType = useMemo(() => {
    const map: Record<PieceType, number> = {
      mirror: 0,
      splitter: 0,
      dichroic: 0,
      grating: 0,
      retro: 0,
    };
    for (const meta of PIECE_META) {
      const used = placedPieces.filter((p) => p.type === meta.type).length;
      map[meta.type] = Math.max(0, getTrayCount(puzzle, meta.type) - used);
    }
    return map;
  }, [puzzle, placedPieces]);

  const activeTrayItems = useMemo(
    () => PIECE_META.filter((m) => getTrayCount(puzzle, m.type) > 0),
    [puzzle]
  );

  // Auto-shift selected tray type if active type runs out
  useEffect(() => {
    if (selectedTrayType && remainingByType[selectedTrayType] === 0) {
      const next = activeTrayItems.find((m) => remainingByType[m.type] > 0);
      setSelectedTrayType(next ? next.type : null);
    }
  }, [selectedTrayType, remainingByType, activeTrayItems]);

  // Real-time deterministic raytrace
  const traceResult = useMemo(
    () => tracePuzzle(puzzle, placedPieces),
    [puzzle, placedPieces]
  );

  // Persist solve / Par mastery automatically when achieved
  useEffect(() => {
    if (!traceResult.solved) return;
    const key = `${puzzle.id}:${traceResult.piecesUsed}:${traceResult.mastered}`;
    if (lastSavedKeyRef.current === key) return;
    lastSavedKeyRef.current = key;

    playSolveChime(traceResult.mastered);

    const elapsedMs = Math.max(1000, Date.now() - puzzleStartTimeRef.current);
    void saveAttempt({
      puzzleId: puzzle.id,
      puzzleDate: puzzle.date,
      solved: traceResult.solved,
      mastered: traceResult.mastered,
      piecesUsed: traceResult.piecesUsed,
      elapsedMs,
    }).then((updated) => {
      setPlayerState(updated);
    });
  }, [
    puzzle.id,
    puzzle.date,
    traceResult.solved,
    traceResult.mastered,
    traceResult.piecesUsed,
  ]);

  const placePieceAt = (row: number, col: number, type: PieceType) => {
    if (remainingByType[type] <= 0) return;

    const id = `piece-${nextIdRef.current++}`;
    let newPiece: PlacedPiece;
    if (type === 'mirror') {
      newPiece = { id, type: 'mirror', row, col, orientation: '/' };
    } else if (type === 'splitter') {
      newPiece = { id, type: 'splitter', row, col, orientation: 0 };
    } else if (type === 'dichroic') {
      newPiece = { id, type: 'dichroic', row, col, orientation: '/' };
    } else if (type === 'grating') {
      newPiece = { id, type: 'grating', row, col, orientation: 'V' };
    } else {
      newPiece = { id, type: 'retro', row, col, orientation: 0 };
    }

    setPlacedPieces((prev) => [...prev, newPiece]);
    playClickSound(540);
  };

  const rotatePieceById = (pieceId: string) => {
    setPlacedPieces((prev) =>
      prev.map((p) => (p.id === pieceId ? rotatePieceOrientation(p) : p))
    );
    playClickSound(660);
  };

  const movePieceTo = (pieceId: string, toRow: number, toCol: number) => {
    setPlacedPieces((prev) =>
      prev.map((p) =>
        p.id === pieceId ? { ...p, row: toRow, col: toCol } : p
      )
    );
  };

  const retrievePieceById = (pieceId: string) => {
    const target = placedPieces.find((p) => p.id === pieceId);
    if (!target) return;
    setPlacedPieces((prev) => prev.filter((p) => p.id !== pieceId));
    setSelectedTrayType(target.type);
    playClickSound(380);
  };

  const handleClearTray = () => {
    if (placedPieces.length === 0) return;
    setPlacedPieces([]);
    playClickSound(340);
  };

  const handlePostStamp = async () => {
    const receivers = getPuzzleReceivers(puzzle);
    const res = await postStampComment({
      puzzle,
      piecesUsed: traceResult.piecesUsed,
      coinsLit: traceResult.litCoinIds.length,
      targetsLit: traceResult.litReceiverKeys.length,
      totalTargets: receivers.length,
      mastered: traceResult.mastered,
      streak: Math.max(1, playerState.streak),
    });
    setReceiptText(res.receipt);
    setCopiedBanner(res.copiedToClipboard);
    setPostedToReddit(res.postedToReddit);
    setOverlay('receipt');
  };

  const toggleMute = () => {
    const next = !muted;
    setAudioMuted(next);
    setMuted(next);
  };

  // Dragging from tray onto canvas
  const resolveBoardCellFromClient = (
    clientX: number,
    clientY: number
  ): { row: number; col: number } | null => {
    const canvasEl = boardWrapRef.current?.querySelector('canvas');
    if (!canvasEl) return null;
    const rect = canvasEl.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const x = ((clientX - rect.left) * BOARD_PX) / rect.width;
    const y = ((clientY - rect.top) * BOARD_PX) / rect.height;
    const col = Math.floor(x / CELL_SIZE);
    const row = Math.floor(y / CELL_SIZE);
    if (row < 0 || row >= 8 || col < 0 || col >= 8) return null;
    return { row, col };
  };

  const isBoardCellEmpty = (row: number, col: number): boolean => {
    const emitters = getPuzzleEmitters(puzzle);
    const receivers = getPuzzleReceivers(puzzle);
    if (emitters.some((e) => e.row === row && e.col === col)) return false;
    if (receivers.some((r) => r.row === row && r.col === col)) return false;
    if (puzzle.coins.some((c) => c.row === row && c.col === col)) return false;
    if (puzzle.walls.some((w) => w.row === row && w.col === col)) return false;
    if (puzzle.fixedMirrors.some((m) => m.row === row && m.col === col))
      return false;
    if ((puzzle.combiners ?? []).some((c) => c.row === row && c.col === col))
      return false;
    if ((puzzle.windows ?? []).some((w) => w.row === row && w.col === col))
      return false;
    if (placedPieces.some((p) => p.row === row && p.col === col)) return false;
    return true;
  };

  useEffect(() => {
    if (!trayDrag) return;

    const handleWindowMove = (e: PointerEvent) => {
      const dist = Math.hypot(
        e.clientX - trayDrag.startX,
        e.clientY - trayDrag.startY
      );
      const dragging = trayDrag.dragging || dist > 8;
      setTrayDrag((prev) =>
        prev
          ? {
              ...prev,
              clientX: e.clientX,
              clientY: e.clientY,
              dragging,
            }
          : null
      );
      if (dragging) {
        setHoverCellExternal(resolveBoardCellFromClient(e.clientX, e.clientY));
      }
    };

    const handleWindowUp = (e: PointerEvent) => {
      if (trayDrag.dragging) {
        const cell = resolveBoardCellFromClient(e.clientX, e.clientY);
        if (cell && isBoardCellEmpty(cell.row, cell.col)) {
          placePieceAt(cell.row, cell.col, trayDrag.type);
        }
      } else {
        setSelectedTrayType((prev) =>
          prev === trayDrag.type ? null : trayDrag.type
        );
      }
      setTrayDrag(null);
      setHoverCellExternal(null);
    };

    window.addEventListener('pointermove', handleWindowMove);
    window.addEventListener('pointerup', handleWindowUp);
    return () => {
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', handleWindowUp);
    };
  });

  const startTrayPointerDown = (
    type: PieceType,
    remaining: number,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (remaining <= 0) return;
    setTrayDrag({
      type,
      startX: e.clientX,
      startY: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      dragging: false,
    });
  };

  const totalTray = activeTrayItems.reduce(
    (sum, item) => sum + getTrayCount(puzzle, item.type),
    0
  );
  const compactTray = activeTrayItems.length >= 3;
  const savedRecord = playerState.records[puzzle.id];
  const flair = getStreakFlair(playerState.streak);

  const currentIdx = allPuzzles.findIndex((p) => p.id === puzzle.id);
  const prevPuzzleId =
    currentIdx > 0 ? allPuzzles[currentIdx - 1].id : allPuzzles[allPuzzles.length - 1].id;
  const nextPuzzleId =
    currentIdx < allPuzzles.length - 1 ? allPuzzles[currentIdx + 1].id : allPuzzles[0].id;

  return (
    <main className="prism-shell">
      {/* Header */}
      <header className="prism-header">
        <div className="prism-title-block">
          <h1 className="prism-title">The Daily Prism</h1>
          <div className="prism-subtitle">
            <span>
              #{String(puzzle.id).padStart(3, '0')} · {puzzle.title}
            </span>
            {playerState.streak > 0 && (
              <span>· {playerState.streak}d</span>
            )}
          </div>
        </div>

        <div className="prism-nav">
          <button
            type="button"
            className="brass-icon-btn"
            onClick={() => void switchPuzzle(prevPuzzleId)}
            title="Previous Puzzle"
            aria-label="Previous Puzzle"
          >
            ‹
          </button>
          <button
            type="button"
            className="brass-icon-btn"
            onClick={() =>
              setOverlay((o) => (o === 'archive' ? 'none' : 'archive'))
            }
            title="Puzzle Almanac"
          >
            #{String(puzzle.id).padStart(2, '0')}
          </button>
          <button
            type="button"
            className="brass-icon-btn"
            onClick={() => void switchPuzzle(nextPuzzleId)}
            title="Next Puzzle"
            aria-label="Next Puzzle"
          >
            ›
          </button>
          <button
            type="button"
            className="brass-icon-btn"
            onClick={toggleMute}
            title={muted ? 'Unmute Clicks' : 'Mute Clicks'}
            aria-label={muted ? 'Unmute Clicks' : 'Mute Clicks'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            className="brass-icon-btn"
            onClick={() =>
              setOverlay((o) => (o === 'guide' ? 'none' : 'guide'))
            }
            title="Observatory Manual"
            aria-label="Observatory Manual"
          >
            ?
          </button>
        </div>
      </header>

      {/* Telemetry HUD */}
      <section className="prism-hud" aria-label="Puzzle Telemetry">
        <div className="hud-group" title="Targets Lit">
          {getPuzzleReceivers(puzzle).length > 1 ? (
            <>
              {getPuzzleReceivers(puzzle).map((rec, idx) => {
                const key = rec.id ?? `${rec.row},${rec.col}`;
                const lit = traceResult.litReceiverKeys.includes(key);
                const col = PIP_COLORS[rec.color ?? 'any'];
                return (
                  <span
                    key={key || idx}
                    className={`coin-pip ${lit ? 'lit' : ''}`}
                    style={{
                      borderColor: lit ? '#FFF3D1' : col,
                      background: lit ? col : '#232227',
                      boxShadow: lit ? `0 0 6px ${col}` : undefined,
                    }}
                  />
                );
              })}
              <span>
                {traceResult.litReceiverKeys.length +
                  traceResult.litCoinIds.length}
                /
                {getPuzzleReceivers(puzzle).length + puzzle.coins.length}
              </span>
            </>
          ) : (
            <>
              {puzzle.coins.map((coin) => {
                const lit = traceResult.litCoinIds.includes(coin.id);
                const col = PIP_COLORS[coin.color ?? 'any'];
                return (
                  <span
                    key={coin.id}
                    className={`coin-pip ${lit ? 'lit' : ''}`}
                    style={{
                      borderColor: lit ? '#FFF3D1' : col,
                      background: lit ? col : '#232227',
                      boxShadow: lit ? `0 0 6px ${col}` : undefined,
                    }}
                  />
                );
              })}
              <span>
                {traceResult.litCoinIds.length}/{puzzle.coins.length}
              </span>
            </>
          )}
        </div>

        <div className="par-badge">
          {traceResult.piecesUsed} / {totalTray} · PAR {puzzle.par}
        </div>

        <div
          className={`tier-pill ${
            traceResult.mastered
              ? 'mastered'
              : traceResult.solved
                ? 'solved'
                : savedRecord?.mastered
                  ? 'mastered'
                  : savedRecord?.solved
                    ? 'solved'
                    : ''
          }`}
        >
          {traceResult.mastered
            ? '★ PAR MASTER'
            : traceResult.solved
              ? 'SOLVED'
              : savedRecord?.mastered
                ? '★ PAR SAVED'
                : savedRecord?.solved
                  ? 'CLEARED'
                  : 'ALIGNING'}
        </div>
      </section>

      {/* 352x352 Observatory Canvas */}
      <div className="board-frame" ref={boardWrapRef}>
        <ObservatoryCanvas
          puzzle={puzzle}
          placedPieces={placedPieces}
          traceResult={traceResult}
          selectedTrayType={selectedTrayType}
          draggingTrayType={trayDrag?.dragging ? trayDrag.type : null}
          hoverCellExternal={hoverCellExternal}
          onPlacePiece={placePieceAt}
          onRotatePiece={rotatePieceById}
          onMovePiece={movePieceTo}
          onRetrievePiece={retrievePieceById}
        />
      </div>

      {/* Bottom Brass Tray & Clear Action */}
      <section className="tray-section" aria-label="Optical Piece Tray">
        <div className="tray-row">
          {activeTrayItems.map((item) => {
            const rem = remainingByType[item.type];
            return (
              <button
                key={item.type}
                type="button"
                disabled={rem === 0}
                className={`tray-slot ${compactTray ? 'compact' : ''} ${
                  selectedTrayType === item.type && rem > 0 ? 'selected' : ''
                }`}
                onPointerDown={(e) => startTrayPointerDown(item.type, rem, e)}
              >
                <TrayPieceIcon type={item.type} size={compactTray ? 20 : 25} />
                <span className="tray-meta">
                  <span className="tray-label">
                    {compactTray ? item.shortLabel : item.label}
                  </span>
                  <span className="tray-count">
                    {compactTray ? `×${rem}` : `×${rem} left`}
                  </span>
                </span>
              </button>
            );
          })}

          <button
            type="button"
            className="clear-btn"
            onClick={handleClearTray}
            disabled={placedPieces.length === 0}
          >
            {compactTray ? 'Clear' : 'Clear Tray'}
          </button>
        </div>

        {/* Two-tier Victory / Tactile Hint Footer */}
        <div className="footer-strip">
          {traceResult.solved ? (
            <>
              <span className="footer-hint">
                {traceResult.mastered ? (
                  <>
                    <strong>Master of Light!</strong> Par {puzzle.par} achieved.
                  </>
                ) : (
                  <>
                    <strong>Solved!</strong> Par {puzzle.par} badge is still
                    open.
                  </>
                )}
              </span>
              <button
                type="button"
                className="share-btn"
                onClick={() => void handlePostStamp()}
              >
                Post Result to Thread
              </button>
            </>
          ) : traceResult.interferencePoints.length > 0 ? (
            <span className="footer-hint" style={{ color: '#FF94A8' }}>
              <strong>Crossed beams!</strong> Different colors collide in open
              space — route around or merge in a Prism.
            </span>
          ) : selectedTrayType ? (
            <span className="footer-hint">
              <strong>
                {PIECE_META.find((m) => m.type === selectedTrayType)?.hint.split(
                  ':'
                )[0]}
                :
              </strong>
              {PIECE_META.find((m) => m.type === selectedTrayType)?.hint
                .split(':')
                .slice(1)
                .join(':')}
            </span>
          ) : (
            <span className="footer-hint">
              Tap placed piece to rotate · Double-tap or right-click to reclaim
            </span>
          )}
        </div>
      </section>

      {/* Floating Ghost when dragging from tray */}
      {trayDrag?.dragging && (
        <div
          className="drag-ghost"
          style={{ left: trayDrag.clientX, top: trayDrag.clientY }}
        >
          <TrayPieceIcon type={trayDrag.type} />
        </div>
      )}

      {/* Overlay: Share Stamp Receipt */}
      {overlay === 'receipt' && (
        <div className="prism-overlay" role="dialog" aria-label="Result Receipt">
          <div className="overlay-head">
            <h2 className="overlay-title">Observatory Receipt</h2>
            <button
              type="button"
              className="brass-icon-btn"
              onClick={() => setOverlay('none')}
            >
              ✕
            </button>
          </div>
          <div className="receipt-box">{receiptText}</div>
          {postedToReddit && (
            <div style={{ fontSize: 11, color: '#E5A93B' }}>
              ✓ Spoiler-free stamp posted directly to the Reddit thread!
            </div>
          )}
          {!postedToReddit && copiedBanner && (
            <div style={{ fontSize: 11, color: '#E5A93B' }}>
              ✓ Spoiler-free stamp copied to clipboard (ready for Reddit
              comment).
            </div>
          )}
          {flair && (
            <div style={{ fontSize: 11, color: '#FFF3D1' }}>
              ★ Streak Flair Unlocked: <strong>{flair}</strong>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
            {!traceResult.mastered && (
              <button
                type="button"
                className="clear-btn"
                style={{ padding: '8px 12px', flex: 1 }}
                onClick={() => setOverlay('none')}
              >
                Replay for Par {puzzle.par}
              </button>
            )}
            <button
              type="button"
              className="share-btn"
              style={{ padding: '8px 12px', flex: 1 }}
              onClick={() => void switchPuzzle(nextPuzzleId)}
            >
              Next Puzzle (#{String(nextPuzzleId).padStart(3, '0')}) →
            </button>
          </div>
        </div>
      )}

      {/* Overlay: Guide */}
      {overlay === 'guide' && (
        <div
          className="prism-overlay"
          role="dialog"
          aria-label="Observatory Manual"
        >
          <div className="overlay-head">
            <h2 className="overlay-title">Observatory Manual</h2>
            <button
              type="button"
              className="brass-icon-btn"
              onClick={() => setOverlay('none')}
            >
              ✕
            </button>
          </div>

          <div className="guide-text" style={{ color: '#EDE6D6' }}>
            Ignite every <strong>Coin</strong> and match each{' '}
            <strong>Target Ring</strong> with its beam color. Tap/drag to place,
            tap to rotate, double-tap or right-click to reclaim. Beat{' '}
            <strong>Par</strong> for <strong>★ Master of Light</strong>.
          </div>

          <div className="guide-section-label">Your Optical Instruments</div>
          <div className="guide-list">
            <div className="guide-row">
              <div className="guide-icon">
                <TrayPieceIcon type="mirror" size={22} />
              </div>
              <div className="guide-text">
                <strong>45° Mirror:</strong> Bounces any beam 90° (<code>/</code>{' '}
                or <code>\</code>).
              </div>
            </div>

            <div className="guide-row">
              <div className="guide-icon">
                <TrayPieceIcon type="splitter" size={22} />
              </div>
              <div className="guide-text">
                <strong>Prism (Splitter):</strong> Lets beam pass straight &amp;
                splits 90° toward its gold arc. Splits <strong>White</strong>{' '}
                into <span style={{ color: '#FF4D5A' }}>Red</span> +{' '}
                <span style={{ color: '#38BDF8' }}>Blue</span>; merges{' '}
                <span style={{ color: '#FF4D5A' }}>Red</span> +{' '}
                <span style={{ color: '#38BDF8' }}>Blue</span> →{' '}
                <span style={{ color: '#C06BFF' }}>Purple</span>.
              </div>
            </div>

            <div className="guide-row">
              <div className="guide-icon">
                <TrayPieceIcon type="dichroic" size={22} />
              </div>
              <div className="guide-text">
                <strong>Dichroic Mirror:</strong> Reflects{' '}
                <span style={{ color: '#38BDF8' }}>Blue</span> 90°, transmits{' '}
                <span style={{ color: '#FF4D5A' }}>Red</span> straight. Splits{' '}
                <span style={{ color: '#C06BFF' }}>Purple</span> or{' '}
                <strong>White</strong> apart!
              </div>
            </div>

            <div className="guide-row">
              <div className="guide-icon">
                <TrayPieceIcon type="grating" size={22} />
              </div>
              <div className="guide-text">
                <strong>Diffraction Grating:</strong> Splits 1 beam into 3 ways
                (straight + ±90°). Splits <strong>White</strong> into White +
                Red + Blue.
              </div>
            </div>

            <div className="guide-row">
              <div className="guide-icon">
                <TrayPieceIcon type="retro" size={22} />
              </div>
              <div className="guide-text">
                <strong>Retro Cube:</strong> Bounces any beam 180° straight
                back along its path.
              </div>
            </div>
          </div>

          <div className="guide-section-label">Board Fixtures &amp; Lenses</div>
          <div className="guide-list">
            <div className="guide-row">
              <div className="guide-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="4" y="4" width="16" height="16" fill="#241F31" stroke="#C06BFF" strokeWidth="1.6" />
                  <circle cx="9.5" cy="12" r="2.4" fill="#FF4D5A" />
                  <circle cx="14.5" cy="12" r="2.4" fill="#38BDF8" />
                  <circle cx="12" cy="12" r="2.2" fill="#C06BFF" />
                </svg>
              </div>
              <div className="guide-text">
                <strong>Combiner Box:</strong> Joins{' '}
                <span style={{ color: '#FF4D5A' }}>Red</span> +{' '}
                <span style={{ color: '#38BDF8' }}>Blue</span> entering from any
                side into a <span style={{ color: '#C06BFF' }}>Purple</span>{' '}
                beam.
              </div>
            </div>

            <div className="guide-row">
              <div className="guide-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="4" y="4" width="16" height="16" fill="rgba(148,197,224,0.12)" stroke="#B58938" strokeWidth="1.4" />
                  <line x1="9.5" y1="7" x2="9.5" y2="17" stroke="#E5A93B" strokeWidth="2" />
                  <line x1="14.5" y1="7" x2="14.5" y2="17" stroke="#E5A93B" strokeWidth="2" />
                </svg>
              </div>
              <div className="guide-text">
                <strong>Slit Polarizer:</strong> Brass bars only allow beams
                aligned parallel (vertical <code>||</code> or horizontal{' '}
                <code>=</code>).
              </div>
            </div>

            <div className="guide-row">
              <div className="guide-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                  <polygon points="12,3 21,12 12,21 3,12" fill="rgba(56,189,248,0.22)" stroke="#38BDF8" strokeWidth="1.8" />
                </svg>
              </div>
              <div className="guide-text">
                <strong>Color Filter:</strong> Only passes matching tint
                (filters <strong>White</strong> into Red or Blue).
              </div>
            </div>

            <div className="guide-row">
              <div className="guide-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="8" fill="rgba(226,232,240,0.1)" stroke="#94A3B8" strokeWidth="1.4" />
                  <line x1="6" y1="12" x2="18" y2="12" stroke="#E5A93B" strokeWidth="1.2" />
                  <line x1="12" y1="6" x2="12" y2="18" stroke="#E5A93B" strokeWidth="1.2" />
                </svg>
              </div>
              <div className="guide-text">
                <strong>Crystal Bridge:</strong> Lets two different colors cross
                at 90° safely; otherwise different colors collide (✕).
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Overlay: 25-Puzzle Almanac */}
      {overlay === 'archive' && (
        <div
          className="prism-overlay"
          role="dialog"
          aria-label="Observatory Almanac"
        >
          <div className="overlay-head">
            <h2 className="overlay-title">Observatory Almanac (25)</h2>
            <button
              type="button"
              className="brass-icon-btn"
              onClick={() => setOverlay('none')}
            >
              ✕
            </button>
          </div>
          <div className="archive-grid">
            {allPuzzles.map((p) => {
              const rec = playerState.records[p.id];
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void switchPuzzle(p.id)}
                  className={`archive-item ${
                    p.id === puzzle.id ? 'active' : ''
                  } ${rec?.mastered ? 'mastered' : ''}`}
                  title={`#${p.id} ${p.title} (${p.date})`}
                >
                  <span>#{String(p.id).padStart(2, '0')}</span>
                  <span style={{ fontSize: 9.5, color: '#E5A93B' }}>
                    {rec?.mastered ? '★ PAR' : rec?.solved ? '✓' : `P${p.par}`}
                  </span>
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: 10.5, color: '#98948A', marginTop: 'auto' }}>
            Featured Benchmark: #14 The Meridian Split (2026-12-08)
          </div>
        </div>
      )}
    </main>
  );
}

export default App;
