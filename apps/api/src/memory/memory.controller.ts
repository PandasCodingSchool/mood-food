import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.types.js';
import { fail } from '../common/http.js';
import { FlagsService } from '../flags/flags.service.js';
import { IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { SignalsModule } from '../signals/signals.module.js';
import { SignalsService } from '../signals/signals.service.js';

/** kind:subject, as the memory curator writes them (e.g. `loves:rajma chawal`). */
const factId = z.string().regex(/^[a-z_]+:[^/]{1,120}$/, 'Unknown memory');
const correctBody = z.object({ statement: z.string().trim().min(2).max(120) });
const householdBody = z.object({ ok: z.boolean() });
const pauseBody = z.object({ paused: z.boolean() });
/** Curation may run the agent once (then it's cached), so allow more than a plain read. */
const MEMORY_TIMEOUT_MS = 20_000;

/**
 * The signed-in user's food memory (PRD §13A): what the memory curator keeps, and the user's corrections.
 * Behind the `memory_facts` flag. Edits are `memory_edit` signals, so they are audited and survive a replay.
 */
@Controller('memory')
export class MemoryController {
  constructor(
    private readonly flags: FlagsService,
    private readonly intelligence: IntelligenceService,
    private readonly signals: SignalsService,
    private readonly analytics: AnalyticsService,
  ) {}

  private async gate(userId: string) {
    if (!(await this.flags.isOn('memory_facts', userId))) fail(404, 'Food memory is not available yet.');
  }

  private async read(userId: string, refresh = false) {
    try {
      const out = await this.intelligence.json<{ facts: unknown[]; method?: string; cached?: boolean; paused?: boolean }>(
        'GET', `/api/memory/${encodeURIComponent(userId)}${refresh ? '?refresh=true' : ''}`, { timeoutMs: MEMORY_TIMEOUT_MS, sync: true },
      );
      return { facts: out.facts, paused: !!out.paused };
    } catch (err) {
      if (err instanceof UpstreamError) fail(503, 'Your food memory is unavailable right now.');
      throw err;
    }
  }

  @Get()
  async get(@CurrentUser() user: AuthUser, @Query('refresh') refresh?: string) {
    await this.gate(user.id);
    const out = await this.read(user.id, refresh === 'true');
    await this.analytics.track('memory_viewed', user.id, { facts: out.facts.length });
    return out;
  }

  @Patch('facts/:id')
  async correct(@CurrentUser() user: AuthUser, @Param('id', { schema: factId }) id: string, @Body({ schema: correctBody }) body: z.infer<typeof correctBody>) {
    await this.gate(user.id);
    await this.signals.append(user.id, [{ type: 'memory_edit', payload: { fact_id: id, action: 'correct', statement: body.statement }, context: { source: 'memory_settings' } }]);
    await this.analytics.track('memory_fact_corrected', user.id, { kind: id.split(':')[0] });
    return this.read(user.id);
  }

  @Delete('facts/:id')
  async forget(@CurrentUser() user: AuthUser, @Param('id', { schema: factId }) id: string) {
    await this.gate(user.id);
    await this.signals.append(user.id, [{ type: 'memory_edit', payload: { fact_id: id, action: 'delete' }, context: { source: 'memory_settings' } }]);
    await this.analytics.track('memory_fact_deleted', user.id, { kind: id.split(':')[0] });
    return this.read(user.id);
  }

  /** Keep one memory out of the household chat (or let it back in). */
  @Post('facts/:id/household')
  async household(@CurrentUser() user: AuthUser, @Param('id', { schema: factId }) id: string, @Body({ schema: householdBody }) body: z.infer<typeof householdBody>) {
    await this.gate(user.id);
    await this.edit(user.id, { fact_id: id, action: body.ok ? 'household_on' : 'household_off' });
    await this.analytics.track('memory_household_changed', user.id, { kind: id.split(':')[0], ok: body.ok });
    return this.read(user.id);
  }

  /** Pause memory: nothing is used or learned until it is resumed. */
  @Post('pause')
  async pause(@CurrentUser() user: AuthUser, @Body({ schema: pauseBody }) body: z.infer<typeof pauseBody>) {
    await this.gate(user.id);
    await this.edit(user.id, { action: body.paused ? 'pause' : 'resume' });
    await this.analytics.track(body.paused ? 'memory_paused' : 'memory_resumed', user.id, {});
    return this.read(user.id);
  }

  /** Forget everything remembered so far, for good. */
  @Delete()
  async forgetAll(@CurrentUser() user: AuthUser) {
    await this.gate(user.id);
    await this.edit(user.id, { action: 'forget_all' });
    await this.analytics.track('memory_forgotten_all', user.id, {});
    return this.read(user.id);
  }

  private edit(userId: string, payload: Record<string, unknown>) {
    return this.signals.append(userId, [{ type: 'memory_edit', payload, context: { source: 'memory_settings' } }]);
  }
}

@Module({ imports: [SignalsModule], controllers: [MemoryController] })
export class MemoryModule {}
