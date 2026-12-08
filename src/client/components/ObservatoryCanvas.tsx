import React, { useEffect, useRef, useState } from 'react';
import {
  getPuzzleEmitters,
  getPuzzleReceivers,
  type CombinerDef,
  type Direction,
  type GratingOrientation,
  type LightColor,
  type MirrorOrientation,
  type PieceType,
  type PlacedPiece,
  type PuzzleDef,
  type SplitterOrientation,
  type TargetColor,
  type TraceResult,
  type WindowDef,
} from '../../shared/engine/types';

export const CELL_SIZE = 44;
export const BOARD_PX = CELL_SIZE * 8; // 352px x 352px

interface Particle {
  segIndex: number;
  t: number;
  speed: number;
  size: number;
}

interface RotationAnim {
  fromAngle: number;
  toAngle: number;
  startMs: number;
}

interface DragState {
  pieceId: string;
  originRow: number;
  originCol: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  moved: boolean;
}

export interface ObservatoryCanvasProps {
  puzzle: PuzzleDef;
  placedPieces: PlacedPiece[];
  traceResult: TraceResult;
  selectedTrayType: PieceType | null;
  draggingTrayType: PieceType | null;
  hoverCellExternal: { row: number; col: number } | null;
  onPlacePiece: (row: number, col: number, type: PieceType) => void;
  onRotatePiece: (pieceId: string) => void;
  onMovePiece: (pieceId: string, toRow: number, toCol: number) => void;
  onRetrievePiece: (pieceId: string) => void;
}

const BEAM_COLORS: Record<
  LightColor,
  { bloom: string; mid: string; core: string; rgb: string }
> = {
  amber: {
    bloom: 'rgba(217, 155, 56, 0.18)',
    mid: '#E5A93B',
    core: '#FFF3D1',
    rgb: '229, 169, 59',
  },
  white: {
    bloom: 'rgba(226, 232, 240, 0.2)',
    mid: '#CBD5E1',
    core: '#FFFFFF',
    rgb: '241, 245, 249',
  },
  red: {
    bloom: 'rgba(255, 77, 90, 0.22)',
    mid: '#FF4D5A',
    core: '#FFD9DD',
    rgb: '255, 77, 90',
  },
  blue: {
    bloom: 'rgba(56, 189, 248, 0.22)',
    mid: '#38BDF8',
    core: '#E0F7FF',
    rgb: '56, 189, 248',
  },
  purple: {
    bloom: 'rgba(192, 107, 255, 0.24)',
    mid: '#C06BFF',
    core: '#F4E5FF',
    rgb: '192, 107, 255',
  },
};

const TARGET_HEX: Record<TargetColor, string> = {
  any: '#D99B38',
  red: '#FF4D5A',
  blue: '#38BDF8',
  purple: '#C06BFF',
  white: '#F1F5F9',
};

function mirrorAngleRad(orientation: MirrorOrientation): number {
  return orientation === '/' ? -Math.PI / 4 : Math.PI / 4;
}

function splitterAngleRad(orientation: SplitterOrientation): number {
  return orientation * (Math.PI / 2);
}

function gratingAngleRad(orientation: GratingOrientation): number {
  return orientation === 'V' ? 0 : Math.PI / 2;
}

function pieceAngleRad(
  type: PieceType,
  orientation: MirrorOrientation | SplitterOrientation | GratingOrientation | 0
): number {
  if (type === 'mirror' || type === 'dichroic') {
    return mirrorAngleRad(orientation as MirrorOrientation);
  }
  if (type === 'splitter') {
    return splitterAngleRad(orientation as SplitterOrientation);
  }
  if (type === 'grating') {
    return gratingAngleRad(orientation as GratingOrientation);
  }
  return 0;
}

function dirToAngleRad(dir: Direction): number {
  switch (dir) {
    case 'E':
      return 0;
    case 'S':
      return Math.PI / 2;
    case 'W':
      return Math.PI;
    case 'N':
      return -Math.PI / 2;
  }
}

function shortestAngleLerp(from: number, to: number, t: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * t;
}

export const ObservatoryCanvas: React.FC<ObservatoryCanvasProps> = ({
  puzzle,
  placedPieces,
  traceResult,
  selectedTrayType,
  draggingTrayType,
  hoverCellExternal,
  onPlacePiece,
  onRotatePiece,
  onMovePiece,
  onRetrievePiece,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverCell, setHoverCell] = useState<{ row: number; col: number } | null>(
    null
  );

  const propsRef = useRef({
    puzzle,
    placedPieces,
    traceResult,
    selectedTrayType,
    draggingTrayType,
    hoverCellExternal,
    hoverCell,
  });
  propsRef.current = {
    puzzle,
    placedPieces,
    traceResult,
    selectedTrayType,
    draggingTrayType,
    hoverCellExternal,
    hoverCell,
  };

  const dragRef = useRef<DragState | null>(null);
  const lastTapRef = useRef<{ pieceId: string; time: number } | null>(null);
  const rotAnimRef = useRef<Map<string, RotationAnim>>(new Map());
  const prevOrientRef = useRef<Map<string, string | number>>(new Map());

  useEffect(() => {
    const now = performance.now();
    const nextMap = new Map<string, string | number>();
    for (const piece of placedPieces) {
      nextMap.set(piece.id, piece.orientation);
      const prev = prevOrientRef.current.get(piece.id);
      if (prev !== undefined && prev !== piece.orientation) {
        const fromAngle = pieceAngleRad(piece.type, prev as MirrorOrientation);
        const toAngle = pieceAngleRad(piece.type, piece.orientation);
        rotAnimRef.current.set(piece.id, {
          fromAngle,
          toAngle,
          startMs: now,
        });
      }
    }
    prevOrientRef.current = nextMap;
  }, [placedPieces]);

  const isCellEmpty = (
    row: number,
    col: number,
    ignorePieceId?: string
  ): boolean => {
    if (
      row < 0 ||
      row >= puzzle.gridSize ||
      col < 0 ||
      col >= puzzle.gridSize
    ) {
      return false;
    }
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
    if (
      placedPieces.some(
        (p) => p.id !== ignorePieceId && p.row === row && p.col === col
      )
    ) {
      return false;
    }
    return true;
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, row: -1, col: -1 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = BOARD_PX / rect.width;
    const scaleY = BOARD_PX / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    const col = Math.floor(x / CELL_SIZE);
    const row = Math.floor(y / CELL_SIZE);
    return { x, y, row, col };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    const { x, y, row, col } = getCanvasPoint(e);
    if (row < 0 || row >= 8 || col < 0 || col >= 8) return;

    const hitPiece = placedPieces.find((p) => p.row === row && p.col === col);
    if (hitPiece) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        pieceId: hitPiece.id,
        originRow: row,
        originCol: col,
        startX: x,
        startY: y,
        currentX: x,
        currentY: y,
        moved: false,
      };
      return;
    }

    if (selectedTrayType && isCellEmpty(row, col)) {
      onPlacePiece(row, col, selectedTrayType);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y, row, col } = getCanvasPoint(e);

    if (row >= 0 && row < 8 && col >= 0 && col < 8) {
      setHoverCell({ row, col });
    } else {
      setHoverCell(null);
    }

    const drag = dragRef.current;
    if (!drag) return;

    const dist = Math.hypot(x - drag.startX, y - drag.startY);
    if (dist > 7) {
      drag.moved = true;
    }
    drag.currentX = x;
    drag.currentY = y;

    if (drag.moved && row >= 0 && row < 8 && col >= 0 && col >= 0 && col < 8) {
      if (isCellEmpty(row, col, drag.pieceId)) {
        const piece = placedPieces.find((p) => p.id === drag.pieceId);
        if (piece && (piece.row !== row || piece.col !== col)) {
          onMovePiece(drag.pieceId, row, col);
        }
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const { row, col } = getCanvasPoint(e);

    if (drag.moved) {
      if (row < 0 || row >= 8 || col < 0 || col >= 8) {
        onRetrievePiece(drag.pieceId);
      }
      return;
    }

    const now = performance.now();
    const lastTap = lastTapRef.current;
    if (
      lastTap &&
      lastTap.pieceId === drag.pieceId &&
      now - lastTap.time < 280
    ) {
      lastTapRef.current = null;
      onRetrievePiece(drag.pieceId);
    } else {
      lastTapRef.current = { pieceId: drag.pieceId, time: now };
      onRotatePiece(drag.pieceId);
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) * BOARD_PX) / rect.width;
    const y = ((e.clientY - rect.top) * BOARD_PX) / rect.height;
    const col = Math.floor(x / CELL_SIZE);
    const row = Math.floor(y / CELL_SIZE);
    const hitPiece = placedPieces.find((p) => p.row === row && p.col === col);
    if (hitPiece) {
      onRetrievePiece(hitPiece.id);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles: Particle[] = Array.from({ length: 30 }, (_, idx) => ({
      segIndex: idx,
      t: (idx * 0.137) % 1,
      speed: 0.45 + (idx % 5) * 0.12,
      size: 1.4 + (idx % 3) * 0.45,
    }));

    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const targetW = BOARD_PX * dpr;
      const targetH = BOARD_PX * dpr;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const {
        puzzle: curPuzzle,
        placedPieces: curPlaced,
        traceResult: curTrace,
        selectedTrayType: curSelected,
        draggingTrayType: curDraggingTray,
        hoverCellExternal: curExtHover,
        hoverCell: curHover,
      } = propsRef.current;

      const emitters = getPuzzleEmitters(curPuzzle);
      const receivers = getPuzzleReceivers(curPuzzle);

      // 1. Engraved slate grid background & recessed tiles
      ctx.fillStyle = '#16181D';
      ctx.fillRect(0, 0, BOARD_PX, BOARD_PX);

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const x = c * CELL_SIZE;
          const y = r * CELL_SIZE;

          ctx.fillStyle = '#1D2027';
          ctx.fillRect(x + 1.5, y + 1.5, CELL_SIZE - 3, CELL_SIZE - 3);

          ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4);

          ctx.strokeStyle = 'rgba(181, 137, 56, 0.24)';
          ctx.lineWidth = 1;
          const tick = 4;
          const pad = 3.5;

          ctx.beginPath();
          ctx.moveTo(x + pad, y + pad + tick);
          ctx.lineTo(x + pad, y + pad);
          ctx.lineTo(x + pad + tick, y + pad);

          ctx.moveTo(x + CELL_SIZE - pad - tick, y + pad);
          ctx.lineTo(x + CELL_SIZE - pad, y + pad);
          ctx.lineTo(x + CELL_SIZE - pad, y + pad + tick);

          ctx.moveTo(x + pad, y + CELL_SIZE - pad - tick);
          ctx.lineTo(x + pad, y + CELL_SIZE - pad);
          ctx.lineTo(x + pad + tick, y + CELL_SIZE - pad);

          ctx.moveTo(x + CELL_SIZE - pad - tick, y + CELL_SIZE - pad);
          ctx.lineTo(x + CELL_SIZE - pad, y + CELL_SIZE - pad);
          ctx.lineTo(x + CELL_SIZE - pad, y + CELL_SIZE - pad - tick);
          ctx.stroke();
        }
      }

      // 2. Placement ghost preview
      const activePreviewType = curDraggingTray ?? curSelected;
      const activeHover = curDraggingTray ? curExtHover : curHover;
      if (activePreviewType && activeHover) {
        const { row: hr, col: hc } = activeHover;
        const canPlace =
          hr >= 0 &&
          hr < 8 &&
          hc >= 0 &&
          hc < 8 &&
          !emitters.some((e) => e.row === hr && e.col === hc) &&
          !receivers.some((r) => r.row === hr && r.col === hc) &&
          !curPuzzle.coins.some((c) => c.row === hr && c.col === hc) &&
          !curPuzzle.walls.some((w) => w.row === hr && w.col === hc) &&
          !curPuzzle.fixedMirrors.some((m) => m.row === hr && m.col === hc) &&
          !(curPuzzle.combiners ?? []).some(
            (c) => c.row === hr && c.col === hc
          ) &&
          !(curPuzzle.windows ?? []).some(
            (w) => w.row === hr && w.col === hc
          ) &&
          !curPlaced.some((p) => p.row === hr && p.col === hc);

        if (canPlace) {
          const px = hc * CELL_SIZE;
          const py = hr * CELL_SIZE;
          ctx.save();
          ctx.fillStyle = 'rgba(229, 169, 59, 0.1)';
          ctx.strokeStyle = 'rgba(229, 169, 59, 0.55)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([4, 3]);
          ctx.fillRect(px + 3, py + 3, CELL_SIZE - 6, CELL_SIZE - 6);
          ctx.strokeRect(px + 3, py + 3, CELL_SIZE - 6, CELL_SIZE - 6);
          ctx.setLineDash([]);

          ctx.globalAlpha = 0.52;
          const gcx = px + CELL_SIZE / 2;
          const gcy = py + CELL_SIZE / 2;
          if (activePreviewType === 'mirror') {
            drawMirrorPiece(ctx, gcx, gcy, -Math.PI / 4, false);
          } else if (activePreviewType === 'splitter') {
            drawSplitterPiece(ctx, gcx, gcy, 0);
          } else if (activePreviewType === 'dichroic') {
            drawDichroicPiece(ctx, gcx, gcy, -Math.PI / 4);
          } else if (activePreviewType === 'grating') {
            drawGratingPiece(ctx, gcx, gcy, 0);
          } else {
            drawRetroPiece(ctx, gcx, gcy);
          }
          ctx.restore();
        }
      }

      // 3. Obsidian Pillars (Walls)
      for (const wall of curPuzzle.walls) {
        drawObsidianPillar(
          ctx,
          wall.col * CELL_SIZE,
          wall.row * CELL_SIZE,
          CELL_SIZE
        );
      }

      // 4. Multi-Pass Laser Beam Glow grouped by LightColor
      const pulse = 0.92 + 0.08 * Math.sin(now * 0.005);
      const segs = curTrace.segments;

      if (segs.length > 0) {
        const byColor = new Map<LightColor, typeof segs>();
        for (const s of segs) {
          const arr = byColor.get(s.color) ?? [];
          arr.push(s);
          byColor.set(s.color, arr);
        }

        ctx.save();
        ctx.lineCap = 'round';

        for (const [color, group] of byColor.entries()) {
          const pal = BEAM_COLORS[color];

          // Pass 1: Wide outer bloom
          ctx.strokeStyle = `rgba(${pal.rgb}, ${(0.2 * pulse).toFixed(3)})`;
          ctx.lineWidth = 12;
          ctx.beginPath();
          for (const s of group) {
            ctx.moveTo(s.fromX * CELL_SIZE, s.fromY * CELL_SIZE);
            ctx.lineTo(s.toX * CELL_SIZE, s.toY * CELL_SIZE);
          }
          ctx.stroke();

          // Pass 2: Crisp mid beam
          ctx.strokeStyle = pal.mid;
          ctx.lineWidth = 4;
          ctx.beginPath();
          for (const s of group) {
            ctx.moveTo(s.fromX * CELL_SIZE, s.fromY * CELL_SIZE);
            ctx.lineTo(s.toX * CELL_SIZE, s.toY * CELL_SIZE);
          }
          ctx.stroke();

          // Pass 3: Bright core
          ctx.strokeStyle = pal.core;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          for (const s of group) {
            ctx.moveTo(s.fromX * CELL_SIZE, s.fromY * CELL_SIZE);
            ctx.lineTo(s.toX * CELL_SIZE, s.toY * CELL_SIZE);
          }
          ctx.stroke();
        }

        // Impact sparks on walls, emitters, and blocked windows
        for (const s of segs) {
          if (
            s.terminatedAt === 'wall' ||
            s.terminatedAt === 'emitter' ||
            s.terminatedAt === 'window-block'
          ) {
            const pal = BEAM_COLORS[s.color];
            const ix = s.toX * CELL_SIZE;
            const iy = s.toY * CELL_SIZE;
            const grad = ctx.createRadialGradient(ix, iy, 0, ix, iy, 7);
            grad.addColorStop(0, pal.core);
            grad.addColorStop(0.5, `rgba(${pal.rgb}, 0.45)`);
            grad.addColorStop(1, `rgba(${pal.rgb}, 0)`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(ix, iy, 7, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Drifting particles along active segments
        for (const p of particles) {
          p.t = (p.t + p.speed * dt) % 1;
          const seg = segs[p.segIndex % segs.length];
          const px = (seg.fromX + (seg.toX - seg.fromX) * p.t) * CELL_SIZE;
          const py = (seg.fromY + (seg.toY - seg.fromY) * p.t) * CELL_SIZE;
          ctx.fillStyle = BEAM_COLORS[seg.color].core;
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Cross-color interference collision markers
      for (const pt of curTrace.interferencePoints) {
        drawInterferenceSpark(
          ctx,
          (pt.col + 0.5) * CELL_SIZE,
          (pt.row + 0.5) * CELL_SIZE,
          now
        );
      }

      // 5. Glass Lenses / Phase-Through Windows
      for (const win of curPuzzle.windows ?? []) {
        drawWindowObstacle(
          ctx,
          win.col * CELL_SIZE,
          win.row * CELL_SIZE,
          CELL_SIZE,
          win
        );
      }

      // 6. Brass Coins
      const litCoinSet = new Set(curTrace.litCoinIds);
      for (const coin of curPuzzle.coins) {
        const cx = (coin.col + 0.5) * CELL_SIZE;
        const cy = (coin.row + 0.5) * CELL_SIZE;
        drawBrassCoin(
          ctx,
          cx,
          cy,
          litCoinSet.has(coin.id),
          coin.color ?? 'any',
          now
        );
      }

      // 7. Combiner Boxes
      for (const comb of curPuzzle.combiners ?? []) {
        drawCombinerBox(
          ctx,
          (comb.col + 0.5) * CELL_SIZE,
          (comb.row + 0.5) * CELL_SIZE,
          comb
        );
      }

      // 8. Emitters
      for (const em of emitters) {
        drawEmitter(
          ctx,
          (em.col + 0.5) * CELL_SIZE,
          (em.row + 0.5) * CELL_SIZE,
          em.dir,
          em.color ?? 'amber'
        );
      }

      // 9. Receiver Lenses
      const litRecSet = new Set(curTrace.litReceiverKeys);
      for (const rec of receivers) {
        const recKey = rec.id ?? `${rec.row},${rec.col}`;
        drawReceiver(
          ctx,
          (rec.col + 0.5) * CELL_SIZE,
          (rec.row + 0.5) * CELL_SIZE,
          rec.color ?? 'any',
          litRecSet.has(recKey),
          curTrace.solved,
          now
        );
      }

      // 10. Fixed Brass Mirrors
      for (const fm of curPuzzle.fixedMirrors) {
        drawMirrorPiece(
          ctx,
          (fm.col + 0.5) * CELL_SIZE,
          (fm.row + 0.5) * CELL_SIZE,
          mirrorAngleRad(fm.orientation),
          true
        );
      }

      // 11. Player-Placed Pieces
      for (const piece of curPlaced) {
        const cx = (piece.col + 0.5) * CELL_SIZE;
        const cy = (piece.row + 0.5) * CELL_SIZE;
        const targetAngle = pieceAngleRad(piece.type, piece.orientation);

        let renderAngle = targetAngle;
        const anim = rotAnimRef.current.get(piece.id);
        if (anim) {
          const elapsed = (now - anim.startMs) / 135;
          if (elapsed >= 1) {
            rotAnimRef.current.delete(piece.id);
          } else {
            const ease = 1 - Math.pow(1 - elapsed, 3);
            renderAngle = shortestAngleLerp(anim.fromAngle, anim.toAngle, ease);
          }
        }

        if (
          curHover &&
          curHover.row === piece.row &&
          curHover.col === piece.col
        ) {
          ctx.save();
          ctx.strokeStyle = 'rgba(229, 169, 59, 0.45)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(cx, cy, 17, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        if (piece.type === 'mirror') {
          drawMirrorPiece(ctx, cx, cy, renderAngle, false);
        } else if (piece.type === 'splitter') {
          drawSplitterPiece(ctx, cx, cy, renderAngle);
        } else if (piece.type === 'dichroic') {
          drawDichroicPiece(ctx, cx, cy, renderAngle);
        } else if (piece.type === 'grating') {
          drawGratingPiece(ctx, cx, cy, renderAngle);
        } else {
          drawRetroPiece(ctx, cx, cy);
        }
      }

      ctx.strokeStyle = '#B58938';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(0.75, 0.75, BOARD_PX - 1.5, BOARD_PX - 1.5);

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="prism-canvas"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => setHoverCell(null)}
      onContextMenu={handleContextMenu}
      aria-label="The Daily Prism 8 by 8 Observatory Grid"
    />
  );
};

function drawInterferenceSpark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  now: number
): void {
  ctx.save();
  const pulse = 0.8 + 0.25 * Math.sin(now * 0.015);
  const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, 14 * pulse);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.45, 'rgba(255, 92, 141, 0.55)');
  grad.addColorStop(1, 'rgba(192, 107, 255, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 14 * pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#FFE4EC';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 6, cy - 6);
  ctx.lineTo(cx + 6, cy + 6);
  ctx.moveTo(cx + 6, cy - 6);
  ctx.lineTo(cx - 6, cy + 6);
  ctx.stroke();
  ctx.restore();
}

function drawObsidianPillar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  const pad = 4;
  const w = size - pad * 2;
  ctx.save();

  ctx.fillStyle = '#0D0F14';
  ctx.fillRect(x + pad, y + pad, w, w);

  ctx.beginPath();
  ctx.moveTo(x + pad, y + pad);
  ctx.lineTo(x + size - pad, y + pad);
  ctx.lineTo(x + size - pad - 5, y + pad + 5);
  ctx.lineTo(x + pad + 5, y + pad + 5);
  ctx.closePath();
  ctx.fillStyle = '#242834';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x + pad, y + pad);
  ctx.lineTo(x + pad + 5, y + pad + 5);
  ctx.lineTo(x + pad + 5, y + size - pad - 5);
  ctx.lineTo(x + pad, y + size - pad);
  ctx.closePath();
  ctx.fillStyle = '#1B1F29';
  ctx.fill();

  ctx.strokeStyle = '#383D4C';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(x + pad + 0.5, y + pad + 0.5, w - 1, w - 1);

  ctx.strokeStyle = 'rgba(181, 137, 56, 0.2)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + pad + 6, y + pad + 6, w - 12, w - 12);

  ctx.restore();
}

function drawWindowObstacle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  win: WindowDef
): void {
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.save();

  if (win.kind === 'polarizer-h' || win.kind === 'polarizer-v') {
    const pad = 6;
    ctx.fillStyle = 'rgba(148, 197, 224, 0.1)';
    ctx.strokeStyle = '#B58938';
    ctx.lineWidth = 1.4;
    ctx.fillRect(x + pad, y + pad, size - pad * 2, size - pad * 2);
    ctx.strokeRect(x + pad, y + pad, size - pad * 2, size - pad * 2);

    // Directional brass slit bars
    ctx.strokeStyle = '#E5A93B';
    ctx.lineWidth = 2;
    if (win.kind === 'polarizer-h') {
      for (const dy of [-6, 6]) {
        ctx.beginPath();
        ctx.moveTo(x + pad + 3, cy + dy);
        ctx.lineTo(x + size - pad - 3, cy + dy);
        ctx.stroke();
      }
    } else {
      for (const dx of [-6, 6]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx, y + pad + 3);
        ctx.lineTo(cx + dx, y + size - pad - 3);
        ctx.stroke();
      }
    }
  } else if (win.kind === 'filter-red' || win.kind === 'filter-blue') {
    const col = win.kind === 'filter-red' ? '#FF4D5A' : '#38BDF8';
    const fill =
      win.kind === 'filter-red'
        ? 'rgba(255, 77, 90, 0.22)'
        : 'rgba(56, 189, 248, 0.22)';
    ctx.beginPath();
    ctx.moveTo(cx, y + 6);
    ctx.lineTo(x + size - 6, cy);
    ctx.lineTo(cx, y + size - 6);
    ctx.lineTo(x + 6, cy);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (win.kind === 'bridge') {
    // Crystal Crossing Lens: allows two different colors to cross safely
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.1)';
    ctx.fill();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(229, 169, 59, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCombinerBox(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  comb: CombinerDef
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dirToAngleRad(comb.dir));

  // Output brass funnel nozzle
  ctx.fillStyle = '#B58938';
  ctx.strokeStyle = '#E5A93B';
  ctx.lineWidth = 1;
  ctx.fillRect(8, -4.5, 9, 9);
  ctx.strokeRect(8, -4.5, 9, 9);

  // Octagonal / square prism mixer housing
  ctx.fillStyle = '#241F31';
  ctx.strokeStyle = '#C06BFF';
  ctx.lineWidth = 1.8;
  ctx.fillRect(-12, -12, 24, 24);
  ctx.strokeRect(-12, -12, 24, 24);

  // Split-color jewel inside (Red + Blue -> Purple emblem)
  ctx.beginPath();
  ctx.arc(-3.5, 0, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = '#FF4D5A';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(3.5, 0, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = '#38BDF8';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#C06BFF';
  ctx.fill();

  ctx.restore();
}

function drawBrassCoin(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  lit: boolean,
  targetColor: TargetColor,
  now: number
): void {
  ctx.save();
  const accent = TARGET_HEX[targetColor];

  if (lit) {
    const pulse = 1 + 0.12 * Math.sin(now * 0.008);
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 18 * pulse);
    glow.addColorStop(0, 'rgba(255, 245, 215, 0.72)');
    glow.addColorStop(0.55, `${accent}66`);
    glow.addColorStop(1, `${accent}00`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 18 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
  ctx.fillStyle = lit ? accent : '#2A2521';
  ctx.fill();
  ctx.lineWidth = lit ? 2 : 1.6;
  ctx.strokeStyle = lit ? '#FFF3D1' : accent;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
  ctx.strokeStyle = lit ? '#FFF3D1' : 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = lit ? '#FFFFFF' : accent;
  ctx.fill();

  ctx.restore();
}

function drawEmitter(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: Direction,
  color: LightColor
): void {
  const pal = BEAM_COLORS[color];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dirToAngleRad(dir));

  ctx.fillStyle = '#B58938';
  ctx.strokeStyle = '#E5A93B';
  ctx.lineWidth = 1;
  ctx.fillRect(6, -5, 11, 10);
  ctx.strokeRect(6, -5, 11, 10);

  ctx.fillStyle = pal.core;
  ctx.fillRect(15, -3, 3, 6);

  const grad = ctx.createRadialGradient(-2, -2, 2, 0, 0, 13);
  grad.addColorStop(0, '#E7BF69');
  grad.addColorStop(0.6, '#9B7129');
  grad.addColorStop(1, '#4C3612');
  ctx.beginPath();
  ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E5A93B';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fillStyle = pal.mid;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = pal.core;
  ctx.fill();

  ctx.restore();
}

function drawReceiver(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  targetColor: TargetColor,
  hit: boolean,
  solved: boolean,
  now: number
): void {
  ctx.save();
  const accent = TARGET_HEX[targetColor];

  if (hit) {
    const pulse = solved ? 1 + 0.14 * Math.sin(now * 0.007) : 1;
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 21 * pulse);
    glow.addColorStop(0, 'rgba(255, 250, 235, 0.9)');
    glow.addColorStop(0.5, `${accent}77`);
    glow.addColorStop(1, `${accent}00`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 21 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 14, 0, Math.PI * 2);
  ctx.fillStyle = '#222630';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = hit ? '#FFF3D1' : accent;
  ctx.stroke();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11);
    ctx.lineTo(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16);
    ctx.stroke();
  }

  const lensGrad = ctx.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, 9);
  if (hit) {
    lensGrad.addColorStop(0, '#FFFFFF');
    lensGrad.addColorStop(0.55, accent);
    lensGrad.addColorStop(1, '#1D2027');
  } else {
    lensGrad.addColorStop(0, `${accent}55`);
    lensGrad.addColorStop(1, '#181C24');
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = lensGrad;
  ctx.fill();

  ctx.restore();
}

function drawMirrorPiece(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleRad: number,
  fixed: boolean
): void {
  ctx.save();
  ctx.translate(cx, cy);

  if (fixed) {
    ctx.fillStyle = '#6D7280';
    const d = 14.5;
    for (const [bx, by] of [
      [-d, -d],
      [d, -d],
      [-d, d],
      [d, d],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.rotate(angleRad);

  ctx.fillStyle = fixed ? '#5C4A28' : '#7D5C24';
  ctx.fillRect(-16, -3.5, 32, 7);
  ctx.strokeStyle = fixed ? '#9C7B3B' : '#D99B38';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(-16, -3.5, 32, 7);

  ctx.fillStyle = fixed ? '#D8DCE6' : '#FFF3D1';
  ctx.fillRect(-14, -1.3, 28, 2.6);

  ctx.fillStyle = '#B58938';
  ctx.fillRect(-17, -4.5, 3.5, 9);
  ctx.fillRect(13.5, -4.5, 3.5, 9);

  ctx.restore();
}

function drawSplitterPiece(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleRad: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 14, -Math.PI / 2, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(229, 169, 59, 0.12)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, 14, -Math.PI / 2, 0);
  ctx.strokeStyle = 'rgba(229, 169, 59, 0.78)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#FFE08A';
  ctx.beginPath();
  ctx.arc(0, -14.5, 2.1, 0, Math.PI * 2);
  ctx.arc(14.5, 0, 2.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-14, 14);
  ctx.lineTo(14, -14);
  ctx.strokeStyle = '#8CD8F8';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-13, 13);
  ctx.lineTo(13, -13);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.fillStyle = '#B58938';
  ctx.beginPath();
  ctx.arc(-14, 14, 2.8, 0, Math.PI * 2);
  ctx.arc(14, -14, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawDichroicPiece(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleRad: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  // Subtle ruby-red transmission & sapphire-blue reflection aura
  ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.fillRect(-16, -4.5, 32, 9);

  // Sapphire dichroic diagonal coating (reflects Blue, passes Red)
  ctx.beginPath();
  ctx.moveTo(-15, 0);
  ctx.lineTo(15, 0);
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 3.8;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(14, 0);
  ctx.strokeStyle = '#E0F7FF';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Ruby-colored end caps signaling Red pass-through
  ctx.fillStyle = '#FF4D5A';
  ctx.strokeStyle = '#B58938';
  ctx.lineWidth = 1;
  ctx.fillRect(-17.5, -4, 4, 8);
  ctx.strokeRect(-17.5, -4, 4, 8);
  ctx.fillRect(13.5, -4, 4, 8);
  ctx.strokeRect(13.5, -4, 4, 8);

  ctx.restore();
}

function drawGratingPiece(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleRad: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  // Brass top/bottom mounts for vertical diffraction slit bars ('|' at 0 deg)
  ctx.fillStyle = '#262A33';
  ctx.strokeStyle = '#B58938';
  ctx.lineWidth = 1.2;
  ctx.fillRect(-7, -15, 14, 30);
  ctx.strokeRect(-7, -15, 14, 30);

  // Three fine parallel diffraction slit rulings
  ctx.strokeStyle = '#FFF3D1';
  ctx.lineWidth = 1.3;
  for (const dx of [-3.5, 0, 3.5]) {
    ctx.beginPath();
    ctx.moveTo(dx, -11);
    ctx.lineTo(dx, 11);
    ctx.stroke();
  }

  // Brass caps
  ctx.fillStyle = '#B58938';
  ctx.fillRect(-8.5, -16, 17, 3.5);
  ctx.fillRect(-8.5, 12.5, 17, 3.5);

  ctx.restore();
}

function drawRetroPiece(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Hexagonal brass corner-cube reflector housing
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    const px = Math.cos(a) * 14;
    const py = Math.sin(a) * 14;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#232834';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#E5A93B';
  ctx.stroke();

  // Internal 120-degree corner-cube mirror facets
  ctx.strokeStyle = '#CBE4F9';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3 - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 12, Math.sin(a) * 12);
    ctx.stroke();
  }

  // Center apex jewel
  ctx.beginPath();
  ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF3D1';
  ctx.fill();

  ctx.restore();
}
