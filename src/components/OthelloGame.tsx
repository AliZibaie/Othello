"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  LogOut,
  PlusCircle,
  RotateCcw,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import { OthelloBoard } from "./OthelloBoard";
import type { PlayerColor } from "@/lib/othello";
import type { PublicRoomState } from "@/lib/types";

interface SessionData {
  code: string;
  color: PlayerColor;
  playerToken: string;
}

const SESSION_KEY = "othello_active_session_v1";

export function OthelloGame() {
  const [session, setSession] = useState<SessionData | null>(null);
  const [room, setRoom] = useState<PublicRoomState | null>(null);

  // Lobby form state
  const [playerName, setPlayerName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [loadingAction, setLoadingAction] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Game UI state
  const [isSubmittingMove, setIsSubmittingMove] = useState(false);
  const [isRequestingRematch, setIsRequestingRematch] = useState(false);
  const [copiedType, setCopiedType] = useState<"code" | "link" | null>(null);

  const versionRef = useRef<number>(0);

  // Restore session from sessionStorage or read ?room= from URL on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get("room");

    const savedRaw = sessionStorage.getItem(SESSION_KEY);
    if (savedRaw) {
      try {
        const saved = JSON.parse(savedRaw) as SessionData;
        if (saved.code && saved.playerToken && (!urlRoom || urlRoom.toUpperCase() === saved.code)) {
          // Verify room still exists
          void (async () => {
            try {
              const res = await fetch(`/api/room?code=${saved.code}`, {
                headers: { "x-player-token": saved.playerToken },
                cache: "no-store",
              });
              if (res.ok) {
                const data = (await res.json()) as {
                  room?: PublicRoomState;
                  myColor?: PlayerColor | null;
                };
                if (data.room && data.myColor) {
                  const restored: SessionData = {
                    ...saved,
                    color: data.myColor,
                  };
                  setSession(restored);
                  setRoom(data.room);
                  versionRef.current = data.room.version;
                  sessionStorage.setItem(SESSION_KEY, JSON.stringify(restored));
                  return;
                }
              }
              sessionStorage.removeItem(SESSION_KEY);
            } catch {
              // Ignore network error on initial restore
            }
          })();
          return;
        }
      } catch {
        sessionStorage.removeItem(SESSION_KEY);
      }
    }

    if (urlRoom) {
      setJoinCode(urlRoom.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6));
    }
  }, []);

  // Poll room state efficiently using ?since=<version>
  useEffect(() => {
    if (!session) return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      if (cancelled) return;
      if (document.visibilityState === "hidden") {
        timerId = setTimeout(poll, 2000);
        return;
      }

      try {
        const res = await fetch(
          `/api/room?code=${session.code}&since=${versionRef.current}`,
          {
            headers: { "x-player-token": session.playerToken },
            cache: "no-store",
          }
        );

        if (cancelled) return;

        if (res.status === 404) {
          setError("این اتاق منقضی یا بسته شده است.");
          sessionStorage.removeItem(SESSION_KEY);
          setSession(null);
          setRoom(null);
          return;
        }

        if (res.ok) {
          const data = (await res.json()) as {
            unchanged: boolean;
            room?: PublicRoomState;
            myColor?: PlayerColor | null;
          };

          if (!data.unchanged && data.room) {
            setRoom(data.room);
            versionRef.current = data.room.version;
          }

          if (data.myColor && data.myColor !== session.color) {
            const updatedSession: SessionData = {
              ...session,
              color: data.myColor,
            };
            setSession(updatedSession);
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(updatedSession));
          }
        }
      } catch {
        // Silent retry on transient network hiccup
      }

      if (!cancelled) {
        const delay =
          room?.status === "playing" && room.turn === session.color ? 1400 : 900;
        timerId = setTimeout(poll, delay);
      }
    };

    timerId = setTimeout(poll, 800);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [session, room?.status, room?.turn]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoadingAction("create");
    try {
      const res = await fetch("/api/room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", name: playerName }),
      });
      const data = (await res.json()) as {
        code?: string;
        color?: PlayerColor;
        playerToken?: string;
        room?: PublicRoomState;
        error?: string;
      };

      if (!res.ok || !data.code || !data.color || !data.playerToken || !data.room) {
        setError(data.error ?? "ساخت اتاق با خطا مواجه شد.");
        return;
      }

      const nextSession: SessionData = {
        code: data.code,
        color: data.color,
        playerToken: data.playerToken,
      };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      setSession(nextSession);
      setRoom(data.room);
      versionRef.current = data.room.version;
      window.history.replaceState(null, "", `/?room=${data.code}`);
    } catch {
      setError("خطا در ارتباط با سرور. لطفاً دوباره تلاش کنید.");
    } finally {
      setLoadingAction(null);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (cleaned.length !== 6) {
      setError("لطفاً رمز ۶ کاراکتری اتاق را کامل وارد کنید.");
      return;
    }

    setError(null);
    setLoadingAction("join");
    try {
      const res = await fetch("/api/room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join", code: cleaned, name: playerName }),
      });
      const data = (await res.json()) as {
        code?: string;
        color?: PlayerColor;
        playerToken?: string;
        room?: PublicRoomState;
        error?: string;
      };

      if (!res.ok || !data.code || !data.color || !data.playerToken || !data.room) {
        setError(data.error ?? "ورود به اتاق با خطا مواجه شد.");
        return;
      }

      const nextSession: SessionData = {
        code: data.code,
        color: data.color,
        playerToken: data.playerToken,
      };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      setSession(nextSession);
      setRoom(data.room);
      versionRef.current = data.room.version;
      window.history.replaceState(null, "", `/?room=${data.code}`);
    } catch {
      setError("خطا در ارتباط با سرور. لطفاً دوباره تلاش کنید.");
    } finally {
      setLoadingAction(null);
    }
  };

  const handleMove = useCallback(
    async (row: number, col: number) => {
      if (!session || isSubmittingMove) return;
      setError(null);
      setIsSubmittingMove(true);
      try {
        const res = await fetch("/api/room", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "move",
            code: session.code,
            row,
            col,
            playerToken: session.playerToken,
          }),
        });
        const data = (await res.json()) as {
          room?: PublicRoomState;
          error?: string;
        };

        if (!res.ok || !data.room) {
          setError(data.error ?? "حرکت ثبت نشد.");
          return;
        }

        setRoom(data.room);
        versionRef.current = data.room.version;
      } catch {
        setError("خطا در ارسال حرکت به سرور.");
      } finally {
        setIsSubmittingMove(false);
      }
    },
    [session, isSubmittingMove]
  );

  const handleRematch = async () => {
    if (!session || isRequestingRematch) return;
    setError(null);
    setIsRequestingRematch(true);
    try {
      const res = await fetch("/api/room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rematch",
          code: session.code,
          playerToken: session.playerToken,
        }),
      });
      const data = (await res.json()) as {
        room?: PublicRoomState;
        color?: PlayerColor;
        error?: string;
      };
      if (!res.ok || !data.room) {
        setError(data.error ?? "درخواست بازی مجدد ثبت نشد.");
        return;
      }
      setRoom(data.room);
      versionRef.current = data.room.version;
      if (data.color && data.color !== session.color) {
        const updatedSession: SessionData = { ...session, color: data.color };
        setSession(updatedSession);
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(updatedSession));
      }
    } catch {
      setError("خطا در ارتباط با سرور.");
    } finally {
      setIsRequestingRematch(false);
    }
  };

  const handleLeaveRoom = () => {
    sessionStorage.removeItem(SESSION_KEY);
    setSession(null);
    setRoom(null);
    setError(null);
    versionRef.current = 0;
    window.history.replaceState(null, "", "/");
  };

  const handleCopy = async (type: "code" | "link") => {
    if (!session) return;
    const text =
      type === "code"
        ? session.code
        : `${window.location.origin}/?room=${session.code}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // Fallback ignored
    }
  };

  // ==================== LOBBY VIEW ====================
  if (!session || !room) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl">
          {/* Header */}
          <div className="text-center mb-10">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-xs font-medium mb-4">
              <Sparkles className="w-3.5 h-3.5" />
              بازی دو نفره آنلاین با رمز اختصاصی
            </div>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white mb-3">
              اتلو <span className="text-emerald-400">آنلاین</span>
            </h1>
            <p className="text-slate-400 text-sm sm:text-base max-w-lg mx-auto">
              یک رمز اتاق بساز و برای دوستت بفرست تا هم‌زمان روی تخته ۸×۸ با هم بازی کنید.
            </p>
          </div>

          {/* Shared nickname input */}
          <div className="max-w-md mx-auto mb-6">
            <label
              htmlFor="player-name"
              className="block text-xs font-medium text-slate-300 mb-2"
            >
              نام شما (اختیاری)
            </label>
            <input
              id="player-name"
              type="text"
              maxLength={24}
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="مثلاً: علی یا سارا"
              className="w-full rounded-xl bg-slate-900/75 border border-emerald-500/20 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-400/50 focus:border-emerald-400/50 transition"
            />
          </div>

          {error && (
            <div className="max-w-md mx-auto mb-6 rounded-xl bg-rose-500/15 border border-rose-500/35 px-4 py-3 text-sm text-rose-200 text-center">
              {error}
            </div>
          )}

          {/* Two Action Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-3xl mx-auto">
            {/* Create Room Card */}
            <form
              onSubmit={handleCreateRoom}
              className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-emerald-500/20 p-6 flex flex-col justify-between shadow-xl hover:border-emerald-400/40 transition"
            >
              <div>
                <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 mb-4">
                  <PlusCircle className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-bold text-white mb-2">ساخت اتاق جدید</h2>
                <p className="text-sm text-slate-400 leading-relaxed mb-6">
                  یک رمز ۶ کاراکتری یکتا ساخته می‌شود. شما با مهره{" "}
                  <span className="text-white font-semibold">سیاه</span> شروع می‌کنید و
                  حریف با وارد کردن رمز وارد بازی می‌شود.
                </p>
              </div>
              <button
                type="submit"
                disabled={loadingAction !== null}
                className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold py-3.5 px-5 transition cursor-pointer shadow-lg shadow-emerald-900/40"
              >
                {loadingAction === "create" ? "در حال ساخت اتاق..." : "ساخت رمز و شروع"}
              </button>
            </form>

            {/* Join Room Card */}
            <form
              onSubmit={handleJoinRoom}
              className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-emerald-500/20 p-6 flex flex-col justify-between shadow-xl hover:border-emerald-400/40 transition"
            >
              <div>
                <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 mb-4">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-bold text-white mb-2">ورود به اتاق با رمز</h2>
                <p className="text-sm text-slate-400 leading-relaxed mb-4">
                  رمز ۶ کاراکتری که دوستت فرستاده رو وارد کن تا با مهره{" "}
                  <span className="text-white font-semibold">سفید</span> وارد بازی بشی.
                </p>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6)
                    )
                  }
                  placeholder="مثلاً: K7M4P9"
                  className="w-full rounded-xl bg-slate-950/80 border border-slate-700/80 px-4 py-3 text-center font-mono text-xl tracking-[0.35em] text-amber-300 placeholder:text-slate-600 placeholder:tracking-normal placeholder:text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/50 mb-4"
                />
              </div>
              <button
                type="submit"
                disabled={loadingAction !== null || joinCode.length !== 6}
                className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 font-bold py-3.5 px-5 transition cursor-pointer shadow-lg shadow-amber-950/40"
              >
                {loadingAction === "join" ? "در حال ورود..." : "ورود به بازی"}
              </button>
            </form>
          </div>
        </div>
      </main>
    );
  }

  // ==================== GAME VIEW ====================
  const isMyTurn = room.status === "playing" && room.turn === session.color;
  const myRematchVoted = room.rematchVotes[session.color];

  return (
    <main className="min-h-screen px-4 py-6 sm:py-8">
      <div className="max-w-5xl mx-auto">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 mb-6 rounded-2xl bg-slate-900/70 backdrop-blur-md border border-emerald-500/20 px-4 py-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg sm:text-xl font-extrabold text-white">
              اتلو <span className="text-emerald-400">آنلاین</span>
            </h1>
            <div className="h-5 w-px bg-slate-700/80 hidden sm:block" />
            <div className="flex items-center gap-2 bg-slate-950/80 border border-emerald-500/25 rounded-xl px-3 py-1.5">
              <span className="text-xs text-slate-400">رمز اتاق:</span>
              <span
                dir="ltr"
                className="font-mono font-bold text-base tracking-[0.2em] text-emerald-300"
              >
                {room.code}
              </span>
              <button
                type="button"
                onClick={() => handleCopy("code")}
                title="کپی رمز اتاق"
                className="text-slate-400 hover:text-white transition cursor-pointer p-0.5"
              >
                {copiedType === "code" ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy("link")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-200 text-xs sm:text-sm font-medium px-3 py-2 transition cursor-pointer"
            >
              {copiedType === "link" ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400" />
                  لینک کپی شد
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4" />
                  کپی لینک دعوت
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleLeaveRoom}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800/80 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-200 text-xs sm:text-sm font-medium px-3 py-2 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              خروج
            </button>
          </div>
        </header>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Board Column */}
          <div className="lg:col-span-7 xl:col-span-8">
            <OthelloBoard
              board={room.board}
              myColor={session.color}
              currentTurn={room.turn}
              isPlaying={room.status === "playing"}
              isSubmitting={isSubmittingMove}
              lastMove={room.lastMove}
              lastFlipped={room.lastFlipped}
              moveCount={room.moveCount}
              onMove={handleMove}
            />
          </div>

          {/* Sidebar Column */}
          <aside className="lg:col-span-5 xl:col-span-4 space-y-4">
            {/* Waiting for Opponent Banner */}
            {room.status === "waiting" && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-5 text-center">
                <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-amber-400/20 text-amber-300 mb-3">
                  <Users className="w-5 h-5 animate-pulse" />
                </div>
                <h2 className="text-base font-bold text-amber-200 mb-1.5">
                  منتظر ورود حریف...
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed mb-4">
                  رمز زیر یا لینک دعوت را برای بازیکن دوم بفرستید تا بازی شروع شود:
                </p>
                <div
                  dir="ltr"
                  className="font-mono text-2xl font-extrabold tracking-[0.35em] text-white bg-slate-950/75 border border-amber-400/30 rounded-xl py-2.5 mb-3"
                >
                  {room.code}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy("link")}
                  className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm py-2.5 transition cursor-pointer"
                >
                  {copiedType === "link" ? "لینک دعوت کپی شد!" : "کپی لینک مستقیم دعوت"}
                </button>
              </div>
            )}

            {/* Turn Status Banner */}
            {room.status === "playing" && (
              <div
                className={[
                  "rounded-2xl border p-4 transition-all",
                  isMyTurn
                    ? "bg-emerald-500/15 border-emerald-400/45 shadow-lg shadow-emerald-950/40"
                    : "bg-slate-900/70 border-slate-700/70",
                ].join(" ")}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">وضعیت نوبت</span>
                  <span
                    className={[
                      "text-xs font-bold px-2.5 py-0.5 rounded-full",
                      isMyTurn
                        ? "bg-emerald-400 text-slate-950"
                        : "bg-slate-800 text-slate-300",
                    ].join(" ")}
                  >
                    {isMyTurn ? "نوبت شماست!" : "نوبت حریف"}
                  </span>
                </div>
                <p className="text-sm font-semibold text-white mt-2">
                  {isMyTurn
                    ? "یکی از خانه‌های نقطه‌دار روی صفحه را انتخاب کنید."
                    : `منتظر حرکت ${
                        room.turn === "black"
                          ? room.players.black.name
                          : room.players.white?.name ?? "حریف"
                      }...`}
                </p>
              </div>
            )}

            {/* Game Over Banner */}
            {room.status === "finished" && (
              <div className="rounded-2xl bg-gradient-to-br from-emerald-500/20 to-amber-500/15 border border-emerald-400/40 p-5 text-center">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-400/20 text-amber-300 mb-3">
                  <Trophy className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-extrabold text-white mb-1">
                  {room.winner === "draw"
                    ? "بازی مساوی شد!"
                    : room.winner === session.color
                      ? "شما برنده شدید!"
                      : "حریف برنده شد!"}
                </h2>
                <p className="text-sm text-slate-300 mb-4">
                  نتیجه نهایی: سیاه {room.scores.black} — سفید {room.scores.white}
                </p>
                <button
                  type="button"
                  disabled={myRematchVoted || isRequestingRematch}
                  onClick={handleRematch}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-sm py-3 transition cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  {myRematchVoted
                    ? "منتظر تایید حریف برای بازی مجدد..."
                    : "درخواست بازی مجدد"}
                </button>
              </div>
            )}

            {/* Scoreboard */}
            <div className="rounded-2xl bg-slate-900/70 border border-emerald-500/20 p-4 space-y-3">
              <div className="text-xs font-medium text-slate-400 mb-1">امتیاز بازیکنان</div>

              {/* Black Player */}
              <div
                className={[
                  "flex items-center justify-between rounded-xl p-3 border transition",
                  room.status === "playing" && room.turn === "black"
                    ? "bg-emerald-500/10 border-emerald-400/45"
                    : "bg-slate-950/60 border-slate-800",
                ].join(" ")}
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full disc-black shrink-0" />
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-1.5">
                      {room.players.black.name}
                      {session.color === "black" && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          شما
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400">مهره سیاه</div>
                  </div>
                </div>
                <div className="text-2xl font-extrabold font-mono text-white">
                  {room.scores.black}
                </div>
              </div>

              {/* White Player */}
              <div
                className={[
                  "flex items-center justify-between rounded-xl p-3 border transition",
                  room.status === "playing" && room.turn === "white"
                    ? "bg-emerald-500/10 border-emerald-400/45"
                    : "bg-slate-950/60 border-slate-800",
                ].join(" ")}
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full disc-white shrink-0" />
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-1.5">
                      {room.players.white ? room.players.white.name : "در انتظار بازیکن..."}
                      {session.color === "white" && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          شما
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400">مهره سفید</div>
                  </div>
                </div>
                <div className="text-2xl font-extrabold font-mono text-white">
                  {room.scores.white}
                </div>
              </div>
            </div>

            {/* Event / Error Box */}
            {room.lastEvent && (
              <div className="rounded-xl bg-slate-900/75 border border-slate-700/80 px-4 py-3 text-xs sm:text-sm text-slate-200 leading-relaxed">
                {room.lastEvent}
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-4 py-3 text-xs sm:text-sm text-rose-200">
                {error}
              </div>
            )}
          </aside>
        </div>
      </div>
    </main>
  );
}
