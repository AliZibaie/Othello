import { NextResponse } from "next/server";
import { applyMove, type PlayerColor } from "@/lib/othello";
import { getRoomStore, isValidRoomCode, normalizeRoomCode } from "@/lib/storage";
import { toPublicRoom } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code: rawCode } = await context.params;
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      return NextResponse.json(
        { error: "کد اتاق نامعتبر است." },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      row?: unknown;
      col?: unknown;
      playerToken?: unknown;
    };

    const row = Number(body.row);
    const col = Number(body.col);
    const playerToken = typeof body.playerToken === "string" ? body.playerToken : "";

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

    const store = getRoomStore();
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
  } catch (err) {
    console.error("POST /api/rooms/[code]/move error:", err);
    return NextResponse.json(
      { error: "خطای سرور هنگام ثبت حرکت." },
      { status: 500 }
    );
  }
}
