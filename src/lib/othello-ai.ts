import {
  applyMove,
  countDiscs,
  getValidMoves,
  opponentColor,
  type Board,
  type Coord,
  type PlayerColor,
} from "./othello";

export type BotDifficulty = "easy" | "medium" | "hard";

const POSITION_WEIGHTS: readonly (readonly number[])[] = [
  [120, -20, 20, 5, 5, 20, -20, 120],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [20, -5, 15, 3, 3, 15, -5, 20],
  [5, -5, 3, 3, 3, 3, -5, 5],
  [5, -5, 3, 3, 3, 3, -5, 5],
  [20, -5, 15, 3, 3, 15, -5, 20],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [120, -20, 20, 5, 5, 20, -20, 120],
];

function evaluateBoard(board: Board, aiColor: PlayerColor): number {
  const aiDisc = aiColor === "black" ? 1 : 2;
  const oppDisc = aiDisc === 1 ? 2 : 1;

  let positionalScore = 0;
  let emptyCount = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell === aiDisc) {
        positionalScore += POSITION_WEIGHTS[r][c];
      } else if (cell === oppDisc) {
        positionalScore -= POSITION_WEIGHTS[r][c];
      } else {
        emptyCount++;
      }
    }
  }

  const scores = countDiscs(board);
  const discDiff =
    aiColor === "black"
      ? scores.black - scores.white
      : scores.white - scores.black;

  // In the endgame, raw disc count dominates
  if (emptyCount <= 10) {
    return discDiff * 25 + positionalScore;
  }

  const aiMoves = getValidMoves(board, aiColor).length;
  const oppMoves = getValidMoves(board, opponentColor(aiColor)).length;
  const mobilityScore = (aiMoves - oppMoves) * 12;

  return positionalScore + mobilityScore + discDiff * 2;
}

function minimax(
  board: Board,
  depth: number,
  alpha: number,
  beta: number,
  currentTurn: PlayerColor,
  aiColor: PlayerColor
): number {
  const moves = getValidMoves(board, currentTurn);
  const opp = opponentColor(currentTurn);

  if (depth === 0) {
    return evaluateBoard(board, aiColor);
  }

  if (moves.length === 0) {
    const oppMoves = getValidMoves(board, opp);
    if (oppMoves.length === 0) {
      const scores = countDiscs(board);
      const diff =
        aiColor === "black"
          ? scores.black - scores.white
          : scores.white - scores.black;
      if (diff > 0) return 10000 + diff;
      if (diff < 0) return -10000 + diff;
      return 0;
    }
    return minimax(board, depth - 1, alpha, beta, opp, aiColor);
  }

  const isMaximizing = currentTurn === aiColor;

  if (isMaximizing) {
    let best = -Infinity;
    for (const move of moves) {
      const res = applyMove(board, move.row, move.col, currentTurn);
      if (!res) continue;
      const score = minimax(
        res.board,
        depth - 1,
        alpha,
        beta,
        res.nextTurn,
        aiColor
      );
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const move of moves) {
      const res = applyMove(board, move.row, move.col, currentTurn);
      if (!res) continue;
      const score = minimax(
        res.board,
        depth - 1,
        alpha,
        beta,
        res.nextTurn,
        aiColor
      );
      if (score < best) best = score;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function chooseBotMove(
  board: Board,
  botColor: PlayerColor,
  difficulty: BotDifficulty
): Coord | null {
  const moves = getValidMoves(board, botColor);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  if (difficulty === "easy") {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  if (difficulty === "medium") {
    let bestMove = moves[0];
    let bestScore = -Infinity;
    for (const move of moves) {
      const res = applyMove(board, move.row, move.col, botColor);
      if (!res) continue;
      const score =
        POSITION_WEIGHTS[move.row][move.col] +
        res.flipped.length * 4 +
        Math.random() * 6;
      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    }
    return bestMove;
  }

  // Hard: Alpha-beta minimax search (depth 4)
  let bestMove = moves[0];
  let bestScore = -Infinity;

  for (const move of moves) {
    const res = applyMove(board, move.row, move.col, botColor);
    if (!res) continue;
    const score = minimax(
      res.board,
      3,
      -Infinity,
      Infinity,
      res.nextTurn,
      botColor
    );
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  return bestMove;
}
