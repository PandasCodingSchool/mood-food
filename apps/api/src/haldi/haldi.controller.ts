import { Body, Controller, Inject, Module, Post } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.types.js';
import { fail } from '../common/http.js';
import { DB, type Database } from '../core/tokens.js';
import { userPreferences } from '../db/schema.js';
import { FlagsService } from '../flags/flags.service.js';
import { IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { SignalsModule } from '../signals/signals.module.js';
import { SignalsService } from '../signals/signals.service.js';

const chatBody = z.object({
  message: z.string().trim().min(1).max(1000),
  recent: z.array(z.object({ role: z.enum(['user', 'haldi']), text: z.string().max(1000) })).max(12).default([]),
});
/** A spoken message: base64 audio from the app's recorder (the same limits as KitchenCircle's voice notes). */
const voiceBody = z.object({
  audio: z.string().min(16).max(8_000_000),
  mimeType: z.string().trim().regex(/^audio\/[a-z0-9.+-]+(;.*)?$/i).max(80),
  seconds: z.number().min(0).max(120).optional(),
  recent: chatBody.shape.recent,
});
/** Words the transcriber should expect (dish and cuisine names people say to Haldi). */
export const VOICE_HINTS = ['Haldi', 'hummus', 'shawarma', 'falafel', 'tabbouleh', 'fattoush', 'biryani', 'paneer', 'dosa', 'idli',
  'momos', 'chole bhature', 'rajma chawal', 'dal makhani', 'pav bhaji', 'butter chicken', 'kathi roll', 'thali', 'khichdi',
  'Middle Eastern', 'Lebanese', 'South Indian', 'North Indian', 'Indo-Chinese', 'Mediterranean', 'Thai', 'Korean', 'Japanese', 'Mexican'];

/** An action Haldi proposed and the person tapped to confirm (PRD §5.4 tools). */
const actionBody = z.discriminatedUnion('type', [
  z.object({ type: z.literal('remember'), statement: z.string().trim().min(2).max(120) }),
  z.object({ type: z.literal('forget'), fact_id: z.string().regex(/^[a-z_]+:[^/]{1,120}$/) }),
  z.object({ type: z.literal('log_meal'), dish: z.string().trim().min(1).max(80), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), where: z.enum(['home', 'out']) }),
]);

/** Today or yesterday in IST: Haldi only logs meals that recent. */
export function recentDays(now = new Date()): string[] {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  const today = ist.toISOString().slice(0, 10);
  const yesterday = new Date(ist.getTime() - 86_400_000).toISOString().slice(0, 10);
  return [today, yesterday];
}

/** Tonight's picks (cached) plus one cheap-model call. */
const HALDI_TIMEOUT_MS = 30_000;

/**
 * Personal Haldi in MoodFood (food-memory PRD §5.4): the person's own food agent. Private: it may use their whole
 * food memory. Behind the `haldi_personal` flag. Stateless: the app sends the last few turns.
 */
@Controller('haldi')
export class HaldiController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly flags: FlagsService,
    private readonly intelligence: IntelligenceService,
    private readonly analytics: AnalyticsService,
    private readonly signals: SignalsService,
  ) {}

  @Post()
  async chat(@CurrentUser() user: AuthUser, @Body({ schema: chatBody }) body: z.infer<typeof chatBody>) {
    if (!(await this.flags.isOn('haldi_personal', user.id))) fail(404, 'Haldi is not available here yet.');
    return this.answer(user.id, body.message, body.recent, 'text');
  }

  /** Voice in: transcribe (food words as hints), then answer exactly like a typed message; the transcript comes back too. */
  @Post('voice')
  async voice(@CurrentUser() user: AuthUser, @Body({ schema: voiceBody }) body: z.infer<typeof voiceBody>) {
    if (!(await this.flags.isOn('haldi_personal', user.id))) fail(404, 'Haldi is not available here yet.');
    let heard: { text?: string } | null = null;
    try {
      heard = await this.intelligence.json<{ text?: string }>('POST', '/api/kitchen-circle/chat/transcribe', {
        timeoutMs: 30_000, body: { audio_base64: body.audio, mime_type: body.mimeType, hints: VOICE_HINTS, seconds: body.seconds },
      });
    } catch (err) {
      if (err instanceof UpstreamError) fail(503, "Couldn't hear that. Try again, or type it.");
      throw err;
    }
    const transcript = (heard?.text ?? '').trim();
    if (!transcript) fail(422, "Couldn't make that out. Try again, or type it.");
    return { transcript, ...(await this.answer(user.id, transcript.slice(0, 1000), body.recent, 'voice')) };
  }

  private async answer(userId: string, message: string, recent: z.infer<typeof chatBody>['recent'], via: 'text' | 'voice') {
    const [prefs] = await this.db.select({ diets: userPreferences.diets, allergies: userPreferences.allergies })
      .from(userPreferences).where(eq(userPreferences.userId, userId));
    try {
      const out = await this.intelligence.json<{ method?: string; recommendations?: unknown[]; game?: unknown; searched?: unknown[] }>('POST', '/api/haldi/personal', {
        body: { user_id: userId, message, recent, preferences: { dietary_restrictions: prefs?.diets ?? [], allergies: prefs?.allergies ?? [] } },
        timeoutMs: HALDI_TIMEOUT_MS, sync: true,
      });
      await this.analytics.track('haldi_message_sent', userId, {
        surface: 'personal', via, method: out.method ?? null, picks: out.recommendations?.length ?? 0, game: !!out.game, searched: out.searched?.length ?? 0,
      });
      return out;
    } catch (err) {
      if (err instanceof UpstreamError) fail(503, "Haldi can't answer right now. Try again in a moment.");
      throw err;
    }
  }

  /** Apply an action the person confirmed: remember / forget are memory edits, a logged meal is a `meal_logged` signal. */
  @Post('actions')
  async act(@CurrentUser() user: AuthUser, @Body({ schema: actionBody }) body: z.infer<typeof actionBody>) {
    if (!(await this.flags.isOn('haldi_personal', user.id))) fail(404, 'Haldi is not available here yet.');
    const context = { source: 'haldi' };
    if (body.type === 'remember') {
      await this.signals.append(user.id, [{ type: 'memory_edit', payload: { action: 'remember', statement: body.statement }, context }]);
    } else if (body.type === 'forget') {
      await this.signals.append(user.id, [{ type: 'memory_edit', payload: { action: 'delete', fact_id: body.fact_id }, context }]);
    } else {
      if (!recentDays().includes(body.day)) fail(400, 'Haldi can log meals from today or yesterday.');
      await this.signals.append(user.id, [{ type: 'meal_logged', payload: { dish: body.dish, day: body.day, where: body.where }, context }]);
    }
    await this.analytics.track('haldi_action_applied', user.id, { type: body.type });
    return { ok: true };
  }
}

@Module({ imports: [SignalsModule], controllers: [HaldiController] })
export class HaldiModule {}
