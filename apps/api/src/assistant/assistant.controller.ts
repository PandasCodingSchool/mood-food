import { Body, Controller, Inject, Module, Post } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.types.js';
import { fail } from '../common/http.js';
import { RateLimit } from '../common/rate-limit.js';
import { DB, type Database } from '../core/tokens.js';
import { userPreferences } from '../db/schema.js';
import { IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { SwiggyModule } from '../swiggy/swiggy.module.js';
import { SwiggyTokensService } from '../swiggy/swiggy-tokens.service.js';

const text = z.string().trim().max(120).nullish();
export const askBody = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(1000) })).min(1).max(16)
    .refine((m) => m[m.length - 1].role === 'user', 'The last message must be from you.'),
  addressId: z.string().trim().min(1).max(255).nullish(),
  /** Where they asked from (names only, for context). */
  screen: z.object({ restaurantName: text, dishName: text, query: text }).nullish(),
});

/** Two searches on live Swiggy plus two small model calls. */
const ASSISTANT_TIMEOUT_MS = 35_000;

/**
 * Ask MoodFood, global: a food chat that finds real dishes and restaurants near the person's delivery address. The
 * intelligence service runs it; this owns identity and sends their food limits and Swiggy token. Stateless: the app
 * sends the last few turns.
 */
@Controller('assistant')
export class AssistantController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly intelligence: IntelligenceService,
    private readonly tokens: SwiggyTokensService,
    private readonly analytics: AnalyticsService,
  ) {}

  @RateLimit('ai')
  @Post()
  async ask(@CurrentUser() user: AuthUser, @Body({ schema: askBody }) body: z.infer<typeof askBody>) {
    const [[prefs], swiggyToken] = await Promise.all([
      this.db.select({ diets: userPreferences.diets, allergies: userPreferences.allergies }).from(userPreferences).where(eq(userPreferences.userId, user.id)),
      this.tokens.activeToken(user.id),
    ]);
    try {
      const out = await this.intelligence.json<{ success?: boolean; method?: string; dishes?: unknown[]; restaurants?: unknown[]; token_rejected?: boolean }>(
        'POST', '/api/assistant', {
          body: {
            user_id: user.id,
            messages: body.messages,
            address_id: body.addressId ?? null,
            preferences: { dietary_restrictions: prefs?.diets ?? [], allergies: prefs?.allergies ?? [] },
            screen: body.screen ? { restaurant_name: body.screen.restaurantName ?? null, dish_name: body.screen.dishName ?? null, query: body.screen.query ?? null } : null,
          },
          swiggyToken, timeoutMs: ASSISTANT_TIMEOUT_MS, sync: true,
        });
      // Swiggy refused their token: drop the link so the app asks them to reconnect (as the proxy does).
      if (out.token_rejected && swiggyToken) await this.tokens.discardRejected(user.id, swiggyToken).catch(() => undefined);
      await this.analytics.track('assistant_message_sent', user.id, {
        method: out.method ?? null, dishes: out.dishes?.length ?? 0, restaurants: out.restaurants?.length ?? 0, from: body.screen?.restaurantName ? 'restaurant' : 'global',
      });
      return out;
    } catch (err) {
      if (err instanceof UpstreamError) fail(503, "MoodFood can't answer right now. Try again in a moment.");
      throw err;
    }
  }
}

@Module({ imports: [SwiggyModule], controllers: [AssistantController] })
export class AssistantModule {}
