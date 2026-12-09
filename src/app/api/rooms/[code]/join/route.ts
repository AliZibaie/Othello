import { NextResponse } from "next/server";
import {
  generatePlayerToken,
  getRoomStore,
  isValidRoomCode,
  normalizeRoomCode,
} from "@/lib/storage";
import { toPublicRoom } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sanitizeName(name: unknown, fallback: string): string {
  if (typeof name !== "string") return fallback;
  const cleaned = name.trim().slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code: rawCode } = await context.params;
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      return NextResponse.json(
        { error: "کد اتاق باید ۶ کاراکتر معتبر باشد." },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      name?: string;
      playerToken?: string;
    };

    const store = getRoomStore();
    const existingToken = typeof body.playerToken === "string" ? body.playerToken : null;

    // Allow reconnecting if the client already has a valid player token
    if (existingToken) {
      const existing = await store.get(code);
      if (existing) {
        if (existing.players.black.token === existingToken) {
          return NextResponse.json({
            code,
            color: "black",
            playerToken: existingToken,
            room: toPublicRoom(existing),
          });
        }
        if (existing.players.white?.token === existingToken) {
          return NextResponse.json({
            code,
            color: "white",
            playerToken: existingToken,
            room: toPublicRoom(existing),
          });
        }
      }
    }

    const playerName = sanitizeName(body.name, "بازیکن ۲");
    const playerToken = generatePlayerToken();

    const outcome = await store.mutate<{ color: "white"; playerToken: string }>(code, (room) => {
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
    });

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
  } catch (err) {
    console.error("POST /api/rooms/[code]/join error:", err);
    return NextResponse.json(
      { error: "خطای سرور هنگام ورود به اتاق." },
      { status: 500 }
    );
  }
}
