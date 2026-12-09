import { NextResponse } from "next/server";
import { applyMove, createInitialBoard, type PlayerColor } from "@/lib/othello";
import {
  generatePlayerToken,
  generateRoomCode,
  getRoomStore,
  isValidRoomCode,
  normalizeRoomCode,
} from "@/lib/storage";
import { toPublicRoom, type RoomRecord } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sanitizeName(name: unknown, fallback: string): string {
  if (typeof name !== "string") return fallback;
  const cleaned = name.trim().slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const rawCode = url.searchParams.get("code") ?? "";
    const code = normalizeRoomCode(rawCode);

    if (!isValidRoomCode(code)) {
      return NextResponse.json(
        { error: "کد اتاق نامعتبر است." },
        { status: 400 }
      );
    }

    const store = getRoomStore();
    const room = await store.get(code);
    if (!room) {
      return NextResponse.json(
        { error: "اتاق پیدا نشد یا منقضی شده است." },
        { status: 404 }
      );
    }

    const playerToken = request.headers.get("x-player-token");
    let myColor: PlayerColor | null = null;
    if (playerToken) {
      if (room.players.black.token === playerToken) myColor = "black";
      else if (room.players.white?.token === playerToken) myColor = "white";
    }

    const sinceParam = url.searchParams.get("since");
    if (sinceParam !== null && Number(sinceParam) === room.version) {
      return NextResponse.json(
        { unchanged: true, version: room.version, myColor },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { unchanged: false, room: toPublicRoom(room), myColor },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("GET /api/room error:", err);
    return NextResponse.json(
      { error: "خطای سرور هنگام دریافت وضعیت اتاق." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      code?: string;
      name?: string;
      playerToken?: string;
      row?: unknown;
      col?: unknown;
    };

    const action = body.action;
    const store = getRoomStore();

    if (action === "create") {
      const playerName = sanitizeName(body.name, "بازیکن ۱");
      const playerToken = generatePlayerToken();
      const now = Date.now();

      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateRoomCode();
        const room: RoomRecord = {
          code,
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
            black: {
              name: playerName,
              token: playerToken,
              joinedAt: now,
            },
            white: null,
          },
          rematchVotes: {
            black: false,
            white: false,
          },
          createdAt: now,
          updatedAt: now,
        };

        const created = await store.create(room);
        if (created) {
          return NextResponse.json(
            {
              code,
              color: "black" as const,
              playerToken,
              room: toPublicRoom(room),
              storageBackend: store.backend,
            },
            { status: 201 }
          );
        }
      }

      return NextResponse.json(
        { error: "خطا در ساخت کد اتاق. لطفاً دوباره تلاش کنید." },
        { status: 500 }
      );
    }

    const code = normalizeRoomCode(typeof body.code === "string" ? body.code : "");
    if (!isValidRoomCode(code)) {
      return NextResponse.json(
        { error: "کد اتاق باید ۶ کاراکتر معتبر باشد." },
        { status: 400 }
      );
    }

    if (action === "join") {
      const existingToken =
        typeof body.playerToken === "string" ? body.playerToken : null;

      if (existingToken) {
        const existing = await store.get(code);
        if (existing) {
          if (existing.players.black.token === existingToken) {
            return NextResponse.json({
              code,
              color: "black" as const,
              playerToken: existingToken,
              room: toPublicRoom(existing),
            });
          }
          if (existing.players.white?.token === existingToken) {
            return NextResponse.json({
              code,
              color: "white" as const,
              playerToken: existingToken,
              room: toPublicRoom(existing),
            });
          }
        }
      }

      const playerName = sanitizeName(body.name, "بازیکن ۲");
      const playerToken = generatePlayerToken();

      const outcome = await store.mutate<{ color: "white"; playerToken: string }>(
        code,
        (room) => {
          if (room.players.white !== null) {
            return {
              error: "ظرفیت این اتاق تکمیل است (۲ بازیکن حضور دارند).",
              status: 409,
            };
          }

          return {
            room: {
              ...room,
              status: "playing",
              lastEvent: `${playerName} وارد بازی شد! نوبت مهره سیاه است.`,
              players: {
                ...room.players,
                white: {
                  name: playerName,
                  token: playerToken,
                  joinedAt: Date.now(),
                },
              },
            },
            result: { color: "white" as const, playerToken },
          };
        }
      );

      if (!outcome.ok) {
        return NextResponse.json(
          { error: outcome.error },
          { status: outcome.status }
        );
      }

      return NextResponse.json({
        code,
        color: outcome.result.color,
        playerToken: outcome.result.playerToken,
        room: toPublicRoom(outcome.room),
      });
    }

    if (action === "move") {
      const row = Number(body.row);
      const col = Number(body.col);
      const playerToken =
        typeof body.playerToken === "string" ? body.playerToken : "";

      if (
        !Number.isInteger(row) ||
        !Number.isInteger(col) ||
        row < 0 ||
        row > 7 ||
        col < 0 ||
        col > 7 ||
        !playerToken
      ) {
        return NextResponse.json(
          { error: "اطلاعات حرکت نامعتبر است." },
          { status: 400 }
        );
      }

      const outcome = await store.mutate<null>(code, (room) => {
        if (room.status !== "playing") {
          return {
            error:
              room.status === "waiting"
                ? "هنوز بازیکن دوم وارد اتاق نشده است."
                : "این بازی به پایان رسیده است.",
            status: 400,
          };
        }

        let playerColor: PlayerColor | null = null;
        if (room.players.black.token === playerToken) playerColor = "black";
        else if (room.players.white?.token === playerToken) playerColor = "white";

        if (!playerColor) {
          return { error: "شما عضو این اتاق نیستید.", status: 403 };
        }

        if (room.turn !== playerColor) {
          return { error: "الان نوبت شما نیست!", status: 409 };
        }

        const result = applyMove(room.board, row, col, playerColor);
        if (!result) {
          return { error: "این حرکت مجاز نیست.", status: 400 };
        }

        let lastEvent: string | null = null;
        if (result.gameOver) {
          if (result.winner === "draw") {
            lastEvent = "بازی مساوی شد!";
          } else {
            const winnerName =
              result.winner === "black"
                ? room.players.black.name
                : room.players.white?.name ?? "سفید";
            lastEvent = `بازی تمام شد! ${winnerName} برنده شد.`;
          }
        } else if (result.passed) {
          const passedColorFa = playerColor === "black" ? "سفید" : "سیاه";
          const againColorFa = playerColor === "black" ? "سیاه" : "سفید";
          lastEvent = `مهره ${passedColorFa} حرکت مجازی نداشت؛ نوبت دوباره با ${againColorFa} است!`;
        }

        return {
          room: {
            ...room,
            board: result.board,
            turn: result.nextTurn,
            scores: result.scores,
            status: result.gameOver ? "finished" : "playing",
            winner: result.winner,
            lastMove: { row, col },
            lastFlipped: result.flipped,
            lastEvent,
            moveCount: room.moveCount + 1,
          },
          result: null,
        };
      });

      if (!outcome.ok) {
        return NextResponse.json(
          { error: outcome.error },
          { status: outcome.status }
        );
      }

      return NextResponse.json({ room: toPublicRoom(outcome.room) });
    }

    if (action === "rematch") {
      const playerToken =
        typeof body.playerToken === "string" ? body.playerToken : "";
      if (!playerToken) {
        return NextResponse.json(
          { error: "توکن بازیکن نامعتبر است." },
          { status: 400 }
        );
      }

      const outcome = await store.mutate<{ restarted: boolean }>(
        code,
        (room) => {
          if (room.status !== "finished" || !room.players.white) {
            return {
              error: "درخواست بازی مجدد فقط پس از پایان بازی ممکن است.",
              status: 400,
            };
          }

          let playerColor: PlayerColor | null = null;
          if (room.players.black.token === playerToken) playerColor = "black";
          else if (room.players.white.token === playerToken) playerColor = "white";

          if (!playerColor) {
            return { error: "شما عضو این اتاق نیستید.", status: 403 };
          }

          const nextVotes = {
            ...room.rematchVotes,
            [playerColor]: true,
          };

          if (nextVotes.black && nextVotes.white) {
            const oldBlack = room.players.black;
            const oldWhite = room.players.white;
            return {
              room: {
                ...room,
                status: "playing",
                board: createInitialBoard(),
                turn: "black",
                scores: { black: 2, white: 2 },
                winner: null,
                lastMove: null,
                lastFlipped: [],
                lastEvent: "بازی مجدد شروع شد! جای مهره‌های سیاه و سفید عوض شد.",
                moveCount: 0,
                players: {
                  black: oldWhite,
                  white: oldBlack,
                },
                rematchVotes: {
                  black: false,
                  white: false,
                },
              },
              result: { restarted: true },
            };
          }

          const requesterName =
            playerColor === "black"
              ? room.players.black.name
              : room.players.white.name;

          return {
            room: {
              ...room,
              rematchVotes: nextVotes,
              lastEvent: `${requesterName} درخواست بازی مجدد داد. منتظر تایید حریف...`,
            },
            result: { restarted: false },
          };
        }
      );

      if (!outcome.ok) {
        return NextResponse.json(
          { error: outcome.error },
          { status: outcome.status }
        );
      }

      let myColor: PlayerColor = "black";
      if (outcome.room.players.white?.token === playerToken) {
        myColor = "white";
      }

      return NextResponse.json({
        room: toPublicRoom(outcome.room),
        color: myColor,
        restarted: outcome.result.restarted,
      });
    }

    return NextResponse.json({ error: "عملیات نامعتبر است." }, { status: 400 });
  } catch (err) {
    console.error("POST /api/room error:", err);
    return NextResponse.json(
      { error: "خطای سرور هنگام پردازش درخواست." },
      { status: 500 }
    );
  }
}
