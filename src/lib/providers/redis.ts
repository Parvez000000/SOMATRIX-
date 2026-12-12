/**
 * Minimal Redis adapter for rate limiting (Part 11). CLAUDE.md: external
 * services go through src/lib/providers. No dependency: it speaks just
 * enough of the Redis protocol (RESP2) to run commands, over
 *   - redis:// or rediss:// (TLS), one long-lived connection per server, or
 *   - https:// (Upstash REST), with a bearer token.
 *
 * Every command has a short timeout. Callers treat any error as "Redis is
 * unavailable" and fall back (see src/server/security/rateLimit.ts).
 * Nothing here logs: commands carry only hashed keys, but the URL and token
 * are secrets.
 */
import "server-only";

import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";

export type RedisReply = string | number | null | RedisReply[];

export interface RedisCommander {
  command(args: (string | number)[]): Promise<RedisReply>;
}

export class RedisError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RedisError";
  }
}

const TIMEOUT_MS = 1500;

/** Encodes one command as a RESP array of bulk strings. Exported for tests. */
export function encodeCommand(args: (string | number)[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`)];
  for (const arg of args) {
    const b = Buffer.from(String(arg), "utf8");
    parts.push(Buffer.from(`$${b.length}\r\n`), b, Buffer.from("\r\n"));
  }
  return Buffer.concat(parts);
}

type Parsed = { value: RedisReply | RedisError; next: number } | null;

/** Parses one RESP2 reply from `buf` at `start`; null when more bytes are needed. Exported for tests. */
export function parseReply(buf: Buffer, start = 0): Parsed {
  if (start >= buf.length) return null;
  const lineEnd = buf.indexOf("\r\n", start);
  if (lineEnd === -1) return null;
  const type = String.fromCharCode(buf[start]!);
  const line = buf.toString("utf8", start + 1, lineEnd);
  const after = lineEnd + 2;
  switch (type) {
    case "+":
      return { value: line, next: after };
    case "-":
      return { value: new RedisError(line.slice(0, 200)), next: after };
    case ":":
      return { value: Number(line), next: after };
    case "$": {
      const len = Number(line);
      if (len < 0) return { value: null, next: after };
      if (buf.length < after + len + 2) return null;
      return { value: buf.toString("utf8", after, after + len), next: after + len + 2 };
    }
    case "*": {
      const count = Number(line);
      if (count < 0) return { value: null, next: after };
      const items: RedisReply[] = [];
      let pos = after;
      for (let i = 0; i < count; i++) {
        const item = parseReply(buf, pos);
        if (!item) return null;
        if (item.value instanceof RedisError) return { value: item.value, next: item.next };
        items.push(item.value);
        pos = item.next;
      }
      return { value: items, next: pos };
    }
    default:
      throw new RedisError("Unexpected reply from Redis");
  }
}

interface Pending {
  resolve: (v: RedisReply) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

/** One connection over TCP or TLS. Reconnects lazily after any failure. */
class SocketRedis implements RedisCommander {
  private socket: Socket | null = null;
  private ready: Promise<void> | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private queue: Pending[] = [];

  constructor(private readonly url: URL) {}

  private fail(err: Error) {
    for (const p of this.queue.splice(0)) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.socket?.destroy();
    this.socket = null;
    this.ready = null;
    this.buffer = Buffer.alloc(0);
  }

  private onData(chunk: Buffer) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    for (;;) {
      let parsed: Parsed;
      try {
        parsed = parseReply(this.buffer);
      } catch (err) {
        this.fail(err as Error);
        return;
      }
      if (!parsed) return;
      this.buffer = this.buffer.subarray(parsed.next);
      const pending = this.queue.shift();
      if (!pending) continue;
      clearTimeout(pending.timer);
      if (parsed.value instanceof RedisError) pending.reject(parsed.value);
      else pending.resolve(parsed.value);
    }
  }

  private connect(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      const port = Number(this.url.port || 6379);
      const host = this.url.hostname;
      const tls = this.url.protocol === "rediss:";
      const socket = tls
        ? tlsConnect({ host, port, servername: host })
        : netConnect({ host, port });
      socket.setNoDelay(true);
      const timer = setTimeout(() => {
        reject(new RedisError("Redis connection timed out"));
        this.fail(new RedisError("Redis connection timed out"));
      }, TIMEOUT_MS);
      socket.once(tls ? "secureConnect" : "connect", () => {
        clearTimeout(timer);
        resolve();
      });
      socket.on("data", (c: Buffer) => this.onData(c));
      socket.on("error", () => {
        clearTimeout(timer);
        reject(new RedisError("Redis connection failed"));
        this.fail(new RedisError("Redis connection failed"));
      });
      socket.on("close", () => this.fail(new RedisError("Redis connection closed")));
      this.socket = socket;
    }).then(async () => {
      const password = decodeURIComponent(this.url.password);
      if (password) {
        const user = decodeURIComponent(this.url.username);
        await this.send(user ? ["AUTH", user, password] : ["AUTH", password]);
      }
      const dbIndex = this.url.pathname.replace(/^\//, "");
      if (/^\d+$/.test(dbIndex) && dbIndex !== "0") await this.send(["SELECT", dbIndex]);
    });
    // A failed connection attempt must be retried on the next command.
    this.ready.catch(() => {
      this.ready = null;
    });
    return this.ready;
  }

  private send(args: (string | number)[]): Promise<RedisReply> {
    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new RedisError("Redis is not connected"));
        return;
      }
      const timer = setTimeout(
        () => this.fail(new RedisError("Redis command timed out")),
        TIMEOUT_MS,
      );
      this.queue.push({ resolve, reject, timer });
      this.socket.write(encodeCommand(args));
    });
  }

  async command(args: (string | number)[]): Promise<RedisReply> {
    await this.connect();
    return this.send(args);
  }
}

/** Upstash REST: POST the command as a JSON array. */
class RestRedis implements RedisCommander {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  async command(args: (string | number)[]): Promise<RedisReply> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args.map(String)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as {
      result?: RedisReply;
      error?: string;
    } | null;
    if (!res.ok || !body || body.error !== undefined) {
      throw new RedisError(`Redis REST request failed (${res.status})`);
    }
    return body.result ?? null;
  }
}

/** Builds the adapter for RATE_LIMIT_REDIS_URL. */
export function createRedis(url: string, token: string | undefined): RedisCommander {
  const parsed = new URL(url);
  if (parsed.protocol === "https:") {
    if (!token) throw new RedisError("RATE_LIMIT_REDIS_TOKEN is required for a REST URL");
    return new RestRedis(url, token);
  }
  return new SocketRedis(parsed);
}
