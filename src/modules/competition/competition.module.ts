import { Module } from '@nestjs/common';
import { CompetitionController } from './controllers/competition.controller';
import { CompetitionService } from './services/competition.service';
import { CompetitionMetricsService } from './services/competition-metrics.service';
import { CompetitionAwardsService } from './services/competition-awards.service';
import { CompetitionPermissionGuard } from './guards/competition-permission.guard';
import { UserActivityModule } from 'src/modules/user-activity/user-activity.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';

@Module({
  imports: [NotificationsModule, UserActivityModule],
  controllers: [CompetitionController],
  providers: [
    CompetitionService,
    CompetitionMetricsService,
    CompetitionAwardsService,
    CompetitionPermissionGuard,
  ],
  exports: [CompetitionService],
})
export class CompetitionModule {}
