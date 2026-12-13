import { Controller, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from 'src/common/guards/super-admin.guard';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { EmailReportsService } from './email-reports.service';

/**
 * Run the scheduled report emails now. Super Admin only.
 * `?scope=me` (the default) sends only to the caller, to check the design;
 * `?scope=all` sends to every member, exactly like the schedule does.
 */
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@Controller('admin/email-reports')
export class EmailReportsController {
  constructor(private readonly reports: EmailReportsService) {}

  @Post('weekly')
  weekly(@CurrentUser('sub') userId: string, @Query('scope') scope?: string) {
    return this.reports.sendWeeklyTaskReports(
      scope === 'all' ? undefined : userId,
    );
  }

  @Post('monthly')
  monthly(
    @CurrentUser('sub') userId: string,
    @Query('scope') scope?: string,
    @Query('month') month?: string,
  ) {
    const valid =
      month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : undefined;
    return this.reports.sendMonthlyReports(
      scope === 'all' ? undefined : userId,
      valid,
    );
  }
}
