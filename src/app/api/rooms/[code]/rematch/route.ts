import { NextResponse } from "next/server";
import { createInitialBoard, type PlayerColor } from "@/lib/othello";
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
      playerToken?: unknown;
    };
    const playerToken = typeof body.playerToken === "string" ? body.playerToken : "";
    if (!playerToken) {
      return NextResponse.json({ error: "توکن بازیکن نامعتبر است." }, { status: 400 });
    }

    const store = getRoomStore();
    const outcome = await store.mutate<{ restarted: boolean }>(code, (room) => {
      if (room.status !== "finished" || !room.players.white) {
        return { error: "درخواست بازی مجدد فقط پس از پایان بازی ممکن است.", status: 400 };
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

      // Both players agreed -> start a fresh game with swapped colors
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
        playerColor === "black" ? room.players.black.name : room.players.white.name;

      return {
        room: {
          ...room,
          rematchVotes: nextVotes,
          lastEvent: `${requesterName} درخواست بازی مجدد داد. منتظر تایید حریف...`,
        },
        result: { restarted: false },
      };
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.error },
        { status: outcome.status }
      );
    }

    // Determine player's current color (it swaps when restarted!)
    let myColor: PlayerColor = "black";
    if (outcome.room.players.white?.token === playerToken) {
      myColor = "white";
    }

    return NextResponse.json({
      room: toPublicRoom(outcome.room),
      color: myColor,
      restarted: outcome.result.restarted,
    });
  } catch (err) {
    console.error("POST /api/rooms/[code]/rematch error:", err);
    return NextResponse.json(
      { error: "خطای سرور هنگام درخواست بازی مجدد." },
      { status: 500 }
    );
  }
}
