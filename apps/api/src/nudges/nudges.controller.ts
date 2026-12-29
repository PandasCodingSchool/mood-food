import { Body, Controller, Get, Module, Put } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { AuthUser } from '../auth/auth.types.js';
import { IntelligenceService } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SignalsModule } from '../signals/signals.module.js';
import { SignalsService } from '../signals/signals.service.js';
import { MealPushService } from './meal-push.service.js';
import { NudgesService } from './nudges.service.js';

const settingsBody = z.object({ muted: z.boolean() });

/** Mute or unmute Haldi's nudges. The choice is a `nudge_settings` signal (audited; the intelligence service obeys it). */
@Controller('nudges')
export class NudgesController {
  constructor(
    private readonly intelligence: IntelligenceService,
    private readonly signals: SignalsService,
    private readonly analytics: AnalyticsService,
  ) {}

  @Get('settings')
  async get(@CurrentUser() user: AuthUser) {
    const out = await this.intelligence
      .json<{ muted: boolean }>('GET', `/api/nudges/${encodeURIComponent(user.id)}/settings`, { timeoutMs: 5_000, sync: true })
      .catch(() => ({ muted: false }));
    return { muted: out.muted };
  }

  @Put('settings')
  async put(@CurrentUser() user: AuthUser, @Body({ schema: settingsBody }) body: z.infer<typeof settingsBody>) {
    await this.signals.append(user.id, [{ type: 'nudge_settings', payload: { muted: body.muted }, context: { source: 'settings' } }]);
    if (body.muted) await this.analytics.track('nudge_muted', user.id, {});
    return { muted: body.muted };
  }
}

@Module({ imports: [SignalsModule, NotificationsModule], controllers: [NudgesController], providers: [NudgesService, MealPushService] })
export class NudgesModule {}
