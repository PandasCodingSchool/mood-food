import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SignalsModule } from '../signals/signals.module.js';
import { SwiggyModule } from '../swiggy/swiggy.module.js';
import { ConsentsController } from './consents.controller.js';
import { ExportController } from './export.controller.js';
import { HistoryController } from './history.controller.js';
import { PreferencesController } from './preferences.controller.js';
import { UserPurgeService } from './user-purge.service.js';
import { UsersController } from './users.controller.js';

@Module({
  imports: [SwiggyModule, NotificationsModule, SignalsModule],
  controllers: [UsersController, PreferencesController, HistoryController, ConsentsController, ExportController],
  providers: [UserPurgeService],
})
export class ProfileModule {}
