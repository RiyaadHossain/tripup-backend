import { Module } from '@nestjs/common';
import { UserActivityModule } from 'src/modules/user-activity/user-activity.module';
import { ContentTrackerController } from './content-tracker.controller';
import { ContentTrackerService } from './content-tracker.service';

@Module({
  imports: [UserActivityModule],
  controllers: [ContentTrackerController],
  providers: [ContentTrackerService],
  exports: [ContentTrackerService],
})
export class ContentTrackerModule {}
