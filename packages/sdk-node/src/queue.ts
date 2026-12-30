import { LEVELS } from "./types.js";
import type { EncodedEvent } from "./normalize.js";
export class BoundedQueue {
  entries: EncodedEvent[] = [];
  bytes = 0;
  constructor(
    readonly maxEvents: number,
    readonly maxBytes: number,
  ) {}
  get length() {
    return this.entries.length;
  }
  add(
    entry: EncodedEvent,
    protectedIds: ReadonlySet<string> = new Set(),
  ): number {
    if (entry.bytes > this.maxBytes) return 1;
    const priority = LEVELS.indexOf(entry.event.level);
    const victims: EncodedEvent[] = [];
    let remainingCount = this.length;
    let remainingBytes = this.bytes;
    if (
      remainingCount >= this.maxEvents ||
      remainingBytes + entry.bytes > this.maxBytes
    ) {
      for (let rank = 0; rank <= priority; rank++) {
        for (const candidate of this.entries) {
          if (
            remainingCount < this.maxEvents &&
            remainingBytes + entry.bytes <= this.maxBytes
          )
            break;
          if (
            !protectedIds.has(candidate.event.eventId) &&
            LEVELS.indexOf(candidate.event.level) === rank
          ) {
            victims.push(candidate);
            remainingCount--;
            remainingBytes -= candidate.bytes;
          }
        }
        if (
          remainingCount < this.maxEvents &&
          remainingBytes + entry.bytes <= this.maxBytes
        )
          break;
      }
      if (
        remainingCount >= this.maxEvents ||
        remainingBytes + entry.bytes > this.maxBytes
      )
        return 1;
      this.remove(new Set(victims.map((v) => v.event.eventId)));
    }
    this.entries.push(entry);
    this.bytes += entry.bytes;
    return victims.length;
  }
  remove(ids: Set<string>) {
    this.entries = this.entries.filter((entry) => {
      if (ids.has(entry.event.eventId)) {
        this.bytes -= entry.bytes;
        return false;
      }
      return true;
    });
  }
}
export function batchOf(
  entries: EncodedEvent[],
  count: number,
  limit: number,
): EncodedEvent[] {
  let bytes = Buffer.byteLength('{"logs":[]}');
  const batch: EncodedEvent[] = [];
  for (const entry of entries) {
    const next = entry.bytes + (batch.length ? 1 : 0);
    if (batch.length >= count || bytes + next > limit) break;
    batch.push(entry);
    bytes += next;
  }
  return batch;
}
