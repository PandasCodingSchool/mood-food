import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Env } from '../config/env.js';
import { DB, type Database, ENV } from '../core/tokens.js';
import { featureFlags } from '../db/schema.js';

export type Flag = typeof featureFlags.$inferSelect;

const CACHE_MS = 30_000;

/** A user's stable 0–99 bucket for one flag (different flags roll out to different users). */
export function bucket(key: string, userId: string): number {
  return createHash('sha256').update(`${key}:${userId}`).digest().readUInt32BE(0) % 100;
}

/** On when enabled, not killed, and the user is allow-listed or inside the rollout. Signed-out: only at 100%. */
export function evaluate(flag: Flag | undefined, userId: string | null, killed: ReadonlySet<string> = new Set()): boolean {
  if (!flag || !flag.enabled || killed.has(flag.key)) return false;
  if (userId && flag.allowUserIds.includes(userId)) return true;
  if (flag.rolloutPercent >= 100) return true;
  return !!userId && bucket(flag.key, userId) < flag.rolloutPercent;
}

/** Product feature flags from Postgres (`feature_flags`), cached briefly; env FLAGS_KILL is the no-database kill switch. */
@Injectable()
export class FlagsService {
  private readonly log = new Logger('Flags');
  private cache: { at: number; flags: Map<string, Flag> } | null = null;
  private readonly killed: ReadonlySet<string>;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) env: Env,
  ) {
    this.killed = new Set(env.FLAGS_KILL.split(',').map((k) => k.trim()).filter(Boolean));
  }

  private async all(): Promise<Map<string, Flag>> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.flags;
    try {
      const rows = await this.db.select().from(featureFlags);
      this.cache = { at: Date.now(), flags: new Map(rows.map((r) => [r.key, r])) };
    } catch (err) {
      // Keep serving the last known flags; with none, everything is off.
      this.log.warn(`flag load failed: ${(err as Error).message}`);
      if (!this.cache) return new Map();
    }
    return this.cache!.flags;
  }

  async isOn(key: string, userId: string | null): Promise<boolean> {
    return evaluate((await this.all()).get(key), userId, this.killed);
  }

  /** The flags the app may read, evaluated for this user. */
  async forClient(userId: string | null): Promise<Record<string, boolean>> {
    const flags = [...(await this.all()).values()].filter((f) => f.clientVisible);
    return Object.fromEntries(flags.map((f) => [f.key, evaluate(f, userId, this.killed)]));
  }

  async list(): Promise<Flag[]> {
    this.cache = null;
    return [...(await this.all()).values()].sort((a, b) => a.key.localeCompare(b.key));
  }

  async update(key: string, patch: Partial<Pick<Flag, 'description' | 'enabled' | 'rolloutPercent' | 'allowUserIds' | 'clientVisible'>>) {
    const [row] = await this.db.insert(featureFlags).values({ key, ...patch })
      .onConflictDoUpdate({ target: featureFlags.key, set: { ...patch, updatedAt: new Date() } }).returning();
    this.cache = null;
    return row;
  }

  async remove(key: string) {
    await this.db.delete(featureFlags).where(eq(featureFlags.key, key));
    this.cache = null;
  }
}
