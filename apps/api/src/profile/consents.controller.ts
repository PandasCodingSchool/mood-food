import { Body, Controller, Get, Inject, Put } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.types.js';
import { DB, type Database } from '../core/tokens.js';
import { userConsents } from '../db/schema.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { SignalsService } from '../signals/signals.service.js';

/** What the food memory may use (food-memory PRD §9). Unanswered scopes are `null`: not asked yet, so not used. */
export const CONSENT_SCOPES = ['orders', 'home_meals', 'mood', 'share_tastes_household'] as const;
export type ConsentScope = (typeof CONSENT_SCOPES)[number];

const consentBody = z
  .object(Object.fromEntries(CONSENT_SCOPES.map((s) => [s, z.boolean().optional()])) as Record<ConsentScope, z.ZodOptional<z.ZodBoolean>>)
  .strict()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'Send at least one consent scope');

export function consentState(rows: { scope: string; granted: boolean }[]): Record<ConsentScope, boolean | null> {
  return Object.fromEntries(CONSENT_SCOPES.map((s) => [s, rows.find((r) => r.scope === s)?.granted ?? null])) as Record<ConsentScope, boolean | null>;
}

/** The signed-in user's food-memory consents. Every change is kept as a `consent` signal (the audit trail). */
@Controller('user/me/consents')
export class ConsentsController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly signals: SignalsService,
    private readonly analytics: AnalyticsService,
  ) {}

  @Get()
  async get(@CurrentUser() user: AuthUser) {
    const rows = await this.db.select().from(userConsents).where(eq(userConsents.userId, user.id));
    return { consents: consentState(rows) };
  }

  @Put()
  async put(@CurrentUser() user: AuthUser, @Body({ schema: consentBody }) body: z.infer<typeof consentBody>) {
    const before = consentState(await this.db.select().from(userConsents).where(eq(userConsents.userId, user.id)));
    const changes = CONSENT_SCOPES.flatMap((scope) => (body[scope] === undefined || body[scope] === before[scope] ? [] : [{ scope, granted: body[scope]! }]));
    if (changes.length) {
      await this.db.insert(userConsents).values(changes.map((c) => ({ userId: user.id, ...c })))
        .onConflictDoUpdate({ target: [userConsents.userId, userConsents.scope], set: { granted: sql`excluded.granted`, updatedAt: new Date() } });
      await this.signals.append(user.id, changes.map((c) => ({ type: 'consent', payload: c, context: { source: 'consent_settings' } })));
      for (const c of changes) await this.analytics.track('consent_updated', user.id, c);
    }
    return this.get(user);
  }
}
