import { Body, Controller, Delete, Get, Module, Param, Patch, Query } from '@nestjs/common';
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
      const out = await this.intelligence.json<{ facts: unknown[]; method?: string; cached?: boolean }>(
        'GET', `/api/memory/${encodeURIComponent(userId)}${refresh ? '?refresh=true' : ''}`, { timeoutMs: MEMORY_TIMEOUT_MS, sync: true },
      );
      return { facts: out.facts };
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
}

@Module({ imports: [SignalsModule], controllers: [MemoryController] })
export class MemoryModule {}
