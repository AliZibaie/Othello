import { NextResponse } from "next/server";
import { getRoomStore, isValidRoomCode, normalizeRoomCode } from "@/lib/storage";
import { toPublicRoom } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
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

    const store = getRoomStore();
    const room = await store.get(code);
    if (!room) {
      return NextResponse.json(
        { error: "اتاق پیدا نشد یا منقضی شده است." },
        { status: 404 }
      );
    }

    const playerToken = request.headers.get("x-player-token");
    let myColor: "black" | "white" | null = null;
    if (playerToken) {
      if (room.players.black.token === playerToken) myColor = "black";
      else if (room.players.white?.token === playerToken) myColor = "white";
    }

    const url = new URL(request.url);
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
    console.error("GET /api/rooms/[code] error:", err);
    return NextResponse.json(
      { error: "خطای سرور هنگام دریافت وضعیت اتاق." },
      { status: 500 }
    );
  }
}
