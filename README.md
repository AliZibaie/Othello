# Othello Online

A real-time two-player **Othello (Reversi)** web game built with **Next.js (App Router)**, **TypeScript**, and **Tailwind CSS** — designed to run without a database using sharded file-based room storage, with optional zero-config Upstash Redis support for multi-instance Vercel deployments.

## Features

- **Complete Othello Rules**: Standard 8×8 board, legal move calculation in all 8 directions, automatic turn passing when no legal moves exist, game-over detection, and live scoring.
- **Room Code & Invite Link**: Create a room to generate a unique 6-character code and share either the code or a direct invite link (`/?room=XXXXXX`).
- **Server-Side Validation**: Every move is validated on the server using per-player secret tokens (`playerToken`) to prevent turn spoofing.
- **Rematch Support**: Both players can vote for a rematch in the same room with swapped Black/White colors.
- **Session Persistence**: Active room sessions are stored in `sessionStorage`, allowing page refreshes without losing the match.
- **Lightweight Polling**: Uses version-based polling (`?since=<version>`) so unchanged states return a minimal payload.

## Tech Stack

- [Next.js 15](https://nextjs.org/) (App Router)
- React 19 & TypeScript
- Tailwind CSS v4
- `lucide-react`

## Getting Started

Prerequisites: Node.js 18.17+

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). To test two players locally, open one normal browser window and one incognito window.

## Project Structure

```text
src/
├─ app/
│  ├─ api/rooms/
│  │  ├─ route.ts                  POST   Create a new room
│  │  └─ [code]/
│  │     ├─ route.ts               GET    Fetch room state (?since=<version>)
│  │     ├─ join/route.ts          POST   Join a room with code
│  │     ├─ move/route.ts          POST   Submit a move
│  │     └─ rematch/route.ts       POST   Vote for a rematch
│  ├─ globals.css
│  ├─ layout.tsx
│  └─ page.tsx
├─ components/
│  ├─ OthelloBoard.tsx             Interactive 8x8 game board
│  └─ OthelloGame.tsx              Lobby, scoreboard, and polling logic
└─ lib/
   ├─ othello.ts                   Core Othello game engine
   ├─ storage.ts                   Sharded file store + optional Upstash adapter
   └─ types.ts                     Shared TypeScript types
```

## Room Storage Architecture

### 1. Sharded File Storage (Default — No Database)

- Each room is stored as an individual JSON file sharded across 1,024 subdirectories by the first 2 characters of the room code:
  `<baseDir>/<shard>/<CODE>.json`
- **Atomic writes**: Updates are written to a temporary file and atomically renamed into place so concurrent readers never see partial JSON.
- **Per-room mutex**: Concurrent mutations to the same room are serialized in-process while different rooms run in parallel.
- **Lazy TTL cleanup**: Inactive rooms (2 hours) and finished games (30 minutes) are pruned probabilistically without blocking requests.
- **Storage path**: Uses `.othello-data/rooms` locally, `/tmp/othello-rooms` on Vercel, or a custom directory via `OTHELLO_DATA_DIR`.

### 2. Upstash Redis REST (Optional — Recommended for Vercel)

On Vercel Serverless, `/tmp` is ephemeral and isolated per function instance. For high concurrency across multiple serverless instances, set the following environment variables (available via Vercel Marketplace):

```env
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
```

When both variables are present, `src/lib/storage.ts` automatically switches to the zero-dependency Upstash Redis REST adapter.

## Deployment on Vercel

1. Push this repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com/new) (default Next.js settings work out of the box).
3. *(Recommended for production)* Connect **Upstash Redis** from the Vercel Storage tab so `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are configured automatically.
4. Click **Deploy**.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start development server |
| `npm run build` | Build for production |
| `npm run start` | Start production server |
| `npm run lint` | Run Next.js linter |
