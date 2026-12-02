import { Controller, Get, Inject } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.types.js';
import { DB, type Database } from '../core/tokens.js';
import { signals, userConsents, users } from '../db/schema.js';
import { IntelligenceService } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { consentState } from './consents.controller.js';

/** Builds the memory, episodes and check-ins from the user's whole history: give it room. */
const EXPORT_TIMEOUT_MS = 20_000;

/**
 * Data export (food-memory PRD §9): everything we keep about the signed-in user, as JSON. Not behind a flag —
 * getting your data out is a right, not a feature. If the intelligence service is down the API's own data still
 * comes back, with `food_memory: null`.
 */
@Controller('user/me/export')
export class ExportController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly intelligence: IntelligenceService,
    private readonly analytics: AnalyticsService,
  ) {}

  @Get()
  async export(@CurrentUser() user: AuthUser) {
    const [profile] = await this.db
      .select({ id: users.id, name: users.name, email: users.email, phone: users.phone, isGuest: users.isGuest, createdAt: users.createdAt })
      .from(users).where(eq(users.id, user.id));
    const consents = consentState(await this.db.select().from(userConsents).where(eq(userConsents.userId, user.id)));
    const log = await this.db.select({ type: signals.type, payload: signals.payload, context: signals.context, createdAt: signals.createdAt })
      .from(signals).where(eq(signals.userId, user.id)).orderBy(asc(signals.id));
    const memory = await this.intelligence
      .json<Record<string, unknown>>('GET', `/api/memory/${encodeURIComponent(user.id)}/export`, { timeoutMs: EXPORT_TIMEOUT_MS, sync: true })
      .catch(() => null);
    await this.analytics.track('data_exported', user.id, { signals: log.length, food_memory: !!memory });
    return { exported_at: new Date().toISOString(), profile, consents, signals: log, food_memory: memory ?? null };
  }
}
