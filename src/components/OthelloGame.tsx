"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type Peer from "peerjs";
import type { DataConnection } from "peerjs";
import {
  Bot,
  Check,
  Copy,
  KeyRound,
  LogOut,
  PlusCircle,
  RotateCcw,
  Sparkles,
  Trophy,
  Users,
  Wifi,
} from "lucide-react";
import { OthelloBoard } from "./OthelloBoard";
import {
  applyMove,
  createInitialBoard,
  opponentColor,
  type PlayerColor,
} from "@/lib/othello";
import { chooseBotMove, type BotDifficulty } from "@/lib/othello-ai";
import type { PublicRoomState } from "@/lib/types";

type PeerMessage =
  | { type: "join"; name: string; clientId?: string }
  | { type: "move"; row: number; col: number }
  | { type: "state"; room: PublicRoomState }
  | { type: "error"; message: string };

type SavedActiveSession =
  | {
      mode: "online";
      role: "host";
      password: string;
      name: string;
      room: PublicRoomState;
    }
  | {
      mode: "online";
      role: "guest";
      password: string;
      name: string;
      room: PublicRoomState;
    }
  | {
      mode: "bot";
      difficulty: BotDifficulty;
      humanColor: PlayerColor;
      name: string;
      room: PublicRoomState;
    };

const SESSION_PREFIX = "othello_active_game_v2_";

function passwordToPeerId(password: string): string {
  const normalized = password.trim().toLowerCase();
  const bytes = new TextEncoder().encode(normalized);
  let hex = "";
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, "0");
  }
  return `othello-room-v1-${hex}`;
}

function sanitizeName(name: string, fallback: string): string {
  const cleaned = name.trim().slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

function createInitialRoom(password: string, hostName: string): PublicRoomState {
  const now = Date.now();
  return {
    code: password.trim(),
    version: 1,
    status: "waiting",
    board: createInitialBoard(),
    turn: "black",
    scores: { black: 2, white: 2 },
    winner: null,
    lastMove: null,
    lastFlipped: [],
    lastEvent: null,
    moveCount: 0,
    players: {
      black: { name: hostName, connected: true },
      white: null,
    },
    rematchVotes: {
      black: false,
      white: false,
    },
    createdAt: now,
    updatedAt: now,
  };
}

const DIFFICULTY_LABELS: Record<BotDifficulty, string> = {
  easy: "آسان",
  medium: "متوسط",
  hard: "سخت",
};

export function OthelloGame() {
  const [gameMode, setGameMode] = useState<"online" | "bot">("online");
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("medium");
  const [botHumanColor, setBotHumanColor] = useState<PlayerColor>("black");
  const [isBotThinking, setIsBotThinking] = useState(false);

  const [myColor, setMyColor] = useState<PlayerColor | null>(null);
  const [room, setRoom] = useState<PublicRoomState | null>(null);

  const [playerName, setPlayerName] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [loadingAction, setLoadingAction] = useState<"create" | "join" | null>(
    null
  );
  const [isRestoring, setIsRestoring] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const roomRef = useRef<PublicRoomState | null>(null);
  const clientIdRef = useRef<string>("local");
  const guestClientIdRef = useRef<string | null>(null);

  const cleanupPeer = useCallback(() => {
    if (connRef.current) {
      try {
        connRef.current.close();
      } catch {
        // Ignore close error
      }
      connRef.current = null;
    }
    if (peerRef.current) {
      try {
        peerRef.current.destroy();
      } catch {
        // Ignore destroy error
      }
      peerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const handleUnload = () => {
      cleanupPeer();
    };
    window.addEventListener("beforeunload", handleUnload);
    window.addEventListener("pagehide", handleUnload);
    return () => {
      window.removeEventListener("beforeunload", handleUnload);
      window.removeEventListener("pagehide", handleUnload);
      cleanupPeer();
    };
  }, [cleanupPeer]);

  const getStorageKey = useCallback(() => {
    return `${SESSION_PREFIX}${clientIdRef.current}`;
  }, []);

  const clearSavedSession = useCallback(() => {
    try {
      localStorage.removeItem(getStorageKey());
    } catch {
      // Ignore storage errors
    }
  }, [getStorageKey]);

  const saveSession = useCallback(
    (payload: SavedActiveSession) => {
      if (payload.room.status === "finished") {
        clearSavedSession();
        return;
      }
      try {
        localStorage.setItem(getStorageKey(), JSON.stringify(payload));
      } catch {
        // Ignore storage errors
      }
    },
    [clearSavedSession, getStorageKey]
  );

  const updateRoom = useCallback(
    (next: PublicRoomState, persist?: SavedActiveSession) => {
      roomRef.current = next;
      setRoom(next);
      if (next.status === "finished") {
        clearSavedSession();
        return;
      }
      if (persist) {
        saveSession(persist);
      }
    },
    [clearSavedSession, saveSession]
  );

  const applyHostMove = useCallback(
    (row: number, col: number, color: PlayerColor) => {
      const current = roomRef.current;
      if (!current || current.status !== "playing") return;
      if (current.turn !== color) return;

      const result = applyMove(current.board, row, col, color);
      if (!result) return;

      let lastEvent: string | null = null;
      if (result.gameOver) {
        if (result.winner === "draw") {
          lastEvent = "بازی مساوی شد! این رمز آزاد شد و دوباره قابل استفاده است.";
        } else {
          const winnerName =
            result.winner === "black"
              ? current.players.black.name
              : current.players.white?.name ?? "سفید";
          lastEvent = `بازی تمام شد! ${winnerName} برنده شد. این رمز آزاد شد و دوباره قابل استفاده است.`;
        }
      } else if (result.passed) {
        const passedColorFa = color === "black" ? "سفید" : "سیاه";
        const againColorFa = color === "black" ? "سیاه" : "سفید";
        lastEvent = `مهره ${passedColorFa} حرکت مجازی نداشت؛ نوبت دوباره با ${againColorFa} است!`;
      }

      const nextRoom: PublicRoomState = {
        ...current,
        version: current.version + 1,
        board: result.board,
        turn: result.nextTurn,
        scores: result.scores,
        status: result.gameOver ? "finished" : "playing",
        winner: result.winner,
        lastMove: { row, col },
        lastFlipped: result.flipped,
        lastEvent,
        moveCount: current.moveCount + 1,
        updatedAt: Date.now(),
      };

      updateRoom(nextRoom, {
        mode: "online",
        role: "host",
        password: nextRoom.code,
        name: nextRoom.players.black.name,
        room: nextRoom,
      });

      if (connRef.current && connRef.current.open) {
        connRef.current.send({ type: "state", room: nextRoom } satisfies PeerMessage);
      }

      // Release the password immediately after the game finishes so anyone can reuse it
      if (result.gameOver) {
        clearSavedSession();
        setTimeout(() => {
          cleanupPeer();
        }, 600);
      }
    },
    [cleanupPeer, clearSavedSession, updateRoom]
  );

  const startHostSession = useCallback(
    async (
      password: string,
      hostName: string,
      restoredRoom: PublicRoomState | null,
      maxRetries: number
    ) => {
      setError(null);
      setLoadingAction("create");
      cleanupPeer();

      const peerId = passwordToPeerId(password);

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const result = await new Promise<"opened" | "unavailable" | "failed">(
          async (resolve) => {
            try {
              const { default: PeerClass } = await import("peerjs");
              const peer = new PeerClass(peerId);
              peerRef.current = peer;
              let settled = false;

              const timeout = setTimeout(() => {
                if (!settled) {
                  settled = true;
                  cleanupPeer();
                  resolve("failed");
                }
              }, 10000);

              peer.on("open", () => {
                if (settled) return;
                settled = true;
                clearTimeout(timeout);

                const initialRoom =
                  restoredRoom ?? createInitialRoom(password, hostName);
                updateRoom(initialRoom, {
                  mode: "online",
                  role: "host",
                  password,
                  name: hostName,
                  room: initialRoom,
                });
                setGameMode("online");
                setMyColor("black");
                setLoadingAction(null);
                resolve("opened");
              });

              peer.on("connection", (conn) => {
                const current = roomRef.current;
                if (!current || current.status === "finished") {
                  conn.on("open", () => {
                    conn.send({
                      type: "error",
                      message: "این بازی به پایان رسیده است.",
                    } satisfies PeerMessage);
                    setTimeout(() => conn.close(), 200);
                  });
                  return;
                }

                conn.on("data", (raw) => {
                  const msg = raw as PeerMessage;
                  if (!msg || typeof msg !== "object") return;

                  if (msg.type === "join") {
                    const latest = roomRef.current;
                    if (!latest || latest.status === "finished") return;

                    const isSameGuest =
                      Boolean(msg.clientId) &&
                      guestClientIdRef.current === msg.clientId;
                    const activeOtherConn =
                      connRef.current &&
                      connRef.current !== conn &&
                      connRef.current.open &&
                      !isSameGuest;

                    if (latest.players.white !== null && activeOtherConn) {
                      conn.send({
                        type: "error",
                        message: "ظرفیت این اتاق تکمیل است (۲ بازیکن حضور دارند).",
                      } satisfies PeerMessage);
                      setTimeout(() => conn.close(), 200);
                      return;
                    }

                    if (connRef.current && connRef.current !== conn) {
                      try {
                        connRef.current.close();
                      } catch {
                        // Ignore close error
                      }
                    }

                    connRef.current = conn;
                    if (msg.clientId) {
                      guestClientIdRef.current = msg.clientId;
                    }

                    const guestName = sanitizeName(
                      msg.name,
                      latest.players.white?.name ?? "بازیکن ۲"
                    );
                    const startedRoom: PublicRoomState = {
                      ...latest,
                      version: latest.version + 1,
                      status: "playing",
                      lastEvent: isSameGuest
                        ? `${guestName} دوباره به بازی متصل شد.`
                        : `${guestName} وارد بازی شد! نوبت ${
                            latest.turn === "black" ? "مهره سیاه" : "مهره سفید"
                          } است.`,
                      players: {
                        ...latest.players,
                        white: { name: guestName, connected: true },
                      },
                      updatedAt: Date.now(),
                    };
                    updateRoom(startedRoom, {
                      mode: "online",
                      role: "host",
                      password: startedRoom.code,
                      name: startedRoom.players.black.name,
                      room: startedRoom,
                    });
                    conn.send({
                      type: "state",
                      room: startedRoom,
                    } satisfies PeerMessage);
                  } else if (msg.type === "move" && connRef.current === conn) {
                    applyHostMove(msg.row, msg.col, "white");
                  }
                });

                conn.on("close", () => {
                  if (connRef.current === conn) {
                    connRef.current = null;
                    const latest = roomRef.current;
                    if (latest && latest.status === "playing") {
                      setError("ارتباط حریف قطع شد؛ در انتظار اتصال مجدد...");
                    }
                  }
                });
              });

              peer.on("error", (err) => {
                if (!settled) {
                  settled = true;
                  clearTimeout(timeout);
                  cleanupPeer();
                  resolve(
                    err.type === "unavailable-id" ? "unavailable" : "failed"
                  );
                }
              });
            } catch {
              resolve("failed");
            }
          }
        );

        if (result === "opened") {
          return;
        }

        if (result === "unavailable" && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }

        setLoadingAction(null);
        if (result === "unavailable") {
          clearSavedSession();
          setError(
            "این رمز در حال حاضر در یک بازی فعال استفاده شده است! رمز دیگری انتخاب کنید."
          );
        } else {
          setError("خطا در ساخت اتاق. لطفاً دوباره تلاش کنید.");
        }
        return;
      }
    },
    [applyHostMove, cleanupPeer, clearSavedSession, updateRoom]
  );

  const connectAsGuest = useCallback(
    async (password: string, guestName: string, isAutoRestore: boolean) => {
      setError(null);
      setLoadingAction("join");
      cleanupPeer();

      try {
        const { default: PeerClass } = await import("peerjs");
        const targetPeerId = passwordToPeerId(password);

        const peer = new PeerClass();
        peerRef.current = peer;

        const timeout = setTimeout(() => {
          if (peerRef.current === peer && !roomRef.current) {
            cleanupPeer();
            setLoadingAction(null);
            if (isAutoRestore) {
              clearSavedSession();
            }
            setError("اتاقی با این رمز پیدا نشد یا پاسخ نداد.");
          }
        }, 12000);

        peer.on("open", () => {
          const conn = peer.connect(targetPeerId, { reliable: true });
          connRef.current = conn;

          conn.on("open", () => {
            conn.send({
              type: "join",
              name: guestName,
              clientId: clientIdRef.current,
            } satisfies PeerMessage);
          });

          conn.on("data", (raw) => {
            const msg = raw as PeerMessage;
            if (!msg || typeof msg !== "object") return;

            if (msg.type === "error") {
              clearTimeout(timeout);
              cleanupPeer();
              clearSavedSession();
              setLoadingAction(null);
              setError(msg.message);
            } else if (msg.type === "state") {
              clearTimeout(timeout);
              setError(null);
              updateRoom(msg.room, {
                mode: "online",
                role: "guest",
                password,
                name: guestName,
                room: msg.room,
              });
              setGameMode("online");
              setMyColor("white");
              setLoadingAction(null);

              if (msg.room.status === "finished") {
                clearSavedSession();
                setTimeout(() => {
                  cleanupPeer();
                }, 600);
              }
            }
          });

          conn.on("close", () => {
            const latest = roomRef.current;
            if (latest && latest.status === "playing") {
              setError("ارتباط با میزبان قطع شد.");
            }
          });
        });

        peer.on("error", (err) => {
          clearTimeout(timeout);
          setLoadingAction(null);
          if (err.type === "peer-unavailable") {
            cleanupPeer();
            if (isAutoRestore) {
              clearSavedSession();
            }
            setError("اتاقی با این رمز پیدا نشد یا بازی آن تمام شده است.");
          } else if (!roomRef.current) {
            cleanupPeer();
            setError("خطا در اتصال به اتاق. لطفاً دوباره تلاش کنید.");
          }
        });
      } catch {
        setLoadingAction(null);
        setError("خطا در راه‌اندازی اتصال. لطفاً دوباره تلاش کنید.");
      }
    },
    [cleanupPeer, clearSavedSession, updateRoom]
  );

  // Identify client via IP + User-Agent and automatically redirect to any active game
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/identity", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { clientId?: string };
          if (data.clientId) {
            clientIdRef.current = data.clientId;
          }
        }
      } catch {
        // Fallback to local key
      }

      if (cancelled) return;

      try {
        const raw = localStorage.getItem(`${SESSION_PREFIX}${clientIdRef.current}`);
        if (raw) {
          const saved = JSON.parse(raw) as SavedActiveSession;
          if (saved.room && saved.room.status !== "finished") {
            if (saved.mode === "bot") {
              setPlayerName(saved.name);
              setGameMode("bot");
              setBotDifficulty(saved.difficulty);
              setBotHumanColor(saved.humanColor);
              updateRoom(saved.room, saved);
              setMyColor(saved.humanColor);
              setIsRestoring(false);
              return;
            }
            if (saved.mode === "online" && saved.role === "host") {
              setPlayerName(saved.name);
              setCreatePassword(saved.password);
              setIsRestoring(false);
              void startHostSession(saved.password, saved.name, saved.room, 4);
              return;
            }
            if (saved.mode === "online" && saved.role === "guest") {
              setPlayerName(saved.name);
              setJoinPassword(saved.password);
              setIsRestoring(false);
              void connectAsGuest(saved.password, saved.name, true);
              return;
            }
          } else {
            localStorage.removeItem(`${SESSION_PREFIX}${clientIdRef.current}`);
          }
        }
      } catch {
        // Ignore corrupt saved state
      }

      if (!cancelled) {
        setIsRestoring(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [connectAsGuest, startHostSession, updateRoom]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = createPassword.trim();
    if (trimmed.length < 2 || trimmed.length > 24) {
      setError("رمز اتاق باید بین ۲ تا ۲۴ کاراکتر باشد.");
      return;
    }

    const hostName = sanitizeName(playerName, "بازیکن ۱");
    await startHostSession(trimmed, hostName, null, 0);
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = joinPassword.trim();
    if (trimmed.length < 2 || trimmed.length > 24) {
      setError("لطفاً رمز اتاق را وارد کنید.");
      return;
    }

    const guestName = sanitizeName(playerName, "بازیکن ۲");
    await connectAsGuest(trimmed, guestName, false);
  };

  const applyLocalBotMove = useCallback(
    (row: number, col: number, color: PlayerColor) => {
      const current = roomRef.current;
      if (!current || current.status !== "playing") return;
      if (current.turn !== color) return;

      const result = applyMove(current.board, row, col, color);
      if (!result) return;

      let lastEvent: string | null = null;
      if (result.gameOver) {
        if (result.winner === "draw") {
          lastEvent = "بازی مساوی شد!";
        } else {
          const winnerName =
            result.winner === "black"
              ? current.players.black.name
              : current.players.white?.name ?? "سفید";
          lastEvent = `بازی تمام شد! ${winnerName} برنده شد.`;
        }
      } else if (result.passed) {
        const passedColorFa = color === "black" ? "سفید" : "سیاه";
        const againColorFa = color === "black" ? "سیاه" : "سفید";
        lastEvent = `مهره ${passedColorFa} حرکت مجازی نداشت؛ نوبت دوباره با ${againColorFa} است!`;
      }

      const nextRoom: PublicRoomState = {
        ...current,
        version: current.version + 1,
        board: result.board,
        turn: result.nextTurn,
        scores: result.scores,
        status: result.gameOver ? "finished" : "playing",
        winner: result.winner,
        lastMove: { row, col },
        lastFlipped: result.flipped,
        lastEvent,
        moveCount: current.moveCount + 1,
        updatedAt: Date.now(),
      };

      updateRoom(nextRoom, {
        mode: "bot",
        difficulty: botDifficulty,
        humanColor: botHumanColor,
        name: sanitizeName(playerName, "شما"),
        room: nextRoom,
      });
    },
    [botDifficulty, botHumanColor, playerName, updateRoom]
  );

  // Trigger AI move automatically when it is the bot's turn
  useEffect(() => {
    if (gameMode !== "bot" || !myColor || !room || room.status !== "playing") {
      setIsBotThinking(false);
      return;
    }

    const botColor = opponentColor(myColor);
    if (room.turn !== botColor) {
      setIsBotThinking(false);
      return;
    }

    setIsBotThinking(true);
    const delay = botDifficulty === "hard" ? 550 : 420;
    const timer = setTimeout(() => {
      const move = chooseBotMove(room.board, botColor, botDifficulty);
      setIsBotThinking(false);
      if (move) {
        applyLocalBotMove(move.row, move.col, botColor);
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [gameMode, myColor, room, botDifficulty, applyLocalBotMove]);

  const handleStartBotGame = (
    difficulty: BotDifficulty = botDifficulty,
    humanColor: PlayerColor = botHumanColor
  ) => {
    cleanupPeer();
    clearSavedSession();
    setError(null);
    setGameMode("bot");
    setBotDifficulty(difficulty);
    setBotHumanColor(humanColor);

    const humanName = sanitizeName(playerName, "شما");
    const botName = `ربات (${DIFFICULTY_LABELS[difficulty]})`;
    const now = Date.now();

    const botRoom: PublicRoomState = {
      code: `BOT-${difficulty.toUpperCase()}`,
      version: 1,
      status: "playing",
      board: createInitialBoard(),
      turn: "black",
      scores: { black: 2, white: 2 },
      winner: null,
      lastMove: null,
      lastFlipped: [],
      lastEvent: `بازی با ${botName} شروع شد!`,
      moveCount: 0,
      players: {
        black: {
          name: humanColor === "black" ? humanName : botName,
          connected: true,
        },
        white: {
          name: humanColor === "white" ? humanName : botName,
          connected: true,
        },
      },
      rematchVotes: {
        black: false,
        white: false,
      },
      createdAt: now,
      updatedAt: now,
    };

    updateRoom(botRoom, {
      mode: "bot",
      difficulty,
      humanColor,
      name: humanName,
      room: botRoom,
    });
    setMyColor(humanColor);
  };

  const handleMove = useCallback(
    (row: number, col: number) => {
      if (!myColor || !roomRef.current || roomRef.current.status !== "playing") {
        return;
      }
      if (roomRef.current.turn !== myColor) return;

      if (gameMode === "bot") {
        applyLocalBotMove(row, col, myColor);
        return;
      }

      if (myColor === "black") {
        applyHostMove(row, col, "black");
      } else if (connRef.current && connRef.current.open) {
        connRef.current.send({ type: "move", row, col } satisfies PeerMessage);
      }
    },
    [applyHostMove, applyLocalBotMove, gameMode, myColor]
  );

  const handleLeaveRoom = () => {
    clearSavedSession();
    cleanupPeer();
    roomRef.current = null;
    setRoom(null);
    setMyColor(null);
    setGameMode("online");
    setIsBotThinking(false);
    setError(null);
  };

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  if (isRestoring) {
    return (
      <main className="min-h-screen flex items-center justify-center px-4">
        <div className="rounded-2xl bg-slate-900/70 border border-emerald-500/20 px-6 py-5 text-sm text-emerald-200">
          در حال بررسی نشست بازی فعال...
        </div>
      </main>
    );
  }

  if (!myColor || !room) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl">
          <div className="text-center mb-10">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-xs font-medium mb-4">
              <Sparkles className="w-3.5 h-3.5" />
              بازی دو نفره آنلاین با رمز دلخواه
            </div>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white mb-3">
              اتلو <span className="text-emerald-400">آنلاین</span>
            </h1>
            <p className="text-slate-400 text-sm sm:text-base max-w-lg mx-auto">
              یک رمز دلخواه بساز و به دوستت بگو؛ هر دو با همان رمز وارد اتاق می‌شوید و
              بازی می‌کنید.
            </p>
          </div>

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

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 max-w-5xl mx-auto">
            <form
              onSubmit={handleCreateRoom}
              className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-emerald-500/20 p-6 flex flex-col justify-between shadow-xl hover:border-emerald-400/40 transition"
            >
              <div>
                <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 mb-4">
                  <PlusCircle className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-bold text-white mb-2">ساخت اتاق با رمز</h2>
                <p className="text-sm text-slate-400 leading-relaxed mb-4">
                  یک رمز دلخواه وارد کن. اگر این رمز در بازی فعالی استفاده نشده باشد،
                  اتاق با مهره <span className="text-white font-semibold">سیاه</span>{" "}
                  ساخته می‌شود.
                </p>
                <input
                  type="text"
                  maxLength={24}
                  value={createPassword}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  placeholder="مثلاً: 1234 یا ali99"
                  className="w-full rounded-xl bg-slate-950/80 border border-slate-700/80 px-4 py-3 text-center text-base font-semibold text-emerald-300 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-400/50 mb-4"
                />
              </div>
              <button
                type="submit"
                disabled={loadingAction !== null || createPassword.trim().length < 2}
                className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-bold py-3.5 px-5 transition cursor-pointer shadow-lg shadow-emerald-900/40"
              >
                {loadingAction === "create" ? "در حال ساخت اتاق..." : "ساخت اتاق و شروع"}
              </button>
            </form>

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
                  رمزی که دوستت ساخته رو وارد کن تا با مهره{" "}
                  <span className="text-white font-semibold">سفید</span> وارد بازی بشی.
                </p>
                <input
                  type="text"
                  maxLength={24}
                  value={joinPassword}
                  onChange={(e) => setJoinPassword(e.target.value)}
                  placeholder="رمز اتاق را وارد کنید"
                  className="w-full rounded-xl bg-slate-950/80 border border-slate-700/80 px-4 py-3 text-center text-base font-semibold text-amber-300 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-400/50 mb-4"
                />
              </div>
              <button
                type="submit"
                disabled={loadingAction !== null || joinPassword.trim().length < 2}
                className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 font-bold py-3.5 px-5 transition cursor-pointer shadow-lg shadow-amber-950/40"
              >
                {loadingAction === "join" ? "در حال ورود..." : "ورود به بازی"}
              </button>
            </form>

            <div className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-sky-500/25 p-6 flex flex-col justify-between shadow-xl hover:border-sky-400/45 transition">
              <div>
                <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 mb-4">
                  <Bot className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-bold text-white mb-2">بازی با ربات</h2>
                <p className="text-sm text-slate-400 leading-relaxed mb-4">
                  جدا از روم آنلاین، سطح ربات و رنگ مهره‌ات رو انتخاب کن و مستقیم تمرین
                  کن.
                </p>

                <div className="mb-3">
                  <div className="text-xs text-slate-400 mb-1.5">سطح ربات</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["easy", "medium", "hard"] as BotDifficulty[]).map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setBotDifficulty(level)}
                        className={[
                          "rounded-lg py-2 text-xs font-bold border transition cursor-pointer",
                          botDifficulty === level
                            ? "bg-sky-400 text-slate-950 border-sky-300"
                            : "bg-slate-950/70 text-slate-300 border-slate-700/80 hover:border-sky-400/40",
                        ].join(" ")}
                      >
                        {DIFFICULTY_LABELS[level]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mb-4">
                  <div className="text-xs text-slate-400 mb-1.5">رنگ مهره شما</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBotHumanColor("black")}
                      className={[
                        "rounded-lg py-2 text-xs font-bold border transition cursor-pointer",
                        botHumanColor === "black"
                          ? "bg-slate-100 text-slate-950 border-white"
                          : "bg-slate-950/70 text-slate-300 border-slate-700/80 hover:border-slate-500",
                      ].join(" ")}
                    >
                      سیاه (شروع‌کننده)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBotHumanColor("white")}
                      className={[
                        "rounded-lg py-2 text-xs font-bold border transition cursor-pointer",
                        botHumanColor === "white"
                          ? "bg-slate-100 text-slate-950 border-white"
                          : "bg-slate-950/70 text-slate-300 border-slate-700/80 hover:border-slate-500",
                      ].join(" ")}
                    >
                      سفید
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={loadingAction !== null}
                onClick={() => handleStartBotGame(botDifficulty, botHumanColor)}
                className="w-full rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-45 text-slate-950 font-bold py-3.5 px-5 transition cursor-pointer shadow-lg shadow-sky-950/40"
              >
                شروع بازی با ربات
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const isMyTurn = room.status === "playing" && room.turn === myColor;

  return (
    <main className="min-h-screen px-4 py-6 sm:py-8">
      <div className="max-w-5xl mx-auto">
        <header className="flex flex-wrap items-center justify-between gap-3 mb-6 rounded-2xl bg-slate-900/70 backdrop-blur-md border border-emerald-500/20 px-4 py-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg sm:text-xl font-extrabold text-white">
              اتلو <span className="text-emerald-400">آنلاین</span>
            </h1>
            <div className="h-5 w-px bg-slate-700/80 hidden sm:block" />
            {gameMode === "bot" ? (
              <div className="flex items-center gap-2 bg-sky-500/15 border border-sky-400/30 rounded-xl px-3 py-1.5 text-sky-200 text-xs sm:text-sm font-semibold">
                <Bot className="w-4 h-4" />
                بازی با ربات ({DIFFICULTY_LABELS[botDifficulty]})
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-slate-950/80 border border-emerald-500/25 rounded-xl px-3 py-1.5">
                <span className="text-xs text-slate-400">رمز اتاق:</span>
                <span className="font-mono font-bold text-base text-emerald-300">
                  {room.code}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  title="کپی رمز اتاق"
                  className="text-slate-400 hover:text-white transition cursor-pointer p-0.5"
                >
                  {copiedCode ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {gameMode === "online" && (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-emerald-300 text-xs px-3 py-2">
                <Wifi className="w-3.5 h-3.5" />
                اتصال مستقیم
              </span>
            )}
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 xl:col-span-8">
            <OthelloBoard
              board={room.board}
              myColor={myColor}
              currentTurn={room.turn}
              isPlaying={room.status === "playing"}
              isSubmitting={false}
              lastMove={room.lastMove}
              lastFlipped={room.lastFlipped}
              moveCount={room.moveCount}
              onMove={handleMove}
            />
          </div>

          <aside className="lg:col-span-5 xl:col-span-4 space-y-4">
            {room.status === "waiting" && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-5 text-center">
                <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-amber-400/20 text-amber-300 mb-3">
                  <Users className="w-5 h-5 animate-pulse" />
                </div>
                <h2 className="text-base font-bold text-amber-200 mb-1.5">
                  منتظر ورود حریف...
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed mb-4">
                  این رمز را به بازیکن دوم بدهید تا وارد اتاق شود:
                </p>
                <div className="font-mono text-2xl font-extrabold text-white bg-slate-950/75 border border-amber-400/30 rounded-xl py-2.5 mb-3">
                  {room.code}
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm py-2.5 transition cursor-pointer"
                >
                  {copiedCode ? "رمز کپی شد!" : "کپی رمز اتاق"}
                </button>
              </div>
            )}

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
                    : isBotThinking
                      ? "ربات در حال فکر کردن..."
                      : `منتظر حرکت ${
                          room.turn === "black"
                            ? room.players.black.name
                            : room.players.white?.name ?? "حریف"
                        }...`}
                </p>
              </div>
            )}

            {room.status === "finished" && (
              <div className="rounded-2xl bg-gradient-to-br from-emerald-500/20 to-amber-500/15 border border-emerald-400/40 p-5 text-center">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-400/20 text-amber-300 mb-3">
                  <Trophy className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-extrabold text-white mb-1">
                  {room.winner === "draw"
                    ? "بازی مساوی شد!"
                    : room.winner === myColor
                      ? "شما برنده شدید!"
                      : "حریف برنده شد!"}
                </h2>
                <p className="text-sm text-slate-300 mb-4">
                  نتیجه نهایی: سیاه {room.scores.black} — سفید {room.scores.white}
                </p>
                {gameMode === "bot" ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => handleStartBotGame(botDifficulty, myColor)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm py-3 transition cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      بازی مجدد با ربات
                    </button>
                    <button
                      type="button"
                      onClick={handleLeaveRoom}
                      className="w-full rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm py-2.5 transition cursor-pointer"
                    >
                      بازگشت به صفحه اصلی
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleLeaveRoom}
                    className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm py-3 transition cursor-pointer"
                  >
                    بازگشت به صفحه اصلی (رمز آزاد شد)
                  </button>
                )}
              </div>
            )}

            <div className="rounded-2xl bg-slate-900/70 border border-emerald-500/20 p-4 space-y-3">
              <div className="text-xs font-medium text-slate-400 mb-1">امتیاز بازیکنان</div>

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
                      {myColor === "black" && (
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
                      {myColor === "white" && (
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
