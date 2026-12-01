import { Global, Module } from '@nestjs/common';
import { AdminPageController, AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';
import { ContextController } from './context.controller.js';
import { HealthController } from './health.controller.js';
import { MetricsController } from './metrics.controller.js';

@Global()
@Module({
  controllers: [HealthController, ContextController, AnalyticsController, AdminPageController, MetricsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class MiscModule {}
