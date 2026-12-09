import { NextResponse } from "next/server";
import { createInitialBoard } from "@/lib/othello";
import {
  generatePlayerToken,
  generateRoomCode,
  getRoomStore,
} from "@/lib/storage";
import { toPublicRoom, type RoomRecord } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sanitizeName(name: unknown, fallback: string): string {
  if (typeof name !== "string") return fallback;
  const cleaned = name.trim().slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { name?: string };
    const playerName = sanitizeName(body.name, "بازیکن ۱");
    const store = getRoomStore();
    const playerToken = generatePlayerToken();
    const now = Date.now();

    // Retry a few times in the unlikely event of a room code collision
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
            color: "black",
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
  } catch (err) {
    console.error("POST /api/rooms error:", err);
    return NextResponse.json(
      { error: "خطای سرور هنگام ساخت اتاق." },
      { status: 500 }
    );
  }
}
