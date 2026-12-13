import { Module } from '@nestjs/common';
import { UserActivityModule } from '../user-activity/user-activity.module';
import { DataManagementController } from './data-management.controller';
import { DataManagementService } from './data-management.service';
import { WebsiteContentSeeder } from './website-content.seeder';

@Module({
  imports: [UserActivityModule],
  controllers: [DataManagementController],
  providers: [DataManagementService, WebsiteContentSeeder],
})
export class DataManagementModule {}
