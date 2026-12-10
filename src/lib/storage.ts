import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { RoomRecord } from "./types";

const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const FINISHED_TTL_MS = 30 * 60 * 1000;

export function normalizeRoomCode(input: string): string {
  return input.trim().slice(0, 24);
}

export function isValidRoomCode(code: string): boolean {
  const cleaned = code.trim();
  return cleaned.length >= 2 && cleaned.length <= 24;
}

export function hashRoomKey(code: string): string {
  return crypto
    .createHash("sha256")
    .update(code.trim().toLowerCase())
    .digest("hex")
    .slice(0, 24);
}

export function generatePlayerToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

function isRoomExpired(room: RoomRecord, now = Date.now()): boolean {
  const ttl = room.status === "finished" ? FINISHED_TTL_MS : ROOM_TTL_MS;
  return now - room.updatedAt > ttl;
}

export interface RoomStore {
  readonly backend: "file" | "upstash";
  get(code: string): Promise<RoomRecord | null>;
  create(room: RoomRecord): Promise<boolean>;
  mutate<T>(
    code: string,
    fn: (
      room: RoomRecord
    ) => { room: RoomRecord; result: T } | { error: string; status: number }
  ): Promise<
    | { ok: true; room: RoomRecord; result: T }
    | { ok: false; error: string; status: number }
  >;
  delete(code: string): Promise<void>;
}

class FileRoomStore implements RoomStore {
  readonly backend = "file" as const;
  private readonly baseDir: string;
  private readonly locks = new Map<string, Promise<void>>();

  constructor() {
    if (process.env.OTHELLO_DATA_DIR) {
      this.baseDir = path.resolve(process.env.OTHELLO_DATA_DIR);
    } else if (process.env.VERCEL) {
      this.baseDir = path.join(os.tmpdir(), "othello-rooms");
    } else {
      this.baseDir = path.join(process.cwd(), ".othello-data", "rooms");
    }
  }

  private getPaths(code: string): { key: string; shardDir: string; filePath: string } {
    const key = hashRoomKey(code);
    const shard = key.slice(0, 2);
    const shardDir = path.join(this.baseDir, shard);
    const filePath = path.join(shardDir, `${key}.json`);
    return { key, shardDir, filePath };
  }

  private async withLock<T>(key: string, task: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => next);
    this.locks.set(key, tail);

    await prev;
    try {
      return await task();
    } finally {
      release();
      if (this.locks.get(key) === tail) {
        this.locks.delete(key);
      }
    }
  }

  private async atomicWrite(
    shardDir: string,
    filePath: string,
    room: RoomRecord
  ): Promise<void> {
    await fs.mkdir(shardDir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(room), "utf8");

    let lastErr: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await fs.rename(tmpPath, filePath);
        return;
      } catch (err: unknown) {
        lastErr = err;
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === "EPERM" || code === "EBUSY" || code === "EACCES") {
          await new Promise((r) => setTimeout(r, 15 * (attempt + 1)));
          continue;
        }
        break;
      }
    }

    await fs.unlink(tmpPath).catch(() => {});
    throw lastErr;
  }

  private async readDirect(code: string): Promise<RoomRecord | null> {
    if (!isValidRoomCode(code)) return null;
    const { filePath } = this.getPaths(code);
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const room = JSON.parse(raw) as RoomRecord;
      if (isRoomExpired(room)) {
        await fs.unlink(filePath).catch(() => {});
        return null;
      }
      return room;
    } catch {
      return null;
    }
  }

  async get(code: string): Promise<RoomRecord | null> {
    return this.readDirect(code);
  }

  async create(room: RoomRecord): Promise<boolean> {
    const { key, shardDir, filePath } = this.getPaths(room.code);
    return this.withLock(key, async () => {
      const existing = await this.readDirect(room.code);
      if (existing && existing.status !== "finished") {
        return false;
      }
      await this.atomicWrite(shardDir, filePath, room);
      if (Math.random() < 0.02) {
        void this.cleanupOneRandomShard();
      }
      return true;
    });
  }

  async mutate<T>(
    code: string,
    fn: (
      room: RoomRecord
    ) => { room: RoomRecord; result: T } | { error: string; status: number }
  ): Promise<
    | { ok: true; room: RoomRecord; result: T }
    | { ok: false; error: string; status: number }
  > {
    if (!isValidRoomCode(code)) {
      return { ok: false, error: "رمز اتاق نامعتبر است.", status: 400 };
    }

    const { key, shardDir, filePath } = this.getPaths(code);
    return this.withLock(key, async () => {
      const current = await this.readDirect(code);
      if (!current) {
        return {
          ok: false,
          error: "اتاق مورد نظر پیدا نشد یا منقضی شده است.",
          status: 404,
        };
      }

      const outcome = fn(current);
      if ("error" in outcome) {
        return { ok: false, error: outcome.error, status: outcome.status };
      }

      const updated: RoomRecord = {
        ...outcome.room,
        version: current.version + 1,
        updatedAt: Date.now(),
      };

      await this.atomicWrite(shardDir, filePath, updated);
      return { ok: true, room: updated, result: outcome.result };
    });
  }

  async delete(code: string): Promise<void> {
    if (!isValidRoomCode(code)) return;
    const { key, filePath } = this.getPaths(code);
    await this.withLock(key, async () => {
      await fs.unlink(filePath).catch(() => {});
    });
  }

  private async cleanupOneRandomShard(): Promise<void> {
    try {
      const shards = await fs.readdir(this.baseDir);
      if (shards.length === 0) return;
      const shard = shards[Math.floor(Math.random() * shards.length)];
      const shardPath = path.join(this.baseDir, shard);
      const files = await fs.readdir(shardPath);
      const now = Date.now();

      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        const fullPath = path.join(shardPath, file);
        try {
          const stat = await fs.stat(fullPath);
          if (now - stat.mtimeMs > FINISHED_TTL_MS) {
            const raw = await fs.readFile(fullPath, "utf8");
            const room = JSON.parse(raw) as RoomRecord;
            if (isRoomExpired(room, now)) {
              await fs.unlink(fullPath).catch(() => {});
            }
          }
        } catch {
          // Ignore races
        }
      }
    } catch {
      // Base dir may not exist yet
    }
  }
}

class UpstashRoomStore implements RoomStore {
  readonly backend = "upstash" as const;
  private readonly url: string;
  private readonly token: string;

  constructor(url: string, token: string) {
    this.url = url.replace(/\/+$/, "");
    this.token = token;
  }

  private key(code: string): string {
    return `othello:room:v2:${hashRoomKey(code)}`;
  }

  private async cmd<T = unknown>(...args: (string | number)[]): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Upstash REST error: ${res.status}`);
    }
    const data = (await res.json()) as { result: T };
    return data.result;
  }

  async get(code: string): Promise<RoomRecord | null> {
    if (!isValidRoomCode(code)) return null;
    const raw = await this.cmd<string | null>("GET", this.key(code));
    if (!raw) return null;
    return JSON.parse(raw) as RoomRecord;
  }

  async create(room: RoomRecord): Promise<boolean> {
    const existing = await this.get(room.code);
    if (existing && existing.status !== "finished") {
      return false;
    }
    const ttlSec = Math.ceil(ROOM_TTL_MS / 1000);
    await this.cmd("SET", this.key(room.code), JSON.stringify(room), "EX", ttlSec);
    return true;
  }

  async mutate<T>(
    code: string,
    fn: (
      room: RoomRecord
    ) => { room: RoomRecord; result: T } | { error: string; status: number }
  ): Promise<
    | { ok: true; room: RoomRecord; result: T }
    | { ok: false; error: string; status: number }
  > {
    if (!isValidRoomCode(code)) {
      return { ok: false, error: "رمز اتاق نامعتبر است.", status: 400 };
    }
    const current = await this.get(code);
    if (!current) {
      return {
        ok: false,
        error: "اتاق مورد نظر پیدا نشد یا منقضی شده است.",
        status: 404,
      };
    }
    const outcome = fn(current);
    if ("error" in outcome) {
      return { ok: false, error: outcome.error, status: outcome.status };
    }
    const updated: RoomRecord = {
      ...outcome.room,
      version: current.version + 1,
      updatedAt: Date.now(),
    };
    const ttlSec = Math.ceil(
      (updated.status === "finished" ? FINISHED_TTL_MS : ROOM_TTL_MS) / 1000
    );
    await this.cmd("SET", this.key(code), JSON.stringify(updated), "EX", ttlSec);
    return { ok: true, room: updated, result: outcome.result };
  }

  async delete(code: string): Promise<void> {
    if (!isValidRoomCode(code)) return;
    await this.cmd("DEL", this.key(code));
  }
}

let cachedStore: RoomStore | null = null;

export function getRoomStore(): RoomStore {
  if (cachedStore) return cachedStore;
  const url =
    process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (url && token) {
    cachedStore = new UpstashRoomStore(url, token);
  } else {
    cachedStore = new FileRoomStore();
  }
  return cachedStore;
}
