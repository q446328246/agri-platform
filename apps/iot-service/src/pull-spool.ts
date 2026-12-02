import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { PullPoint } from "./pull-adapter.js";

export interface PullSpoolEntry {
  point: PullPoint;
  deviceId: string;
}

export interface PullSpool {
  readonly size: number;
  enqueue(entries: PullSpoolEntry[]): number;
  peek(): PullSpoolEntry | undefined;
  removeHead(): void;
  persist(): void;
}

export class MemoryPullSpool implements PullSpool {
  private readonly entries: PullSpoolEntry[] = [];

  constructor(private readonly capacity: number) {}

  get size(): number {
    return this.entries.length;
  }

  enqueue(entries: PullSpoolEntry[]): number {
    this.entries.push(...entries);
    const dropped = Math.max(0, this.entries.length - this.capacity);
    if (dropped > 0) this.entries.splice(0, dropped);
    return dropped;
  }

  peek(): PullSpoolEntry | undefined {
    return this.entries[0];
  }

  removeHead(): void {
    this.entries.shift();
  }

  persist(): void {}
}

export class FilePullSpool implements PullSpool {
  private readonly entries: PullSpoolEntry[];
  private readonly filePath: string;

  constructor(filePath: string, private readonly capacity: number) {
    this.filePath = path.resolve(filePath);
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.entries = existsSync(this.filePath)
      ? JSON.parse(readFileSync(this.filePath, "utf8")) as PullSpoolEntry[]
      : [];
    if (!Array.isArray(this.entries)) throw new Error(`本地遥测缓存格式非法: ${this.filePath}`);
    if (this.entries.length > this.capacity) {
      this.entries.splice(0, this.entries.length - this.capacity);
      this.persist();
    }
  }

  get size(): number {
    return this.entries.length;
  }

  enqueue(entries: PullSpoolEntry[]): number {
    this.entries.push(...entries);
    const dropped = Math.max(0, this.entries.length - this.capacity);
    if (dropped > 0) this.entries.splice(0, dropped);
    if (entries.length > 0 || dropped > 0) this.persist();
    return dropped;
  }

  peek(): PullSpoolEntry | undefined {
    return this.entries[0];
  }

  removeHead(): void {
    this.entries.shift();
  }

  persist(): void {
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    const descriptor = openSync(temporaryPath, "w", 0o600);
    try {
      writeFileSync(descriptor, JSON.stringify(this.entries));
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    renameSync(temporaryPath, this.filePath);
  }
}
