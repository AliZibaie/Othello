import type { Board, Coord, PlayerColor } from "./othello";

export type RoomStatus = "waiting" | "playing" | "finished";

export interface PlayerSlot {
  name: string;
  token: string;
  joinedAt: number;
}

export interface RoomRecord {
  code: string;
  version: number;
  status: RoomStatus;
  board: Board;
  turn: PlayerColor;
  scores: { black: number; white: number };
  winner: PlayerColor | "draw" | null;
  lastMove: Coord | null;
  lastFlipped: Coord[];
  lastEvent: string | null;
  moveCount: number;
  players: {
    black: PlayerSlot;
    white: PlayerSlot | null;
  };
  rematchVotes: {
    black: boolean;
    white: boolean;
  };
  createdAt: number;
  updatedAt: number;
}

/** Public view of a room sent to clients (never exposes secret player tokens) */
export interface PublicRoomState {
  code: string;
  version: number;
  status: RoomStatus;
  board: Board;
  turn: PlayerColor;
  scores: { black: number; white: number };
  winner: PlayerColor | "draw" | null;
  lastMove: Coord | null;
  lastFlipped: Coord[];
  lastEvent: string | null;
  moveCount: number;
  players: {
    black: { name: string; connected: boolean };
    white: { name: string; connected: boolean } | null;
  };
  rematchVotes: {
    black: boolean;
    white: boolean;
  };
  createdAt: number;
  updatedAt: number;
}

export function toPublicRoom(room: RoomRecord): PublicRoomState {
  return {
    code: room.code,
    version: room.version,
    status: room.status,
    board: room.board,
    turn: room.turn,
    scores: room.scores,
    winner: room.winner,
    lastMove: room.lastMove,
    lastFlipped: room.lastFlipped,
    lastEvent: room.lastEvent,
    moveCount: room.moveCount,
    players: {
      black: { name: room.players.black.name, connected: true },
      white: room.players.white
        ? { name: room.players.white.name, connected: true }
        : null,
    },
    rematchVotes: room.rematchVotes,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}
