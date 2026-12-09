export type Disc = 0 | 1 | 2; // 0 = empty, 1 = black, 2 = white
export type PlayerColor = "black" | "white";
export type Board = Disc[][];

export interface Coord {
  row: number;
  col: number;
}

export interface MoveResult {
  board: Board;
  flipped: Coord[];
  nextTurn: PlayerColor;
  passed: boolean;
  gameOver: boolean;
  winner: PlayerColor | "draw" | null;
  scores: { black: number; white: number };
}

export const BOARD_SIZE = 8;

const DIRECTIONS: readonly [number, number][] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

export function colorToDisc(color: PlayerColor): Disc {
  return color === "black" ? 1 : 2;
}

export function opponentColor(color: PlayerColor): PlayerColor {
  return color === "black" ? "white" : "black";
}

export function createInitialBoard(): Board {
  const board: Board = Array.from({ length: BOARD_SIZE }, () =>
    Array<Disc>(BOARD_SIZE).fill(0)
  );
  board[3][3] = 2; // white
  board[3][4] = 1; // black
  board[4][3] = 1; // black
  board[4][4] = 2; // white
  return board;
}

export function cloneBoard(board: Board): Board {
  return board.map((row) => [...row]);
}

export function isInsideBoard(row: number, col: number): boolean {
  return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}

/**
 * Returns the list of opponent discs that would be flipped if `color` places a disc at (row, col).
 * Empty array means the move is illegal.
 */
export function getFlipsForMove(
  board: Board,
  row: number,
  col: number,
  color: PlayerColor
): Coord[] {
  if (!isInsideBoard(row, col) || board[row][col] !== 0) {
    return [];
  }

  const myDisc = colorToDisc(color);
  const oppDisc = colorToDisc(opponentColor(color));
  const allFlips: Coord[] = [];

  for (const [dr, dc] of DIRECTIONS) {
    let r = row + dr;
    let c = col + dc;
    const lineFlips: Coord[] = [];

    while (isInsideBoard(r, c) && board[r][c] === oppDisc) {
      lineFlips.push({ row: r, col: c });
      r += dr;
      c += dc;
    }

    if (lineFlips.length > 0 && isInsideBoard(r, c) && board[r][c] === myDisc) {
      allFlips.push(...lineFlips);
    }
  }

  return allFlips;
}

export function getValidMoves(board: Board, color: PlayerColor): Coord[] {
  const moves: Coord[] = [];
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let col = 0; col < BOARD_SIZE; col++) {
      if (board[row][col] === 0 && getFlipsForMove(board, row, col, color).length > 0) {
        moves.push({ row, col });
      }
    }
  }
  return moves;
}

export function countDiscs(board: Board): { black: number; white: number } {
  let black = 0;
  let white = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] === 1) black++;
      else if (board[r][c] === 2) white++;
    }
  }
  return { black, white };
}

export function applyMove(
  board: Board,
  row: number,
  col: number,
  color: PlayerColor
): MoveResult | null {
  const flipped = getFlipsForMove(board, row, col, color);
  if (flipped.length === 0) {
    return null;
  }

  const nextBoard = cloneBoard(board);
  const myDisc = colorToDisc(color);
  nextBoard[row][col] = myDisc;
  for (const pos of flipped) {
    nextBoard[pos.row][pos.col] = myDisc;
  }

  const scores = countDiscs(nextBoard);
  const opp = opponentColor(color);
  const oppMoves = getValidMoves(nextBoard, opp);

  if (oppMoves.length > 0) {
    return {
      board: nextBoard,
      flipped,
      nextTurn: opp,
      passed: false,
      gameOver: false,
      winner: null,
      scores,
    };
  }

  // Opponent has no moves — check if current player can still move
  const myMoves = getValidMoves(nextBoard, color);
  if (myMoves.length > 0) {
    return {
      board: nextBoard,
      flipped,
      nextTurn: color,
      passed: true,
      gameOver: false,
      winner: null,
      scores,
    };
  }

  // Neither player can move — game over
  let winner: PlayerColor | "draw" = "draw";
  if (scores.black > scores.white) winner = "black";
  else if (scores.white > scores.black) winner = "white";

  return {
    board: nextBoard,
    flipped,
    nextTurn: opp,
    passed: false,
    gameOver: true,
    winner,
    scores,
  };
}
