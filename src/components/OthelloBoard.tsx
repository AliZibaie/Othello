"use client";

import { useMemo } from "react";
import { getValidMoves, type Board, type Coord, type PlayerColor } from "@/lib/othello";

interface OthelloBoardProps {
  board: Board;
  myColor: PlayerColor;
  currentTurn: PlayerColor;
  isPlaying: boolean;
  isSubmitting: boolean;
  lastMove: Coord | null;
  lastFlipped: Coord[];
  moveCount: number;
  onMove: (row: number, col: number) => void;
}

const COL_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"];

export function OthelloBoard({
  board,
  myColor,
  currentTurn,
  isPlaying,
  isSubmitting,
  lastMove,
  lastFlipped,
  moveCount,
  onMove,
}: OthelloBoardProps) {
  const isMyTurn = isPlaying && currentTurn === myColor;

  const validMoveSet = useMemo(() => {
    if (!isMyTurn) return new Set<string>();
    const moves = getValidMoves(board, myColor);
    return new Set(moves.map((m) => `${m.row},${m.col}`));
  }, [board, isMyTurn, myColor]);

  const flippedSet = useMemo(
    () => new Set(lastFlipped.map((c) => `${c.row},${c.col}`)),
    [lastFlipped]
  );

  return (
    <div dir="ltr" className="w-full max-w-[540px] mx-auto select-none">
      {/* Outer Wooden/Dark Frame */}
      <div className="rounded-2xl p-2.5 sm:p-4 bg-gradient-to-br from-[#1b2e26] via-[#10221b] to-[#0a1712] border border-emerald-500/20 shadow-2xl">
        {/* Column coordinates */}
        <div className="grid grid-cols-8 pl-5 sm:pl-6 mb-1 text-[11px] font-mono text-emerald-300/60 text-center">
          {COL_LABELS.map((label) => (
            <div key={label}>{label}</div>
          ))}
        </div>

        <div className="flex items-stretch">
          {/* Row coordinates */}
          <div className="grid grid-rows-8 w-5 sm:w-6 pr-1 text-[11px] font-mono text-emerald-300/60 items-center text-center">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>

          {/* 8x8 Felt Grid */}
          <div className="board-felt flex-1 aspect-square rounded-xl p-1.5 sm:p-2 grid grid-cols-8 grid-rows-8 gap-1 sm:gap-1.5 border border-emerald-950/90">
            {board.map((rowArr, r) =>
              rowArr.map((cell, c) => {
                const key = `${r},${c}`;
                const isValid = validMoveSet.has(key);
                const isLastMove =
                  lastMove !== null && lastMove.row === r && lastMove.col === c;
                const wasFlipped = flippedSet.has(key);

                return (
                  <button
                    key={key}
                    type="button"
                    disabled={!isValid || isSubmitting}
                    onClick={() => isValid && onMove(r, c)}
                    aria-label={`خانه ${COL_LABELS[c]}${r + 1}`}
                    className={[
                      "relative flex items-center justify-center rounded-md sm:rounded-lg transition-all duration-150",
                      "bg-emerald-900/35 border border-emerald-950/60",
                      isValid && !isSubmitting
                        ? "cursor-pointer hover:bg-emerald-400/20 hover:border-emerald-300/50 active:scale-95 group"
                        : "cursor-default",
                      isLastMove
                        ? "ring-2 ring-amber-400/80 ring-inset bg-amber-400/10"
                        : "",
                    ].join(" ")}
                  >
                    {/* Disc */}
                    {cell !== 0 && (
                      <div
                        key={`${key}-${cell}-${moveCount}`}
                        className={[
                          "w-[82%] h-[82%] rounded-full relative",
                          cell === 1 ? "disc-black" : "disc-white",
                          isLastMove
                            ? "animate-disc-pop"
                            : wasFlipped
                              ? "animate-disc-flip"
                              : "",
                        ].join(" ")}
                      >
                        {isLastMove && (
                          <span
                            className={[
                              "absolute inset-0 m-auto w-2 h-2 rounded-full",
                              cell === 1 ? "bg-amber-400" : "bg-amber-500",
                            ].join(" ")}
                          />
                        )}
                      </div>
                    )}

                    {/* Valid move hint */}
                    {cell === 0 && isValid && (
                      <span
                        className={[
                          "w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full transition-transform duration-150 group-hover:scale-125",
                          myColor === "black"
                            ? "bg-slate-950/60 ring-2 ring-emerald-200/55"
                            : "bg-white/70 ring-2 ring-emerald-200/70",
                        ].join(" ")}
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
