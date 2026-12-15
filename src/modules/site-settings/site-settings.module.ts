import { Module } from '@nestjs/common';
import { UserActivityModule } from 'src/modules/user-activity/user-activity.module';
import {
  AdminSiteSettingsController,
  PublicSiteSettingsController,
} from './site-settings.controller';
import { SiteSettingsService } from './site-settings.service';

@Module({
  imports: [UserActivityModule],
  controllers: [PublicSiteSettingsController, AdminSiteSettingsController],
  providers: [SiteSettingsService],
})
export class SiteSettingsModule {}
