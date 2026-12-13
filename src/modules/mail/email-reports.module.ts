import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CompetitionModule } from 'src/modules/competition/competition.module';
import { EmailReportsService } from './email-reports.service';
import { EmailReportsController } from './email-reports.controller';

/** Weekly task and monthly report emails (scheduled, or run by a Super Admin). */
@Module({
  imports: [ScheduleModule.forRoot(), CompetitionModule],
  controllers: [EmailReportsController],
  providers: [EmailReportsService],
})
export class EmailReportsModule {}
