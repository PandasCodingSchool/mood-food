import { Controller, Delete, Get, Module, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.types.js';
import { fail } from '../common/http.js';
import { FlagsService } from '../flags/flags.service.js';
import { IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { SignalsModule } from '../signals/signals.module.js';
import { SignalsService } from '../signals/signals.service.js';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM').optional();
/** Code-only reads over the person's episodes and check-ins (no model calls). */
const READ_TIMEOUT_MS = 10_000;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'day must be YYYY-MM-DD');

/**
 * Your Food (PRD §5.2, flag `your_food`) and the Mood & Food journal (§5.1, flag `mood_journal`): the signed-in
 * user's own picture of how they eat. Deleting check-ins removes the `mood_checkin` signals for real and sends a
 * `mood_delete` signal (no mood data in it) so the learner drops its copy too.
 */
@Controller('your-food')
export class YourFoodController {
  constructor(
    private readonly flags: FlagsService,
    private readonly intelligence: IntelligenceService,
    private readonly signals: SignalsService,
    private readonly analytics: AnalyticsService,
  ) {}

  private async gate(flag: 'your_food' | 'mood_journal', userId: string) {
    if (!(await this.flags.isOn(flag, userId))) fail(404, 'This is not available yet.');
  }

  private async read<T>(path: string): Promise<T> {
    try {
      return await this.intelligence.json<T>('GET', path, { timeoutMs: READ_TIMEOUT_MS, sync: true });
    } catch (err) {
      if (err instanceof UpstreamError) fail(503, 'Your food is unavailable right now.');
      throw err;
    }
  }

  @Get()
  async summary(@CurrentUser() user: AuthUser, @Query('month', { schema: month }) m?: string, @Query('spend') spend?: string) {
    await this.gate('your_food', user.id);
    const q = new URLSearchParams({ ...(m ? { month: m } : {}), ...(spend === 'true' ? { spend: 'true' } : {}) }).toString();
    const out = await this.read<{ month: string; has_data?: boolean }>(`/api/your-food/${encodeURIComponent(user.id)}${q ? `?${q}` : ''}`);
    await this.analytics.track('your_food_viewed', user.id, { month: out.month, has_data: !!out.has_data });
    return out;
  }

  @Get('journal')
  async journal(@CurrentUser() user: AuthUser, @Query('month', { schema: month }) m?: string) {
    await this.gate('mood_journal', user.id);
    return this.readJournal(user.id, m);
  }

  @Delete('journal/:day')
  async deleteDay(@CurrentUser() user: AuthUser, @Param('day', { schema: day }) d: string) {
    await this.gate('mood_journal', user.id);
    const removed = await this.signals.deleteMoodCheckins(user.id, d);
    await this.signals.append(user.id, [{ type: 'mood_delete', payload: { day: d }, context: { source: 'mood_journal' } }]);
    await this.analytics.track('mood_day_deleted', user.id, { removed });
    return this.readJournal(user.id, d.slice(0, 7));
  }

  @Delete('journal')
  async deleteAll(@CurrentUser() user: AuthUser) {
    await this.gate('mood_journal', user.id);
    const removed = await this.signals.deleteMoodCheckins(user.id);
    await this.signals.append(user.id, [{ type: 'mood_delete', payload: { all: true }, context: { source: 'mood_journal' } }]);
    await this.analytics.track('mood_history_deleted', user.id, { removed });
    return this.readJournal(user.id);
  }

  private async readJournal(userId: string, m?: string) {
    const out = await this.read<{ month: string; days?: unknown[]; patterns?: unknown[] }>(
      `/api/your-food/${encodeURIComponent(userId)}/journal${m ? `?month=${m}` : ''}`);
    await this.analytics.track('journal_viewed', userId, { month: out.month, days: out.days?.length ?? 0, patterns: out.patterns?.length ?? 0 });
    return out;
  }
}

@Module({ imports: [SignalsModule], controllers: [YourFoodController] })
export class YourFoodModule {}
