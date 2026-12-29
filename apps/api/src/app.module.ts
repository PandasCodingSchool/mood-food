import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { BrainModule } from './brain/brain.module.js';
import { HttpErrorFilter } from './common/http.js';
import { RateLimitGuard } from './common/rate-limit.js';
import { CoreModule } from './core/core.module.js';
import { DiyModule } from './diy/diy.module.js';
import { IntelligenceModule } from './intelligence/intelligence.service.js';
import { KitchenCircleModule } from './kitchen-circle/kitchen-circle.module.js';
import { MiscModule } from './misc/misc.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { RecommendationsModule } from './recommendations/recommendations.module.js';
import { GamesModule } from './games/games.module.js';
import { SignalsModule } from './signals/signals.module.js';
import { SocialModule } from './social/social.module.js';
import { SwiggyModule } from './swiggy/swiggy.module.js';
import { RequestContextInterceptor } from './common/request-context.js';
import { FlagsModule } from './flags/flags.controller.js';
import { MemoryModule } from './memory/memory.controller.js';
import { AssistantModule } from './assistant/assistant.controller.js';
import { HaldiModule } from './haldi/haldi.controller.js';
import { YourFoodModule } from './your-food/your-food.controller.js';
import { NudgesModule } from './nudges/nudges.controller.js';

@Module({
  imports: [
    CoreModule,
    IntelligenceModule,
    KitchenCircleModule,
    AuthModule,
    ProfileModule,
    NotificationsModule,
    SignalsModule,
    RecommendationsModule,
    GamesModule,
    BrainModule,
    SwiggyModule,
    SocialModule,
    DiyModule,
    MiscModule,
    FlagsModule,
    MemoryModule,
    HaldiModule,
    AssistantModule,
    YourFoodModule,
    NudgesModule,
  ],
  providers: [
    // Order matters: rate-limit before auth so floods never reach the session lookup.
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: APP_INTERCEPTOR, useClass: RequestContextInterceptor },
  ],
})
export class AppModule {}
