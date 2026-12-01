import { Body, Controller, Module, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.types.js';
import { fail } from '../common/http.js';
import { FlagsService } from '../flags/flags.service.js';
import { IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';

const chatBody = z.object({
  message: z.string().trim().min(1).max(1000),
  recent: z.array(z.object({ role: z.enum(['user', 'haldi']), text: z.string().max(1000) })).max(12).default([]),
});
/** Tonight's picks (cached) plus one cheap-model call. */
const HALDI_TIMEOUT_MS = 30_000;

/**
 * Personal Haldi in MoodFood (food-memory PRD §5.4): the person's own food agent. Private: it may use their whole
 * food memory. Behind the `haldi_personal` flag. Stateless: the app sends the last few turns.
 */
@Controller('haldi')
export class HaldiController {
  constructor(
    private readonly flags: FlagsService,
    private readonly intelligence: IntelligenceService,
    private readonly analytics: AnalyticsService,
  ) {}

  @Post()
  async chat(@CurrentUser() user: AuthUser, @Body({ schema: chatBody }) body: z.infer<typeof chatBody>) {
    if (!(await this.flags.isOn('haldi_personal', user.id))) fail(404, 'Haldi is not available here yet.');
    try {
      const out = await this.intelligence.json<{ method?: string; recommendations?: unknown[]; game?: unknown }>('POST', '/api/haldi/personal', {
        body: { user_id: user.id, message: body.message, recent: body.recent }, timeoutMs: HALDI_TIMEOUT_MS, sync: true,
      });
      await this.analytics.track('haldi_message_sent', user.id, {
        surface: 'personal', method: out.method ?? null, picks: out.recommendations?.length ?? 0, game: !!out.game,
      });
      return out;
    } catch (err) {
      if (err instanceof UpstreamError) fail(503, "Haldi can't answer right now. Try again in a moment.");
      throw err;
    }
  }
}

@Module({ controllers: [HaldiController] })
export class HaldiModule {}
