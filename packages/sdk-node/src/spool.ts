import { promises as fs, constants } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import type { Config } from "./config.js";
import type { EncodedEvent } from "./normalize.js";
import { LEVELS, type LogEvent } from "./types.js";
const FILE_PATTERN = /^[0-9a-f-]{36}\.json$/i;
const MAX_FILES = 20_000;
function code(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code;
}
function pidAlive(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return code(e) !== "ESRCH";
  }
}
async function secureDirectory(path: string) {
  await fs.mkdir(path, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (typeof process.getuid === "function" &&
      (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))
  )
    throw new Error(
      "Spool directory must be private and owned by the process user",
    );
}
export class DiskSpool {
  readonly path: string;
  private readonly lock: string;
  private files = new Map<string, number>();
  private acquired = false;
  bytes = 0;
  corrupt = 0;
  constructor(private config: Config) {
    const scope = createHash("sha256")
      .update(
        JSON.stringify([
          config.endpoint,
          config.apiKey,
          config.service,
          config.environment,
          config.instanceId ?? "default",
        ]),
      )
      .digest("hex");
    this.path = join(config.diskBuffer.directory, scope);
    this.lock = join(this.path, ".owner");
  }
  get length() {
    return this.files.size;
  }
  async open() {
    await secureDirectory(this.config.diskBuffer.directory);
    await secureDirectory(this.path);
    const take = () =>
      fs.writeFile(this.lock, JSON.stringify({ pid: process.pid }), {
        flag: "wx",
        mode: 0o600,
      });
    try {
      await take();
      this.acquired = true;
    } catch (e) {
      if (code(e) !== "EEXIST") throw e;
      const guard = join(this.path, ".recovery");
      await fs.mkdir(guard, { mode: 0o700 });
      try {
        const stat = await fs.lstat(this.lock);
        if (!stat.isFile() || stat.size > 128)
          throw new Error("Spool lock invalid");
        const owner = JSON.parse(await fs.readFile(this.lock, "utf8")) as {
          pid: number;
        };
        if (pidAlive(owner.pid)) throw new Error("Spool in use");
        await fs.unlink(this.lock);
        await take();
        this.acquired = true;
      } finally {
        await fs.rmdir(guard).catch(() => {});
      }
    }
    try {
      const dir = await fs.opendir(this.path);
      for await (const entry of dir) {
        if (entry.isFile() && /^\.[0-9a-f-]{36}\.tmp$/i.test(entry.name)) {
          await fs.unlink(join(this.path, entry.name));
          this.corrupt++;
          continue;
        }
        if (!entry.isFile() || !FILE_PATTERN.test(entry.name)) continue;
        if (this.files.size >= MAX_FILES)
          throw new Error("Spool file count limit exceeded");
        const stat = await fs.lstat(join(this.path, entry.name));
        if (stat.size > this.config.maxEventBytes || stat.size <= 0) {
          this.corrupt++;
          await fs.unlink(join(this.path, entry.name));
          continue;
        }
        this.files.set(entry.name, stat.size);
        this.bytes += stat.size;
      }
      if (this.bytes > this.config.diskBuffer.maxBytes)
        throw new Error(
          "Spool exceeds configured size; increase limit or clear manually",
        );
    } catch (e) {
      await this.close();
      throw e;
    }
  }
  async add(entry: EncodedEvent): Promise<boolean> {
    if (!this.acquired) return false;
    const name = entry.event.eventId + ".json";
    if (this.files.has(name)) return true;
    if (
      this.bytes + entry.bytes > this.config.diskBuffer.maxBytes ||
      this.files.size >= MAX_FILES
    )
      return false;
    const temp = join(this.path, "." + randomUUID() + ".tmp");
    try {
      await fs.writeFile(temp, entry.json, { flag: "wx", mode: 0o600 });
      await fs.rename(temp, join(this.path, name));
      this.files.set(name, entry.bytes);
      this.bytes += entry.bytes;
      return true;
    } catch (e) {
      await fs.unlink(temp).catch(() => {});
      throw e;
    }
  }
  async peek(count: number, maxBytes: number): Promise<EncodedEvent[]> {
    const out: EncodedEvent[] = [];
    let bytes = 11;
    for (const [name, size] of this.files) {
      if (out.length >= count || bytes + size + (out.length ? 1 : 0) > maxBytes)
        break;
      let json: string;
      try {
        const f = await fs.open(
          join(this.path, name),
          constants.O_RDONLY | constants.O_NOFOLLOW,
        );
        try {
          const stat = await f.stat();
          if (
            !stat.isFile() ||
            stat.size !== size ||
            stat.size > this.config.maxEventBytes
          )
            throw new Error("Invalid file");
          json = await f.readFile("utf8");
        } finally {
          await f.close();
        }
        const event = JSON.parse(json) as LogEvent;
        if (
          !event ||
          event.schemaVersion !== 1 ||
          event.eventId + ".json" !== name ||
          typeof event.message !== "string" ||
          !LEVELS.includes(event.level) ||
          event.service !== this.config.service ||
          event.environment !== this.config.environment
        )
          throw new Error("Invalid event");
        out.push({ event, json, bytes: size });
        bytes += size + (out.length > 1 ? 1 : 0);
      } catch {
        this.corrupt++;
        await this.remove([name]);
      }
    }
    return out;
  }
  async ack(ids: Set<string>) {
    await this.remove([...ids].map((id) => id + ".json"));
  }
  private async remove(names: string[]) {
    for (const name of names) {
      const size = this.files.get(name);
      if (size === undefined) continue;
      await fs.unlink(join(this.path, name)).catch((e) => {
        if (code(e) !== "ENOENT") throw e;
      });
      this.files.delete(name);
      this.bytes -= size;
    }
  }
  async close() {
    if (this.acquired) {
      this.acquired = false;
      await fs.unlink(this.lock).catch(() => {});
    }
  }
}
